import { authFetch } from '../services/AuthClient';
import {
  CalendarEvent,
  Contact,
  EmailDraft,
  HomeDevice,
  InstalledApp,
  JarvisVaultData,
  WorkspaceModule,
} from '../types/jarvis';

export interface ParsedToolCall {
  name: string;
  args: Record<string, unknown>;
}

export interface EngineResponse {
  reply: string;
  toolCalls: ParsedToolCall[];
  navigateTo?: WorkspaceModule;
  engineLabel: string;
}

export function parseOfflineCommand(
  input: string,
  vault: JarvisVaultData
): EngineResponse {
  const raw = input.trim();
  const lower = raw.toLowerCase();

  // 1. Navigation shortcuts
  if (/^(show|open|go to|switch to)\s+(smart\s*home|home|devices|lights)/i.test(lower)) {
    return {
      reply: 'Displaying Smart Home spatial controls.',
      toolCalls: [],
      navigateTo: 'home',
      engineLabel: 'Offline Intent Engine',
    };
  }
  if (/^(show|open|go to|switch to)\s+(calendar|schedule|tasks|agenda)/i.test(lower)) {
    return {
      reply: 'Opening your local encrypted calendar and task suggestions.',
      toolCalls: [],
      navigateTo: 'calendar',
      engineLabel: 'Offline Intent Engine',
    };
  }
  if (/^(show|open|go to|switch to)\s+(code|studio|app builder|builder)/i.test(lower)) {
    return {
      reply: 'Code & App Studio is ready for your prompt.',
      toolCalls: [],
      navigateTo: 'studio',
      engineLabel: 'Offline Intent Engine',
    };
  }
  if (/^(show|open|go to|switch to)\s+(contacts|messages|whatsapp|comms|email|mail)/i.test(lower)) {
    return {
      reply: 'Opening encrypted Communications & Contacts hub.',
      toolCalls: [],
      navigateTo: 'comms',
      engineLabel: 'Offline Intent Engine',
    };
  }
  if (/^(show|open|go to|switch to)\s+(vault|security|privacy|settings)/i.test(lower)) {
    return {
      reply: 'Opening AES-256 Encrypted Local Vault & Model settings.',
      toolCalls: [],
      navigateTo: 'vault',
      engineLabel: 'Offline Intent Engine',
    };
  }
  if (/^(show|open|go to|switch to)\s+(routines|macros|automation|protocols)/i.test(lower)) {
    return {
      reply: 'Opening Autonomous Routines & Protocols.',
      toolCalls: [],
      navigateTo: 'routines',
      engineLabel: 'Offline Intent Engine',
    };
  }
  if (/^(show|open|go to|switch to)\s+(notes|memos|scratchpad|knowledge)/i.test(lower)) {
    return {
      reply: 'Opening Encrypted Notes & Voice Memos.',
      toolCalls: [],
      navigateTo: 'notes',
      engineLabel: 'Offline Intent Engine',
    };
  }

  // 1b. Hologram Mode Switching
  if (
    lower.includes('hologram') ||
    lower.includes('neural mesh') ||
    lower.includes('blueprint') ||
    lower.includes('cad') ||
    lower.includes('tactical globe') ||
    lower.includes('globe') ||
    lower.includes('spectrum') ||
    lower.includes('wave') ||
    lower.includes('arc core') ||
    lower.includes('arc reactor')
  ) {
    let mode: string | null = null;
    if (lower.includes('neural')) mode = 'neural_mesh';
    else if (lower.includes('blueprint') || lower.includes('cad')) mode = 'blueprint_cad';
    else if (lower.includes('globe') || lower.includes('tactical')) mode = 'tactical_globe';
    else if (lower.includes('spectrum') || lower.includes('wave') || lower.includes('audio')) mode = 'audio_spectrum';
    else if (lower.includes('arc') || lower.includes('core') || lower.includes('reactor')) mode = 'arc_core';

    if (mode) {
      return {
        reply: `Switching spatial hologram projection to ${mode.replace('_', ' ')} mode.`,
        toolCalls: [{ name: 'setHologramMode', args: { mode } }],
        navigateTo: 'core',
        engineLabel: 'Offline Intent Engine',
      };
    }
  }

  // 1c. Run Automation Routine
  const matchedRoutine = vault.routines?.find(
    (r) =>
      lower.includes(r.triggerPhrase.toLowerCase()) ||
      lower.includes(r.name.toLowerCase())
  );
  if (matchedRoutine) {
    return {
      reply: `Executing ${matchedRoutine.name}.`,
      toolCalls: [{ name: 'runRoutine', args: { routineId: matchedRoutine.id } }],
      engineLabel: 'Offline Automation Engine',
    };
  }

  // 1d. Dictate Encrypted Note ("take a note: ...", "note that ...", "save memo ...")
  const noteMatch = raw.match(/^(?:take\s+(?:a\s+)?note|save\s+(?:a\s+)?(?:note|memo)|note\s+that|memo)\s*(?::|-)?\s*(.+)$/i);
  if (noteMatch) {
    const content = noteMatch[1].trim();
    return {
      reply: `Encrypted note saved locally: "${content.slice(0, 60)}".`,
      toolCalls: [
        {
          name: 'saveEncryptedNote',
          args: {
            title: content.slice(0, 38),
            content,
            category: 'Voice Memo',
          },
        },
      ],
      navigateTo: 'notes',
      engineLabel: 'Offline Intent Engine',
    };
  }

  // 2. Call contact ("call pepper", "phone rhodey")
  const callMatch = raw.match(/^(?:call|phone|dial|ring)\s+(.+)$/i);
  if (callMatch) {
    const target = callMatch[1].trim();
    const contact = findContact(target, vault.contacts);
    if (contact) {
      return {
        reply: `Initiating secure call to ${contact.name} at ${contact.phone}.`,
        toolCalls: [{ name: 'placeCall', args: { contactName: contact.name } }],
        navigateTo: 'comms',
        engineLabel: 'Offline Intent Engine',
      };
    }
    return {
      reply: `I could not find "${target}" in your private local contacts directory.`,
      toolCalls: [],
      engineLabel: 'Offline Intent Engine',
    };
  }

  // 3. WhatsApp messaging ("send whatsapp to Pepper saying ...", "whatsapp Bruce: ...")
  const waMatch =
    raw.match(/^(?:send\s+(?:a\s+)?whatsapp(?:\s+message)?\s+to|whatsapp|message)\s+([a-z\s]+?)\s*(?:saying|:|-|that)\s+(.+)$/i) ||
    raw.match(/^(?:text|msg)\s+([a-z\s]+?)\s*(?:on\s+whatsapp)?\s*(?:saying|:|-)\s+(.+)$/i);
  if (waMatch) {
    const contactQuery = waMatch[1].trim();
    const body = waMatch[2].trim();
    const contact = findContact(contactQuery, vault.contacts);
    const resolvedName = contact ? contact.name : contactQuery;
    return {
      reply: `Queued WhatsApp message to ${resolvedName}: "${body}".`,
      toolCalls: [
        {
          name: 'sendWhatsAppMessage',
          args: { contactName: resolvedName, messageBody: body },
        },
      ],
      navigateTo: 'comms',
      engineLabel: 'Offline Intent Engine',
    };
  }

  // 4. Draft or send email ("draft email to Pepper about ...", "send email to Rhodey saying ...")
  const emailMatch = raw.match(
    /^(draft|write|compose|send)\s+(?:an?\s+)?(?:email|mail)\s+to\s+([a-z\s.@]+?)(?:\s+(?:about|subject|regarding|saying|:)\s+(.+))?$/i
  );
  if (emailMatch) {
    const mode = emailMatch[1].toLowerCase();
    const recipient = emailMatch[2].trim();
    const topic = (emailMatch[3] || 'Schedule & Operational Update').trim();
    const contact = findContact(recipient, vault.contacts);
    const toName = contact ? contact.name : recipient;
    return {
      reply:
        mode === 'send'
          ? `Composed and dispatched encrypted email to ${toName} regarding "${topic}".`
          : `Drafted email to ${toName} regarding "${topic}" in your Communications hub.`,
      toolCalls: [
        {
          name: 'draftEmail',
          args: {
            recipientName: toName,
            subject: topic.slice(0, 64),
            body: `Hi ${toName.split(' ')[0]},\n\nFollowing up regarding ${topic}.\n\nBest,\n${vault.settings.ownerName === 'Sir' ? 'Tony' : vault.settings.ownerName}`,
            sendImmediately: mode === 'send',
          },
        },
      ],
      navigateTo: 'comms',
      engineLabel: 'Offline Intent Engine',
    };
  }

  // 5. Launch installed app ("open vs code", "launch spotify", "start terminal")
  const appMatch = raw.match(/^(?:open|launch|start|run)\s+(.+)$/i);
  if (appMatch) {
    const query = appMatch[1].trim().toLowerCase();
    const matchedApp = findApp(query, vault.apps);
    if (matchedApp) {
      return {
        reply: `Launching ${matchedApp.name} via local trigger.`,
        toolCalls: [{ name: 'launchApplication', args: { appName: matchedApp.name } }],
        navigateTo: 'apps',
        engineLabel: 'Offline Intent Engine',
      };
    }
  }

  // 6. Code & App generation ("create a ...", "build an app ...", "generate code ...")
  if (/^(create|build|generate|make|code)\s+/i.test(lower)) {
    const lang: 'html' | 'tsx' | 'python' = lower.includes('python')
      ? 'python'
      : lower.includes('react') || lower.includes('tsx') || lower.includes('typescript')
        ? 'tsx'
        : 'html';
    return {
      reply: `Synthesizing functional ${lang.toUpperCase()} module in Code Studio.`,
      toolCalls: [
        {
          name: 'generateCodeApp',
          args: {
            title: raw.slice(0, 48),
            language: lang,
            prompt: raw,
          },
        },
      ],
      navigateTo: 'studio',
      engineLabel: 'Offline Blueprint Engine',
    };
  }

  // 7. Calendar scheduling ("schedule meeting ...", "add event ...")
  const calMatch = raw.match(/^(?:schedule|add|book|create)\s+(?:a\s+)?(?:meeting|event|appointment|focus)\s*(?:with\s+([a-z\s]+?))?\s*(?:at\s+(\d{1,2}(?::\d{2})?\s*(?:am|pm)?))?(?:\s+(?:called|titled|about|for)\s+(.+))?$/i);
  if (calMatch && (lower.includes('meeting') || lower.includes('event') || lower.includes('schedule') || lower.includes('calendar'))) {
    const who = calMatch[1]?.trim();
    const timeStr = normalizeTime(calMatch[2] || '15:00');
    const [hh, mm] = timeStr.split(':').map(Number);
    const endTime = `${String((hh + 1) % 24).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
    const title = calMatch[3]?.trim() || (who ? `Meeting with ${who}` : 'Scheduled Briefing');
    const today = new Date().toISOString().slice(0, 10);

    return {
      reply: `Added "${title}" to your local calendar at ${timeStr}.`,
      toolCalls: [
        {
          name: 'addCalendarEvent',
          args: {
            title,
            date: today,
            startTime: timeStr,
            endTime,
            location: 'Private Workspace',
            attendees: who ? [who] : [],
            notes: `Created via directive: ${raw}`,
          },
        },
      ],
      navigateTo: 'calendar',
      engineLabel: 'Offline Intent Engine',
    };
  }

  // 8. Smart Home Control (lights, thermostat, lock, blinds, audio)
  if (
    lower.includes('light') ||
    lower.includes('lamp') ||
    lower.includes('thermostat') ||
    lower.includes('temp') ||
    lower.includes('climate') ||
    lower.includes('lock') ||
    lower.includes('door') ||
    lower.includes('blind') ||
    lower.includes('shade') ||
    lower.includes('audio') ||
    lower.includes('speaker') ||
    lower.includes('sound')
  ) {
    const device = findHomeDevice(lower, vault.devices);
    if (device) {
      const args: Record<string, unknown> = { deviceQuery: device.name };
      const numMatch = lower.match(/(\d{1,3})\s*(?:%|percent|deg|degree|degrees|°)?/);

      if (lower.includes('unlock')) {
        args.locked = false;
        args.isOn = false;
      } else if (lower.includes('lock')) {
        args.locked = true;
        args.isOn = true;
      } else if (lower.includes('turn off') || lower.includes('switch off') || lower.includes('shut off')) {
        args.isOn = false;
      } else if (lower.includes('turn on') || lower.includes('switch on')) {
        args.isOn = true;
      }

      if (numMatch) {
        args.level = Number(numMatch[1]);
        args.isOn = Number(numMatch[1]) > 0;
      } else if (lower.includes('dim')) {
        args.level = 30;
        args.isOn = true;
      } else if (lower.includes('bright') || lower.includes('full')) {
        args.level = 100;
        args.isOn = true;
      }

      if (lower.includes('warm')) args.colorTemp = 'warm';
      if (lower.includes('cool')) args.colorTemp = 'cool';

      return {
        reply: `Adjusting ${device.name} in ${device.room}.`,
        toolCalls: [{ name: 'controlHomeDevice', args }],
        navigateTo: 'home',
        engineLabel: 'Offline Intent Engine',
      };
    }
  }

  // 9. Summarize schedule / briefing
  if (lower.includes('brief') || lower.includes('summary') || lower.includes('today') || lower.includes('tasks')) {
    const upcoming = vault.events.slice(0, 3).map((e) => `${e.startTime} ${e.title}`).join('; ');
    const openTasks = vault.tasks.filter((t) => !t.completed).length;
    return {
      reply: `You have ${vault.events.length} calendar events (${upcoming || 'none'}) and ${openTasks} active suggested tasks in your encrypted vault.`,
      toolCalls: [],
      navigateTo: 'calendar',
      engineLabel: 'Offline Intent Engine',
    };
  }

  return {
    reply: `Directive logged locally: "${raw}". Try commands like "Dim living room lights to 35%", "Send WhatsApp to Pepper saying on my way", "Call Rhodey", "Open VS Code", or "Build a timer app".`,
    toolCalls: [],
    engineLabel: 'Offline Intent Engine',
  };
}

export async function runOllamaCommand(
  input: string,
  vault: JarvisVaultData
): Promise<EngineResponse> {
  const systemPrompt = `You are SENORITA, a privacy-first offline AI assistant.
Respond briefly in 1-2 sentences. If the user wants an action, include a JSON block on its own line like:
ACTION_JSON:{"name":"controlHomeDevice","args":{"deviceQuery":"Living Room","level":40,"isOn":true}}
Available tools: controlHomeDevice, addCalendarEvent, launchApplication, sendWhatsAppMessage, placeCall, draftEmail, generateCodeApp.
Devices: ${vault.devices.map((d) => `${d.name} (${d.room})`).join(', ')}.
Contacts: ${vault.contacts.map((c) => c.name).join(', ')}.
Apps: ${vault.apps.map((a) => a.name).join(', ')}.`;

  const response = await authFetch('/api/ollama/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      endpoint: vault.settings.ollamaEndpoint,
      model: vault.settings.ollamaModel,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: input },
      ],
    }),
  });

  if (!response.ok) {
    throw new Error('Ollama unavailable');
  }

  const data = await response.json();
  const content: string = data?.message?.content || '';
  const actionMatch = content.match(/ACTION_JSON:(\{.*\})/);
  const toolCalls: ParsedToolCall[] = [];
  if (actionMatch) {
    try {
      const parsed = JSON.parse(actionMatch[1]) as ParsedToolCall;
      if (parsed?.name) toolCalls.push(parsed);
    } catch {
      // ignore malformed JSON
    }
  }
  const cleanReply = content.replace(/ACTION_JSON:\{.*\}/, '').trim();
  const fallback = parseOfflineCommand(input, vault);

  return {
    reply: cleanReply || fallback.reply,
    toolCalls: toolCalls.length > 0 ? toolCalls : fallback.toolCalls,
    navigateTo: fallback.navigateTo,
    engineLabel: `Ollama (${vault.settings.ollamaModel})`,
  };
}

function findContact(query: string, contacts: Contact[]): Contact | undefined {
  const q = query.toLowerCase();
  return contacts.find(
    (c) =>
      c.name.toLowerCase().includes(q) ||
      q.includes(c.name.toLowerCase().split(' ')[0]) ||
      c.email.toLowerCase() === q
  );
}

function findApp(query: string, apps: InstalledApp[]): InstalledApp | undefined {
  return apps.find(
    (a) =>
      a.name.toLowerCase().includes(query) ||
      query.includes(a.name.toLowerCase()) ||
      a.triggers.some((t) => query.includes(t) || t.includes(query))
  );
}

function findHomeDevice(lower: string, devices: HomeDevice[]): HomeDevice | undefined {
  return (
    devices.find(
      (d) =>
        lower.includes(d.room.toLowerCase()) &&
        (lower.includes(d.category) || lower.includes('light') && d.category === 'lighting')
    ) ||
    devices.find((d) => lower.includes(d.name.toLowerCase())) ||
    devices.find((d) => lower.includes(d.room.toLowerCase())) ||
    devices.find((d) => {
      if (lower.includes('light') || lower.includes('lamp')) return d.category === 'lighting';
      if (lower.includes('thermostat') || lower.includes('temp') || lower.includes('climate')) return d.category === 'climate';
      if (lower.includes('lock') || lower.includes('door')) return d.category === 'security';
      if (lower.includes('blind') || lower.includes('shade')) return d.category === 'shades';
      if (lower.includes('audio') || lower.includes('sound') || lower.includes('speaker')) return d.category === 'media';
      return false;
    })
  );
}

function normalizeTime(raw: string): string {
  const m = raw.trim().match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i);
  if (!m) return '15:00';
  let h = Number(m[1]);
  const min = Number(m[2] || '0');
  const mer = m[3]?.toLowerCase();
  if (mer === 'pm' && h < 12) h += 12;
  if (mer === 'am' && h === 12) h = 0;
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

export type { CalendarEvent, EmailDraft };
