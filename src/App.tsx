import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AppWindow,
  Bot,
  Calendar,
  Code2,
  Cpu,
  FileText,
  Home,
  Lock,
  MessageSquare,
  Mic,
  MicOff,
  RotateCcw,
  Send,
  Shield,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import {
  AutomationRoutine,
  CalendarEvent,
  CommandEntry,
  Contact,
  GestureType,
  HologramMode,
  HologramPalette,
  HomeDevice,
  InstalledApp,
  JarvisVaultData,
  SuggestedTask,
  WorkspaceModule,
} from './types/jarvis';
import {
  clearVaultStorage,
  createInitialVaultData,
  encryptAndSaveVault,
  getOrCreateDevicePassphrase,
  getVaultRecordMeta,
  isCustomPassphraseEnabled,
  loadAndDecryptVault,
  setCustomVaultPassphrase,
} from './lib/vault';
import { ParsedToolCall, parseOfflineCommand, runOllamaCommand } from './lib/localEngine';
import { synthesizeSuggestedTasks } from './lib/calendarSync';
import { generateOfflineCodeSnippet } from './lib/offlineCodeGen';
import { useSpeechEngine } from './hooks/useSpeechEngine';
import { HoloCoreCanvas } from './components/HoloCoreCanvas';
import { GestureCamera } from './components/GestureCamera';
import { SmartHomePanel } from './components/panels/SmartHomePanel';
import { CalendarTasksPanel } from './components/panels/CalendarTasksPanel';
import { AppLauncherPanel } from './components/panels/AppLauncherPanel';
import { CodeStudioPanel } from './components/panels/CodeStudioPanel';
import { CommsContactsPanel } from './components/panels/CommsContactsPanel';
import { VaultSettingsPanel } from './components/panels/VaultSettingsPanel';
import { RoutinesPanel } from './components/panels/RoutinesPanel';
import { EncryptedNotesPanel } from './components/panels/EncryptedNotesPanel';
import { AgentWorkspace } from './components/AgentWorkspace';
import { AgentTaskState } from './types/agent';
import { agentCore } from './agent/AgentCore';
import { analyzeIntent } from './agent/IntentAnalyzer';
import { memoryManager } from './agent/MemoryManager';
import {
  AuthUserProfile,
  authFetch,
  getAuthSnapshot,
  performLogout,
  subscribeAuthState,
} from './services/AuthClient';

const MODULE_ORDER: WorkspaceModule[] = [
  'core',
  'agent',
  'home',
  'routines',
  'calendar',
  'apps',
  'studio',
  'notes',
  'comms',
  'vault',
];

export default function App() {
  const [vault, setVault] = useState<JarvisVaultData | null>(null);
  const [passphrase, setPassphrase] = useState<string>('');
  const [isLocked, setIsLocked] = useState<boolean>(false);
  const [unlockInput, setUnlockInput] = useState<string>('');
  const [unlockError, setUnlockError] = useState<string | null>(null);
  const [vaultMeta, setVaultMeta] = useState({
    updatedAt: new Date().toISOString(),
    ciphertextLength: 0,
    customPassphrase: false,
  });

  const [activeModule, setActiveModule] = useState<WorkspaceModule>('core');
  const [commandInput, setCommandInput] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [isGeneratingCode, setIsGeneratingCode] = useState(false);

  const [gesture, setGesture] = useState<GestureType>('none');
  const [handCoords, setHandCoords] = useState<{ x: number; y: number } | null>(null);
  const [explosionFactor, setExplosionFactor] = useState(0);
  const [wireframeOnly, setWireframeOnly] = useState(false);
  const [resetSignal, setResetSignal] = useState(0);
  const [agentTask, setAgentTask] = useState<AgentTaskState | null>(null);
  const [authUser, setAuthUser] = useState<AuthUserProfile | null>(() => getAuthSnapshot().user);
  const lastGestureActionRef = useRef<{ type: GestureType; at: number }>({
    type: 'none',
    at: 0,
  });

  useEffect(() => {
    return subscribeAuthState(() => {
      setAuthUser(getAuthSnapshot().user);
    });
  }, []);

  // Boot & decrypt local vault
  useEffect(() => {
    let mounted = true;
    (async () => {
      const custom = isCustomPassphraseEnabled();
      if (custom) {
        const meta = await getVaultRecordMeta();
        if (mounted) {
          setIsLocked(true);
          setVaultMeta({
            updatedAt: meta?.updatedAt || new Date().toISOString(),
            ciphertextLength: meta?.ciphertext.length || 0,
            customPassphrase: true,
          });
        }
        return;
      }

      const devicePass = getOrCreateDevicePassphrase();
      try {
        const loaded = await loadAndDecryptVault(devicePass);
        if (mounted) {
          setPassphrase(devicePass);
          setVault(loaded.data);
          setVaultMeta({
            updatedAt: loaded.record.updatedAt,
            ciphertextLength: loaded.record.ciphertext.length,
            customPassphrase: false,
          });
        }
      } catch {
        const fresh = createInitialVaultData();
        const saved = await encryptAndSaveVault(fresh, devicePass);
        if (mounted) {
          setPassphrase(devicePass);
          setVault(fresh);
          setVaultMeta({
            updatedAt: saved.updatedAt,
            ciphertextLength: saved.ciphertext.length,
            customPassphrase: false,
          });
        }
      }
    })();

    return () => {
      mounted = false;
    };
  }, []);

  // Persist encrypted state on vault changes
  const updateVault = useCallback(
    (updater: (prev: JarvisVaultData) => JarvisVaultData) => {
      setVault((prev) => {
        if (!prev) return prev;
        const next = updater(prev);
        if (passphrase) {
          encryptAndSaveVault(next, passphrase)
            .then((rec) => {
              setVaultMeta((m) => ({
                ...m,
                updatedAt: rec.updatedAt,
                ciphertextLength: rec.ciphertext.length,
              }));
            })
            .catch(() => {
              // ignore write error
            });
        }
        return next;
      });
    },
    [passphrase]
  );

  // Code generation helper (supports Offline Blueprint, Ollama Local, and Optional Hybrid Gemini)
  const generateSnippetWithActiveEngine = useCallback(
    async (
      promptText: string,
      language: 'html' | 'tsx' | 'python',
      currentVault: JarvisVaultData
    ) => {
      setIsGeneratingCode(true);
      try {
        if (currentVault.settings.inferenceMode === 'hybrid_gemini') {
          const res = await authFetch('/api/jarvis/code', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ prompt: promptText, language }),
          });
          if (res.ok) {
            const data = await res.json();
            if (data.code) {
              return {
                title: data.title || 'Generated Application',
                language,
                code: data.code as string,
                engine: 'Gemini 4 Hydrogen',
              };
            }
          }
        } else if (currentVault.settings.inferenceMode === 'ollama_local') {
          const res = await authFetch('/api/ollama/chat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              endpoint: currentVault.settings.ollamaEndpoint,
              model: currentVault.settings.ollamaModel,
              messages: [
                {
                  role: 'system',
                  content: `Output ONLY clean ${language.toUpperCase()} code with no markdown fences.`,
                },
                { role: 'user', content: promptText },
              ],
            }),
          });
          if (res.ok) {
            const data = await res.json();
            const rawCode = String(data?.message?.content || '')
              .replace(/^```[a-z]*\n?/i, '')
              .replace(/```$/i, '')
              .trim();
            if (rawCode.length > 20) {
              return {
                title: promptText.slice(0, 42),
                language,
                code: rawCode,
                engine: `Ollama (${currentVault.settings.ollamaModel})`,
              };
            }
          }
        }
      } catch {
        // Fall through to deterministic offline blueprint generator
      } finally {
        setIsGeneratingCode(false);
      }

      const offline = generateOfflineCodeSnippet(promptText, language);
      return {
        ...offline,
        engine: 'Offline Blueprint Engine',
      };
    },
    []
  );

  // Execute tool calls autonomously against local encrypted vault
  const applyToolCalls = useCallback(
    async (calls: ParsedToolCall[], currentVault: JarvisVaultData): Promise<string[]> => {
      const summaries: string[] = [];

      for (const call of calls) {
        const args = call.args || {};

        if (call.name === 'controlHomeDevice') {
          const q = String(args.deviceQuery || '').toLowerCase();
          updateVault((prev) => ({
            ...prev,
            devices: prev.devices.map((d) => {
              const matches =
                d.name.toLowerCase().includes(q) ||
                d.room.toLowerCase().includes(q) ||
                q.includes(d.room.toLowerCase()) ||
                q.includes(d.category);
              if (!matches) return d;
              const next: HomeDevice = { ...d };
              if (typeof args.isOn === 'boolean') next.isOn = args.isOn;
              if (typeof args.level === 'number') next.level = Math.max(0, Math.min(100, args.level));
              if (typeof args.locked === 'boolean') next.locked = args.locked;
              if (args.colorTemp === 'warm' || args.colorTemp === 'neutral' || args.colorTemp === 'cool') {
                next.colorTemp = args.colorTemp;
              }
              return next;
            }),
          }));
          summaries.push(`Updated smart home device (${args.deviceQuery})`);
        } else if (call.name === 'addCalendarEvent') {
          const newEvt: CalendarEvent = {
            id: `evt-${Date.now()}`,
            title: String(args.title || 'New Meeting'),
            date: String(args.date || new Date().toISOString().slice(0, 10)),
            startTime: String(args.startTime || '14:00'),
            endTime: String(args.endTime || '15:00'),
            location: String(args.location || 'Private Workspace'),
            attendees: Array.isArray(args.attendees) ? args.attendees.map(String) : [],
            notes: String(args.notes || ''),
            category: 'meeting',
          };
          updateVault((prev) => {
            const nextEvents = [...prev.events, newEvt];
            const newTasks = synthesizeSuggestedTasks(nextEvents, prev.tasks);
            return {
              ...prev,
              events: nextEvents,
              tasks: [...newTasks, ...prev.tasks],
            };
          });
          setActiveModule('calendar');
          summaries.push(`Scheduled "${newEvt.title}" at ${newEvt.startTime}`);
        } else if (call.name === 'launchApplication') {
          const q = String(args.appName || '').toLowerCase();
          const match = currentVault.apps.find(
            (a) =>
              a.name.toLowerCase().includes(q) ||
              a.triggers.some((t) => q.includes(t))
          );
          if (match) {
            updateVault((prev) => ({
              ...prev,
              apps: prev.apps.map((a) =>
                a.id === match.id
                  ? { ...a, launchCount: a.launchCount + 1, lastLaunched: new Date().toISOString() }
                  : a
              ),
            }));
            // Safe programmatic anchor trigger without window.open/alert
            const link = document.createElement('a');
            link.href = match.protocolUrl;
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
            link.click();
            setActiveModule('apps');
            summaries.push(`Launched ${match.name}`);
          }
        } else if (call.name === 'sendWhatsAppMessage') {
          const who = String(args.contactName || '');
          const body = String(args.messageBody || '');
          const contact =
            currentVault.contacts.find((c) =>
              c.name.toLowerCase().includes(who.toLowerCase())
            ) || currentVault.contacts[0];

          if (contact && body) {
            updateVault((prev) => ({
              ...prev,
              messages: [
                ...prev.messages,
                {
                  id: `msg-${Date.now()}`,
                  contactId: contact.id,
                  contactName: contact.name,
                  channel: 'whatsapp',
                  direction: 'outbound',
                  body,
                  timestamp: new Date().toISOString(),
                  status: 'sent',
                  autonomous: true,
                },
              ],
            }));
            setActiveModule('comms');
            summaries.push(`Sent WhatsApp to ${contact.name}`);
          }
        } else if (call.name === 'placeCall') {
          const who = String(args.contactName || '');
          const contact = currentVault.contacts.find((c) =>
            c.name.toLowerCase().includes(who.toLowerCase())
          );
          if (contact) {
            updateVault((prev) => ({
              ...prev,
              calls: [
                {
                  id: `call-${Date.now()}`,
                  contactId: contact.id,
                  contactName: contact.name,
                  phone: contact.phone,
                  timestamp: new Date().toISOString(),
                  durationSec: 0,
                  status: 'initiated',
                },
                ...prev.calls,
              ],
            }));
            const telLink = document.createElement('a');
            telLink.href = `tel:${contact.phone}`;
            telLink.click();
            setActiveModule('comms');
            summaries.push(`Dialing ${contact.name}`);
          }
        } else if (call.name === 'draftEmail') {
          const recipient = String(args.recipientName || 'Contact');
          const contact = currentVault.contacts.find((c) =>
            c.name.toLowerCase().includes(recipient.toLowerCase())
          );
          const sendNow = Boolean(args.sendImmediately);
          updateVault((prev) => ({
            ...prev,
            emails: [
              {
                id: `eml-${Date.now()}`,
                to: contact?.email || `${recipient.toLowerCase().replace(/\s+/g, '.')}@local`,
                toName: contact?.name || recipient,
                subject: String(args.subject || 'Schedule Update'),
                body: String(args.body || ''),
                status: sendNow ? 'sent' : 'draft',
                updatedAt: new Date().toISOString(),
                autonomous: true,
              },
              ...prev.emails,
            ],
          }));
          setActiveModule('comms');
          summaries.push(sendNow ? `Sent email to ${recipient}` : `Drafted email to ${recipient}`);
        } else if (call.name === 'generateCodeApp') {
          const promptText = String(args.prompt || args.title || 'Interactive utility');
          const lang =
            args.language === 'tsx' || args.language === 'python' ? args.language : 'html';
          const generated = await generateSnippetWithActiveEngine(promptText, lang, currentVault);
          updateVault((prev) => ({
            ...prev,
            snippets: [
              {
                id: `snip-${Date.now()}`,
                title: generated.title,
                prompt: promptText,
                language: generated.language,
                code: generated.code,
                createdAt: new Date().toISOString(),
                engine: generated.engine,
              },
              ...prev.snippets,
            ],
          }));
          setActiveModule('studio');
          summaries.push(`Built "${generated.title}"`);
        } else if (call.name === 'setHologramMode') {
          const modeStr = String(args.mode || 'arc_core') as HologramMode;
          const validModes: HologramMode[] = [
            'arc_core',
            'neural_mesh',
            'blueprint_cad',
            'tactical_globe',
            'audio_spectrum',
          ];
          const chosen = validModes.includes(modeStr) ? modeStr : 'arc_core';
          updateVault((prev) => ({
            ...prev,
            settings: { ...prev.settings, hologramMode: chosen },
          }));
          setActiveModule('core');
          summaries.push(`Hologram mode: ${chosen.replace('_', ' ')}`);
        } else if (call.name === 'saveEncryptedNote') {
          const title = String(args.title || 'Voice Note');
          const content = String(args.content || title);
          const category = String(args.category || 'Voice Memo');
          updateVault((prev) => ({
            ...prev,
            notes: [
              {
                id: `note-${Date.now()}`,
                title,
                content,
                category,
                pinned: false,
                updatedAt: new Date().toISOString(),
              },
              ...prev.notes,
            ],
          }));
          setActiveModule('notes');
          summaries.push(`Saved encrypted note "${title}"`);
        } else if (call.name === 'runRoutine') {
          const routine = currentVault.routines.find((r) => r.id === args.routineId);
          if (routine) {
            executeRoutineRef.current(routine);
            summaries.push(`Executed ${routine.name}`);
          }
        }
      }

      return summaries;
    },
    [generateSnippetWithActiveEngine, updateVault]
  );

  // Voice synthesis & recognition hook
  const processCommandRef = useRef<(text: string, source: 'voice' | 'text' | 'gesture') => void>(
    () => {}
  );
  const executeRoutineRef = useRef<(routine: AutomationRoutine) => void>(() => {});

  const speech = useSpeechEngine(
    vault?.settings.voiceEnabled ?? true,
    (transcript) => {
      processCommandRef.current(transcript, 'voice');
    },
    vault?.settings.wakeWordEnabled ?? false,
    vault?.settings.wakeWord ?? 'senorita'
  );

  const applyHomeScene = useCallback(
    (scene: 'focus' | 'evening' | 'lockdown' | 'all_off') => {
      updateVault((prev) => ({
        ...prev,
        devices: prev.devices.map((d) => {
          if (scene === 'focus') {
            if (d.category === 'lighting') return { ...d, isOn: true, level: 85, colorTemp: 'cool' };
            if (d.category === 'shades') return { ...d, isOn: true, level: 65 };
          } else if (scene === 'evening') {
            if (d.category === 'lighting') return { ...d, isOn: true, level: 30, colorTemp: 'warm' };
            if (d.category === 'shades') return { ...d, isOn: true, level: 10 };
          } else if (scene === 'lockdown') {
            if (d.category === 'security') return { ...d, locked: true, isOn: true };
          } else if (scene === 'all_off') {
            if (d.category === 'lighting' || d.category === 'media') return { ...d, isOn: false };
          }
          return d;
        }),
      }));
    },
    [updateVault]
  );

  const executeRoutine = useCallback(
    (routine: AutomationRoutine) => {
      if (!vault) return;
      for (const step of routine.steps) {
        if (step.actionType === 'home_scene' && typeof step.payload.scene === 'string') {
          applyHomeScene(step.payload.scene as 'focus' | 'evening' | 'lockdown' | 'all_off');
        } else if (step.actionType === 'hologram_mode' && typeof step.payload.mode === 'string') {
          updateVault((prev) => ({
            ...prev,
            settings: { ...prev.settings, hologramMode: step.payload.mode as HologramMode },
          }));
        } else if (step.actionType === 'whatsapp') {
          const who = String(step.payload.contactName || '');
          const body = String(step.payload.message || '');
          const contact = vault.contacts.find((c) => c.name.toLowerCase().includes(who.toLowerCase()));
          if (contact && body) {
            updateVault((prev) => ({
              ...prev,
              messages: [
                ...prev.messages,
                {
                  id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                  contactId: contact.id,
                  contactName: contact.name,
                  channel: 'whatsapp',
                  direction: 'outbound',
                  body,
                  timestamp: new Date().toISOString(),
                  status: 'sent',
                  autonomous: true,
                },
              ],
            }));
          }
        } else if (step.actionType === 'launch_app') {
          const app = vault.apps.find((a) => a.name === step.payload.appName);
          if (app) {
            const link = document.createElement('a');
            link.href = app.protocolUrl;
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
            link.click();
          }
        } else if (step.actionType === 'speak' && typeof step.payload.text === 'string') {
          speech.speak(step.payload.text);
        }
      }

      updateVault((prev) => ({
        ...prev,
        routines: prev.routines.map((r) =>
          r.id === routine.id
            ? { ...r, runCount: r.runCount + 1, lastRun: new Date().toISOString() }
            : r
        ),
        commands: [
          {
            id: `cmd-rtn-${Date.now()}`,
            role: 'jarvis' as const,
            text: `Protocol "${routine.name}" executed (${routine.steps.length} steps).`,
            timestamp: new Date().toISOString(),
            source: 'text' as const,
            actionSummary: routine.steps.map((s) => s.label).join(' · '),
            engineUsed: 'Automation Engine',
          },
          ...prev.commands,
        ].slice(0, 40),
      }));
    },
    [applyHomeScene, speech, updateVault, vault]
  );

  executeRoutineRef.current = executeRoutine;

  const executeLegacyLocalDirective = useCallback(
    async (text: string): Promise<{ reply: string; actionSummary?: string }> => {
      if (!vault) return { reply: 'Vault locked.' };
      const offline = parseOfflineCommand(text, vault);
      let actionSummaries: string[] = [];
      if (offline.toolCalls.length > 0 && vault.settings.autonomousExecution) {
        actionSummaries = await applyToolCalls(offline.toolCalls, vault);
      }
      if (offline.navigateTo) setActiveModule(offline.navigateTo);
      return {
        reply: offline.reply,
        actionSummary: actionSummaries.join(' · ') || undefined,
      };
    },
    [applyToolCalls, vault]
  );

  const runAutonomousAgentPrompt = useCallback(
    async (promptText: string, source: 'voice' | 'text' | 'gesture' = 'text') => {
      if (!vault || !promptText.trim()) return;
      const trimmed = promptText.trim();
      const userEntry: CommandEntry = {
        id: `cmd-u-${Date.now()}`,
        role: 'user',
        text: trimmed,
        timestamp: new Date().toISOString(),
        source,
      };
      updateVault((prev) => ({
        ...prev,
        commands: [userEntry, ...prev.commands].slice(0, 40),
      }));
      setActiveModule('agent');
      setIsProcessing(true);
      try {
        const finalTask = await agentCore.runPrompt(
          trimmed,
          {
            ollamaEndpoint: vault.settings.ollamaEndpoint,
            ollamaModel: vault.settings.ollamaModel,
            useOllama: vault.settings.inferenceMode === 'ollama_local',
          },
          {
            onTaskChange: (nextTask) => setAgentTask({ ...nextTask }),
            onVoiceUpdate: (msg) => speech.speak(msg),
            onLegacyDirective: executeLegacyLocalDirective,
          }
        );

        const jarvisEntry: CommandEntry = {
          id: `cmd-j-${Date.now() + 1}`,
          role: 'jarvis',
          text: finalTask.finalSummary || `Autonomous task ${finalTask.status}.`,
          timestamp: new Date().toISOString(),
          source,
          actionSummary: finalTask.generatedFiles.map((f) => f.name).join(', ') || undefined,
          engineUsed: 'Autonomous Agent Core',
        };
        updateVault((prev) => ({
          ...prev,
          commands: [jarvisEntry, ...prev.commands].slice(0, 40),
        }));
      } finally {
        setIsProcessing(false);
      }
    },
    [executeLegacyLocalDirective, speech, updateVault, vault]
  );

  const handleDirective = useCallback(
    async (rawText: string, source: 'voice' | 'text' | 'gesture') => {
      if (!vault || !rawText.trim() || isProcessing) return;
      const text = rawText.trim();

      // Route autonomous multi-step tasks (browser, research, documents, spreadsheets, slides, apps, files, follow-ups) to AgentCore
      const analyzed = analyzeIntent(text, memoryManager.getFollowUpContext());
      const agentHandledDomains = new Set([
        'browser',
        'research',
        'document',
        'spreadsheet',
        'presentation',
        'app_builder',
        'file_management',
        'computer',
      ]);
      if (agentHandledDomains.has(analyzed.primaryDomain) || analyzed.entities.isFollowUp) {
        await runAutonomousAgentPrompt(text, source);
        return;
      }

      setIsProcessing(true);

      const userEntry: CommandEntry = {
        id: `cmd-u-${Date.now()}`,
        role: 'user',
        text,
        timestamp: new Date().toISOString(),
        source,
      };

      updateVault((prev) => ({
        ...prev,
        commands: [userEntry, ...prev.commands].slice(0, 40),
      }));

      try {
        let reply = '';
        let toolCalls: ParsedToolCall[] = [];
        let navigateTo: WorkspaceModule | undefined;
        let engineUsed = 'Offline Intent Engine';

        if (vault.settings.inferenceMode === 'hybrid_gemini') {
          const contextSummary = `Devices: ${vault.devices.map((d) => `${d.name} (${d.room}, on=${d.isOn}, level=${d.level ?? ''})`).join('; ')}
Contacts: ${vault.contacts.map((c) => c.name).join(', ')}
Apps: ${vault.apps.map((a) => a.name).join(', ')}
Today date: ${new Date().toISOString().slice(0, 10)}`;

          const res = await authFetch('/api/jarvis/reason', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ prompt: text, contextSummary }),
          });
          if (res.ok) {
            const data = await res.json();
            reply = data.reply || '';
            toolCalls = Array.isArray(data.functionCalls) ? data.functionCalls : [];
            engineUsed = 'Gemini 4 Hydrogen';
          } else {
            const offline = parseOfflineCommand(text, vault);
            reply = offline.reply;
            toolCalls = offline.toolCalls;
            navigateTo = offline.navigateTo;
            engineUsed = 'Offline Fallback (Cloud Unavailable)';
          }
        } else if (vault.settings.inferenceMode === 'ollama_local') {
          try {
            const ollamaRes = await runOllamaCommand(text, vault);
            reply = ollamaRes.reply;
            toolCalls = ollamaRes.toolCalls;
            navigateTo = ollamaRes.navigateTo;
            engineUsed = ollamaRes.engineLabel;
          } catch {
            const offline = parseOfflineCommand(text, vault);
            reply = offline.reply;
            toolCalls = offline.toolCalls;
            navigateTo = offline.navigateTo;
            engineUsed = 'Offline Fallback (Ollama Offline)';
          }
        } else {
          const offline = parseOfflineCommand(text, vault);
          reply = offline.reply;
          toolCalls = offline.toolCalls;
          navigateTo = offline.navigateTo;
          engineUsed = offline.engineLabel;
        }

        let actionSummaries: string[] = [];
        if (toolCalls.length > 0 && vault.settings.autonomousExecution) {
          actionSummaries = await applyToolCalls(toolCalls, vault);
        }

        if (navigateTo) {
          setActiveModule(navigateTo);
        }

        const finalReply =
          reply ||
          (actionSummaries.length > 0
            ? `Completed: ${actionSummaries.join(', ')}.`
            : 'Directive processed.');

        const jarvisEntry: CommandEntry = {
          id: `cmd-j-${Date.now() + 1}`,
          role: 'jarvis',
          text: finalReply,
          timestamp: new Date().toISOString(),
          source,
          actionSummary: actionSummaries.join(' · ') || undefined,
          engineUsed,
        };

        updateVault((prev) => ({
          ...prev,
          commands: [jarvisEntry, ...prev.commands].slice(0, 40),
        }));

        speech.speak(finalReply);
      } finally {
        setIsProcessing(false);
      }
    },
    [applyToolCalls, isProcessing, runAutonomousAgentPrompt, speech, updateVault, vault]
  );

  processCommandRef.current = handleDirective;

  // Hand Gesture Action Dispatcher
  const handleGestureEvent = useCallback(
    (nextGesture: GestureType, coords: { x: number; y: number } | null) => {
      setGesture(nextGesture);
      setHandCoords(coords);

      if (nextGesture === 'none' || nextGesture === 'point') return;

      const now = Date.now();
      const prev = lastGestureActionRef.current;
      // Debounce identical gesture actions by 1.3s
      if (prev.type === nextGesture && now - prev.at < 1300) return;
      lastGestureActionRef.current = { type: nextGesture, at: now };

      if (nextGesture === 'swipe_right') {
        setActiveModule((curr) => {
          const idx = MODULE_ORDER.indexOf(curr);
          return MODULE_ORDER[(idx + 1) % MODULE_ORDER.length];
        });
      } else if (nextGesture === 'swipe_left') {
        setActiveModule((curr) => {
          const idx = MODULE_ORDER.indexOf(curr);
          return MODULE_ORDER[(idx - 1 + MODULE_ORDER.length) % MODULE_ORDER.length];
        });
      } else if (nextGesture === 'peace' && vault) {
        const primaryLight = vault.devices.find((d) => d.category === 'lighting');
        if (primaryLight) {
          const nextOn = !primaryLight.isOn;
          updateVault((p) => ({
            ...p,
            devices: p.devices.map((d) =>
              d.category === 'lighting' ? { ...d, isOn: nextOn } : d
            ),
          }));
          speech.speak(nextOn ? 'Lights activated.' : 'Lights dimmed off.');
        }
      } else if (nextGesture === 'fist') {
        speech.stopSpeaking();
      } else if (nextGesture === 'open_palm') {
        setActiveModule('core');
      }
    },
    [speech, updateVault, vault]
  );

  const handleUnlockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setUnlockError(null);
    try {
      const loaded = await loadAndDecryptVault(unlockInput);
      setPassphrase(unlockInput);
      setVault(loaded.data);
      setIsLocked(false);
      setUnlockInput('');
      setVaultMeta({
        updatedAt: loaded.record.updatedAt,
        ciphertextLength: loaded.record.ciphertext.length,
        customPassphrase: true,
      });
    } catch {
      setUnlockError('Incorrect vault passphrase. Decryption failed.');
    }
  };

  const nextUpcomingEvent = useMemo(() => {
    if (!vault || vault.events.length === 0) return null;
    return [...vault.events].sort((a, b) =>
      `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`)
    )[0];
  }, [vault]);

  // Locked Vault Gate
  if (isLocked) {
    return (
      <div className="min-h-screen bg-[#060A12] hud-grid-bg flex items-center justify-center p-6">
        <div className="w-full max-w-md bg-[#0B1220] border border-slate-800 rounded-2xl p-8 space-y-6">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center">
              <Lock className="w-5 h-5 text-cyan-400" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-white">Senorita Spatial OS</h1>
              <p className="text-xs text-slate-400">AES-GCM-256 Encrypted Local Vault</p>
            </div>
          </div>

          <p className="text-sm text-slate-300 leading-relaxed">
            Enter your master passphrase to decrypt your private contacts, messages, calendar, and smart home telemetry locally.
          </p>

          <form onSubmit={handleUnlockSubmit} className="space-y-4">
            <input
              type="password"
              value={unlockInput}
              onChange={(e) => setUnlockInput(e.target.value)}
              placeholder="Master vault passphrase"
              className="w-full bg-[#060A12] border border-slate-700 rounded-lg px-3.5 py-2.5 text-sm text-white"
              autoFocus
            />
            {unlockError && <p className="text-xs text-rose-400">{unlockError}</p>}
            <button
              type="submit"
              className="w-full py-2.5 rounded-lg bg-cyan-500 text-slate-950 font-semibold text-sm hover:bg-cyan-400"
            >
              Decrypt & Enter Workspace
            </button>
          </form>
        </div>
      </div>
    );
  }

  if (!vault) {
    return (
      <div className="min-h-screen bg-[#060A12] flex items-center justify-center text-sm text-slate-400">
        Decrypting local vault...
      </div>
    );
  }

  const engineDisplay =
    vault.settings.inferenceMode === 'ollama_local'
      ? `Ollama (${vault.settings.ollamaModel})`
      : vault.settings.inferenceMode === 'hybrid_gemini'
        ? 'Hybrid Cloud Assist'
        : 'Offline Browser Core';

  const navLinks: Array<{ id: WorkspaceModule; label: string }> = [
    { id: 'core', label: 'Hologram' },
    { id: 'agent', label: 'Autonomous Agent' },
    { id: 'home', label: 'Smart Home' },
    { id: 'studio', label: 'Code Studio' },
    { id: 'comms', label: 'Comms' },
  ];

  const railItems: Array<{ id: WorkspaceModule; label: string; icon: React.ReactNode }> = [
    { id: 'core', label: 'Spatial Core', icon: <Cpu className="w-4 h-4" /> },
    { id: 'agent', label: 'Autonomous Agent', icon: <Bot className="w-4 h-4" /> },
    { id: 'home', label: 'Home Devices', icon: <Home className="w-4 h-4" /> },
    { id: 'routines', label: 'Routines', icon: <Zap className="w-4 h-4" /> },
    { id: 'calendar', label: 'Calendar & Tasks', icon: <Calendar className="w-4 h-4" /> },
    { id: 'apps', label: 'App Launcher', icon: <AppWindow className="w-4 h-4" /> },
    { id: 'studio', label: 'App Builder', icon: <Code2 className="w-4 h-4" /> },
    { id: 'notes', label: 'Encrypted Notes', icon: <FileText className="w-4 h-4" /> },
    { id: 'comms', label: 'WhatsApp & Mail', icon: <MessageSquare className="w-4 h-4" /> },
    { id: 'vault', label: 'Encrypted Vault', icon: <Shield className="w-4 h-4" /> },
  ];

  return (
    <div className="min-h-screen bg-[#060A12] hud-grid-bg text-slate-100 flex flex-col">
      {/* Top Bar Contract: 3 zones separated by gap-8 */}
      <header className="border-b border-slate-800/90 bg-[#060A12]/90 backdrop-blur-md sticky top-0 z-20">
        <div className="max-w-[1440px] mx-auto px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single-line Brand Wordmark */}
          <button
            onClick={() => setActiveModule('core')}
            className="text-lg font-display font-bold tracking-tight text-white whitespace-nowrap shrink-0"
          >
            Senorita Spatial OS
          </button>

          {/* Zone 2: 5 concise single-line nav links */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
            {navLinks.map((item) => (
              <button
                key={item.id}
                onClick={() => setActiveModule(item.id)}
                className={`transition-colors whitespace-nowrap shrink-0 py-1 border-b-2 ${
                  activeModule === item.id
                    ? 'text-cyan-300 border-cyan-400'
                    : 'text-slate-400 border-transparent hover:text-white'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          {/* Zone 3: Session Badge + Primary Action */}
          <div className="flex items-center gap-3 shrink-0">
            {authUser && (
              <div className="hidden sm:flex items-center gap-2 text-xs text-slate-300 bg-[#0B1220] border border-slate-800 rounded-lg px-2.5 py-1.5">
                <span className="text-cyan-300 font-mono">{authUser.displayName}</span>
                <button
                  type="button"
                  onClick={() => {
                    void performLogout();
                  }}
                  className="text-slate-400 hover:text-rose-300 underline ml-1"
                >
                  Sign Out
                </button>
              </div>
            )}
            <button
              onClick={() => setActiveModule('vault')}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-cyan-500 text-slate-950 hover:bg-cyan-400 transition-colors whitespace-nowrap shrink-0"
            >
              Encrypted Vault
            </button>
          </div>
        </div>
      </header>

      {/* Main 1440px Spatial Workspace */}
      <main className="flex-1 max-w-[1440px] w-full mx-auto px-6 py-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Spatial Rail: Mini Hologram + Hand Gesture Camera + Module Switcher */}
        <aside className="lg:col-span-4 xl:col-span-3 space-y-4">
          {activeModule !== 'core' && (
            <div className="bg-[#0B1220] border border-slate-800 rounded-xl overflow-hidden">
              <div className="h-52 w-full">
                <HoloCoreCanvas
                  activeModule={activeModule}
                  hologramMode={vault.settings.hologramMode}
                  palette={vault.settings.hologramPalette}
                  gesture={gesture}
                  handCoords={handCoords}
                  isListening={speech.isListening}
                  isSpeaking={speech.isSpeaking}
                  explosionFactor={explosionFactor}
                  wireframeOnly={wireframeOnly}
                  resetSignal={resetSignal}
                />
              </div>
              <div className="px-4 py-2.5 border-t border-slate-800 flex items-center justify-between text-xs text-slate-400">
                <span>Hologram Active</span>
                <button
                  onClick={() => setActiveModule('core')}
                  className="text-cyan-300 hover:text-cyan-200 font-medium"
                >
                  Expand Core
                </button>
              </div>
            </div>
          )}

          <GestureCamera onGesture={handleGestureEvent} activeGesture={gesture} />

          <div className="bg-[#0B1220] border border-slate-800 rounded-xl p-2 space-y-1">
            {railItems.map((item) => (
              <button
                key={item.id}
                onClick={() => setActiveModule(item.id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                  activeModule === item.id
                    ? 'bg-cyan-500/15 text-cyan-200'
                    : 'text-slate-300 hover:bg-slate-900 hover:text-white'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            ))}
          </div>
        </aside>

        {/* Right Primary Workspace */}
        <section className="lg:col-span-8 xl:col-span-9 space-y-6 min-w-0">
          {/* Unified Voice & Command Directive Bar */}
          <div className="bg-[#0B1220] border border-slate-800 rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
              <div>
                Inference: <span className="text-cyan-300 font-medium">{engineDisplay}</span> · Storage: AES-GCM-256 Local
              </div>
              <div className="flex items-center gap-3">
                <button
                  onClick={() =>
                    updateVault((p) => ({
                      ...p,
                      settings: { ...p.settings, voiceEnabled: !p.settings.voiceEnabled },
                    }))
                  }
                  className="inline-flex items-center gap-1 text-slate-300 hover:text-white"
                >
                  {vault.settings.voiceEnabled ? (
                    <Volume2 className="w-3.5 h-3.5 text-cyan-400" />
                  ) : (
                    <VolumeX className="w-3.5 h-3.5 text-slate-500" />
                  )}
                  {vault.settings.voiceEnabled ? 'Voice On' : 'Voice Muted'}
                </button>
              </div>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!commandInput.trim()) return;
                const val = commandInput;
                setCommandInput('');
                handleDirective(val, 'text');
              }}
              className="flex flex-col sm:flex-row gap-2"
            >
              <button
                type="button"
                onClick={speech.startListening}
                className={`px-3.5 py-2.5 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                  speech.isListening
                    ? 'bg-rose-500 text-white'
                    : 'bg-slate-800 text-cyan-300 hover:bg-slate-700'
                }`}
              >
                {speech.isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                {speech.isListening ? 'Listening...' : 'Voice Trigger'}
              </button>

              <input
                value={speech.interimText || commandInput}
                onChange={(e) => setCommandInput(e.target.value)}
                placeholder='Command SENORITA (e.g. "Dim living room lights to 30%", "Send WhatsApp to Pepper saying on my way", "Build a calculator")'
                className="flex-1 bg-[#060A12] border border-slate-700 rounded-lg px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500"
              />

              <button
                type="submit"
                disabled={isProcessing || !commandInput.trim()}
                className="px-4 py-2.5 rounded-lg bg-cyan-500 text-slate-950 text-xs font-semibold hover:bg-cyan-400 disabled:opacity-50 inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
                {isProcessing ? 'Executing...' : 'Execute'}
              </button>
            </form>

            {speech.micError && (
              <p className="text-xs text-amber-300">{speech.micError}</p>
            )}

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-400">
              <span>Quick commands:</span>
              <button
                onClick={() => handleDirective('Switch hologram to blueprint mode', 'text')}
                className="text-slate-300 hover:text-cyan-300 transition-colors"
              >
                Blueprint CAD
              </button>
              <span aria-hidden="true">·</span>
              <button
                onClick={() => handleDirective('Deep work', 'text')}
                className="text-slate-300 hover:text-cyan-300 transition-colors"
              >
                Run Deep Work
              </button>
              <span aria-hidden="true">·</span>
              <button
                onClick={() => handleDirective('Dim living room lights to 30%', 'text')}
                className="text-slate-300 hover:text-cyan-300 transition-colors"
              >
                Dim living room lights
              </button>
              <span aria-hidden="true">·</span>
              <button
                onClick={() => handleDirective('Send WhatsApp to Pepper saying I am on my way', 'text')}
                className="text-slate-300 hover:text-cyan-300 transition-colors"
              >
                WhatsApp Pepper
              </button>
              <span aria-hidden="true">·</span>
              <button
                onClick={() => handleDirective('Take a note: Review Mark chassis tolerances tomorrow', 'text')}
                className="text-slate-300 hover:text-cyan-300 transition-colors"
              >
                Save voice note
              </button>
            </div>
          </div>

          {/* Core Holographic Command Center */}
          {activeModule === 'core' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
                {/* 3D Hologram Stage */}
                <div className="xl:col-span-7 bg-[#0B1220] border border-slate-800 rounded-xl overflow-hidden flex flex-col">
                  <div className="px-5 py-3.5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h1 className="text-lg font-display font-bold text-white">
                        Spatial Hologram Core
                      </h1>
                      <p className="text-xs text-slate-400">
                        Drag to orbit · Scroll to zoom · Use palm or swipe gestures
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {(['cyan', 'amber', 'emerald'] as HologramPalette[]).map((pal) => (
                        <button
                          key={pal}
                          onClick={() =>
                            updateVault((p) => ({
                              ...p,
                              settings: { ...p.settings, hologramPalette: pal },
                            }))
                          }
                          className={`px-2 py-1 rounded text-xs capitalize border transition-colors ${
                            vault.settings.hologramPalette === pal
                              ? 'bg-slate-800 border-cyan-500/50 text-white'
                              : 'border-slate-800 text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {pal}
                        </button>
                      ))}
                      <button
                        onClick={() => setResetSignal((n) => n + 1)}
                        aria-label="Reset hologram orientation"
                        className="p-1.5 rounded border border-slate-800 text-slate-400 hover:text-white"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Hologram Mode Switcher Bar */}
                  <div className="px-4 py-2.5 border-b border-slate-800/80 bg-[#080D18] flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-1">
                      {(
                        [
                          { id: 'arc_core', label: 'Arc Core' },
                          { id: 'neural_mesh', label: 'Neural Mesh' },
                          { id: 'blueprint_cad', label: 'CAD Blueprint' },
                          { id: 'tactical_globe', label: 'Tactical Globe' },
                          { id: 'audio_spectrum', label: 'Wave Matrix' },
                        ] as Array<{ id: HologramMode; label: string }>
                      ).map((mode) => (
                        <button
                          key={mode.id}
                          onClick={() =>
                            updateVault((p) => ({
                              ...p,
                              settings: { ...p.settings, hologramMode: mode.id },
                            }))
                          }
                          className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                            vault.settings.hologramMode === mode.id
                              ? 'bg-cyan-500/20 text-cyan-200'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {mode.label}
                        </button>
                      ))}
                    </div>

                    <div className="flex items-center gap-3 text-xs text-slate-400">
                      <label className="flex items-center gap-2 whitespace-nowrap">
                        <span>Explode</span>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          value={Math.round(explosionFactor * 100)}
                          onChange={(e) => setExplosionFactor(Number(e.target.value) / 100)}
                          className="w-20 accent-cyan-500 cursor-pointer"
                        />
                      </label>
                      <button
                        onClick={() => setWireframeOnly((v) => !v)}
                        className={`px-2 py-1 rounded border text-xs whitespace-nowrap ${
                          wireframeOnly
                            ? 'border-cyan-500/50 text-cyan-200 bg-cyan-500/15'
                            : 'border-slate-800 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        Wireframe
                      </button>
                    </div>
                  </div>

                  <div className="h-[340px] w-full bg-[#060A12]">
                    <HoloCoreCanvas
                      activeModule={activeModule}
                      hologramMode={vault.settings.hologramMode}
                      palette={vault.settings.hologramPalette}
                      gesture={gesture}
                      handCoords={handCoords}
                      isListening={speech.isListening}
                      isSpeaking={speech.isSpeaking}
                      explosionFactor={explosionFactor}
                      wireframeOnly={wireframeOnly}
                      resetSignal={resetSignal}
                    />
                  </div>
                </div>

                {/* Live Command & Autonomous Action Feed */}
                <div className="xl:col-span-5 bg-[#0B1220] border border-slate-800 rounded-xl p-5 flex flex-col">
                  <h2 className="text-sm font-semibold text-white mb-3">
                    Assistant Log & Autonomous Actions
                  </h2>
                  <div className="flex-1 space-y-3 max-h-[360px] overflow-y-auto pr-1">
                    {vault.commands.map((cmd) => (
                      <div
                        key={cmd.id}
                        className={`p-3 rounded-lg border text-sm ${
                          cmd.role === 'user'
                            ? 'bg-slate-900/80 border-slate-800 text-slate-200'
                            : 'bg-cyan-950/25 border-cyan-500/25 text-slate-100'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 text-xs text-slate-400 mb-1">
                          <span className="font-medium text-cyan-300">
                            {cmd.role === 'user' ? `You (${cmd.source})` : 'SENORITA'}
                          </span>
                          <span className="font-mono tabular-nums">
                            {new Date(cmd.timestamp).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                        </div>
                        <p className="leading-relaxed text-xs sm:text-sm">{cmd.text}</p>
                        {cmd.actionSummary && (
                          <div className="mt-1.5 text-xs text-amber-300">
                            Action: {cmd.actionSummary}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* 4-Column Operational Summary Strip */}
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                <button
                  onClick={() => setActiveModule('home')}
                  className="text-left bg-[#0B1220] border border-slate-800 hover:border-cyan-500/40 rounded-xl p-4 transition-colors"
                >
                  <div className="text-xs text-slate-400">Smart Home Grid</div>
                  <div className="text-2xl font-display font-bold text-white tabular-nums mt-1">
                    {vault.devices.filter((d) => d.isOn).length}/{vault.devices.length} Active
                  </div>
                  <div className="text-xs text-cyan-300 mt-1">Manage lights & climate</div>
                </button>

                <button
                  onClick={() => setActiveModule('calendar')}
                  className="text-left bg-[#0B1220] border border-slate-800 hover:border-cyan-500/40 rounded-xl p-4 transition-colors"
                >
                  <div className="text-xs text-slate-400">Next Calendar Event</div>
                  <div className="text-sm font-semibold text-white truncate mt-1.5">
                    {nextUpcomingEvent ? nextUpcomingEvent.title : 'No events'}
                  </div>
                  <div className="text-xs text-amber-300 font-mono tabular-nums mt-1">
                    {nextUpcomingEvent ? `${nextUpcomingEvent.startTime} · ${vault.tasks.filter((t) => !t.completed).length} tasks` : 'Sync .ics calendar'}
                  </div>
                </button>

                <button
                  onClick={() => setActiveModule('comms')}
                  className="text-left bg-[#0B1220] border border-slate-800 hover:border-cyan-500/40 rounded-xl p-4 transition-colors"
                >
                  <div className="text-xs text-slate-400">Private Contacts & Comms</div>
                  <div className="text-2xl font-display font-bold text-white tabular-nums mt-1">
                    {vault.contacts.length} Contacts
                  </div>
                  <div className="text-xs text-cyan-300 mt-1">WhatsApp, Calls & Email</div>
                </button>

                <button
                  onClick={() => setActiveModule('studio')}
                  className="text-left bg-[#0B1220] border border-slate-800 hover:border-cyan-500/40 rounded-xl p-4 transition-colors"
                >
                  <div className="text-xs text-slate-400">Generated Code Apps</div>
                  <div className="text-2xl font-display font-bold text-white tabular-nums mt-1">
                    {vault.snippets.length} Modules
                  </div>
                  <div className="text-xs text-cyan-300 mt-1">Open App Builder Studio</div>
                </button>
              </div>
            </div>
          )}

          {activeModule === 'agent' && (
            <AgentWorkspace
              task={agentTask}
              ollamaEndpoint={vault.settings.ollamaEndpoint}
              ollamaModel={vault.settings.ollamaModel}
              useOllama={vault.settings.inferenceMode === 'ollama_local'}
              onUpdateOllamaConfig={(patch) =>
                updateVault((prev) => ({
                  ...prev,
                  settings: {
                    ...prev.settings,
                    ...(patch.ollamaEndpoint !== undefined ? { ollamaEndpoint: patch.ollamaEndpoint } : {}),
                    ...(patch.ollamaModel !== undefined ? { ollamaModel: patch.ollamaModel } : {}),
                    ...(patch.useOllama !== undefined
                      ? { inferenceMode: patch.useOllama ? 'ollama_local' : 'local_browser' }
                      : {}),
                  },
                }))
              }
              onRunAgentPrompt={(p) => runAutonomousAgentPrompt(p, 'text')}
              onResumeInterruptedTask={(taskId) => {
                setIsProcessing(true);
                void agentCore
                  .resumeInterruptedTask(
                    taskId,
                    {
                      ollamaEndpoint: vault.settings.ollamaEndpoint,
                      ollamaModel: vault.settings.ollamaModel,
                      useOllama: vault.settings.inferenceMode === 'ollama_local',
                    },
                    {
                      onTaskChange: (nextTask) => setAgentTask({ ...nextTask }),
                      onVoiceUpdate: (msg) => speech.speak(msg),
                      onLegacyDirective: executeLegacyLocalDirective,
                    }
                  )
                  .finally(() => setIsProcessing(false));
              }}
              onPause={() => agentCore.pause()}
              onResume={() => agentCore.resume()}
              onStop={() => agentCore.stop()}
              onRetry={() => {
                void agentCore.retryCurrentTask();
              }}
              onApprove={() => {
                void agentCore.resolveApproval(true);
              }}
              onReject={() => {
                void agentCore.resolveApproval(false);
              }}
            />
          )}

          {activeModule === 'home' && (
            <SmartHomePanel
              devices={vault.devices}
              onUpdateDevice={(id, patch) =>
                updateVault((prev) => ({
                  ...prev,
                  devices: prev.devices.map((d) => (d.id === id ? { ...d, ...patch } : d)),
                }))
              }
              onApplyScene={(scene) => {
                applyHomeScene(scene);
                speech.speak(`Applied ${scene.replace('_', ' ')} home profile.`);
              }}
            />
          )}

          {activeModule === 'routines' && (
            <RoutinesPanel
              routines={vault.routines}
              apps={vault.apps}
              onRunRoutine={executeRoutine}
              onAddRoutine={(newRtn) =>
                updateVault((prev) => ({
                  ...prev,
                  routines: [
                    { ...newRtn, id: `rtn-${Date.now()}`, runCount: 0 },
                    ...prev.routines,
                  ],
                }))
              }
              onDeleteRoutine={(id) =>
                updateVault((prev) => ({
                  ...prev,
                  routines: prev.routines.filter((r) => r.id !== id),
                }))
              }
            />
          )}

          {activeModule === 'calendar' && (
            <CalendarTasksPanel
              events={vault.events}
              tasks={vault.tasks}
              onAddEvent={(evt) =>
                updateVault((prev) => {
                  const created: CalendarEvent = { ...evt, id: `evt-${Date.now()}` };
                  const nextEvents = [...prev.events, created];
                  const suggested = synthesizeSuggestedTasks(nextEvents, prev.tasks);
                  return {
                    ...prev,
                    events: nextEvents,
                    tasks: [...suggested, ...prev.tasks],
                  };
                })
              }
              onImportEvents={(imported) =>
                updateVault((prev) => {
                  const nextEvents = [...prev.events, ...imported];
                  const suggested = synthesizeSuggestedTasks(nextEvents, prev.tasks);
                  return {
                    ...prev,
                    events: nextEvents,
                    tasks: [...suggested, ...prev.tasks],
                  };
                })
              }
              onDeleteEvent={(id) =>
                updateVault((prev) => ({
                  ...prev,
                  events: prev.events.filter((e) => e.id !== id),
                }))
              }
              onToggleTask={(id) =>
                updateVault((prev) => ({
                  ...prev,
                  tasks: prev.tasks.map((t) =>
                    t.id === id ? { ...t, completed: !t.completed } : t
                  ),
                }))
              }
              onAddTask={(t) =>
                updateVault((prev) => ({
                  ...prev,
                  tasks: [{ ...t, id: `task-${Date.now()}` }, ...prev.tasks],
                }))
              }
              onSynthesizeTasks={() => {
                const newSuggestions = synthesizeSuggestedTasks(vault.events, vault.tasks);
                if (newSuggestions.length > 0) {
                  updateVault((prev) => ({
                    ...prev,
                    tasks: [...newSuggestions, ...prev.tasks],
                  }));
                }
                return newSuggestions.length;
              }}
            />
          )}

          {activeModule === 'apps' && (
            <AppLauncherPanel
              apps={vault.apps}
              onLaunchApp={(app: InstalledApp) => {
                updateVault((prev) => ({
                  ...prev,
                  apps: prev.apps.map((a) =>
                    a.id === app.id
                      ? { ...a, launchCount: a.launchCount + 1, lastLaunched: new Date().toISOString() }
                      : a
                  ),
                }));
              }}
              onAddApp={(newApp) =>
                updateVault((prev) => ({
                  ...prev,
                  apps: [
                    ...prev.apps,
                    { ...newApp, id: `app-${Date.now()}`, launchCount: 0 },
                  ],
                }))
              }
            />
          )}

          {activeModule === 'studio' && (
            <CodeStudioPanel
              snippets={vault.snippets}
              inferenceMode={vault.settings.inferenceMode}
              isGenerating={isGeneratingCode}
              onGenerateSnippet={async (promptText, lang) => {
                const generated = await generateSnippetWithActiveEngine(promptText, lang, vault);
                updateVault((prev) => ({
                  ...prev,
                  snippets: [
                    {
                      id: `snip-${Date.now()}`,
                      title: generated.title,
                      prompt: promptText,
                      language: generated.language,
                      code: generated.code,
                      createdAt: new Date().toISOString(),
                      engine: generated.engine,
                    },
                    ...prev.snippets,
                  ],
                }));
              }}
            />
          )}

          {activeModule === 'notes' && (
            <EncryptedNotesPanel
              notes={vault.notes}
              onAddNote={(newNote) =>
                updateVault((prev) => ({
                  ...prev,
                  notes: [
                    {
                      ...newNote,
                      id: `note-${Date.now()}`,
                      updatedAt: new Date().toISOString(),
                    },
                    ...prev.notes,
                  ],
                }))
              }
              onTogglePin={(id) =>
                updateVault((prev) => ({
                  ...prev,
                  notes: prev.notes.map((n) =>
                    n.id === id ? { ...n, pinned: !n.pinned } : n
                  ),
                }))
              }
              onDeleteNote={(id) =>
                updateVault((prev) => ({
                  ...prev,
                  notes: prev.notes.filter((n) => n.id !== id),
                }))
              }
              onSendNoteToStudio={async (note) => {
                const generated = await generateSnippetWithActiveEngine(
                  `${note.title}: ${note.content}`,
                  'html',
                  vault
                );
                updateVault((prev) => ({
                  ...prev,
                  snippets: [
                    {
                      id: `snip-${Date.now()}`,
                      title: generated.title,
                      prompt: note.title,
                      language: generated.language,
                      code: generated.code,
                      createdAt: new Date().toISOString(),
                      engine: generated.engine,
                    },
                    ...prev.snippets,
                  ],
                }));
                setActiveModule('studio');
              }}
              onSendNoteToEmail={(note) => {
                const primary = vault.contacts[0];
                updateVault((prev) => ({
                  ...prev,
                  emails: [
                    {
                      id: `eml-${Date.now()}`,
                      to: primary?.email || 'contact@local',
                      toName: primary?.name || 'Contact',
                      subject: note.title,
                      body: note.content,
                      status: 'draft',
                      updatedAt: new Date().toISOString(),
                    },
                    ...prev.emails,
                  ],
                }));
                setActiveModule('comms');
              }}
            />
          )}

          {activeModule === 'comms' && (
            <CommsContactsPanel
              contacts={vault.contacts}
              messages={vault.messages}
              calls={vault.calls}
              emails={vault.emails}
              onAddContact={(c) =>
                updateVault((prev) => ({
                  ...prev,
                  contacts: [...prev.contacts, { ...c, id: `cnt-${Date.now()}` }],
                }))
              }
              onDeleteContact={(id) =>
                updateVault((prev) => ({
                  ...prev,
                  contacts: prev.contacts.filter((c) => c.id !== id),
                }))
              }
              onToggleFavorite={(id) =>
                updateVault((prev) => ({
                  ...prev,
                  contacts: prev.contacts.map((c) =>
                    c.id === id ? { ...c, favorite: !c.favorite } : c
                  ),
                }))
              }
              onSendWhatsApp={(contact: Contact, body: string, autonomous?: boolean) =>
                updateVault((prev) => ({
                  ...prev,
                  messages: [
                    ...prev.messages,
                    {
                      id: `msg-${Date.now()}`,
                      contactId: contact.id,
                      contactName: contact.name,
                      channel: 'whatsapp',
                      direction: 'outbound',
                      body,
                      timestamp: new Date().toISOString(),
                      status: 'sent',
                      autonomous,
                    },
                  ],
                }))
              }
              onPlaceCall={(contact: Contact) =>
                updateVault((prev) => ({
                  ...prev,
                  calls: [
                    {
                      id: `call-${Date.now()}`,
                      contactId: contact.id,
                      contactName: contact.name,
                      phone: contact.phone,
                      timestamp: new Date().toISOString(),
                      durationSec: 0,
                      status: 'initiated',
                    },
                    ...prev.calls,
                  ],
                }))
              }
              onSaveEmail={(mail) =>
                updateVault((prev) => ({
                  ...prev,
                  emails: [
                    {
                      ...mail,
                      id: `eml-${Date.now()}`,
                      updatedAt: new Date().toISOString(),
                    },
                    ...prev.emails,
                  ],
                }))
              }
              onDispatchEmail={(id) =>
                updateVault((prev) => ({
                  ...prev,
                  emails: prev.emails.map((m) =>
                    m.id === id
                      ? { ...m, status: 'sent', updatedAt: new Date().toISOString(), autonomous: true }
                      : m
                  ),
                }))
              }
            />
          )}

          {activeModule === 'vault' && (
            <VaultSettingsPanel
              settings={vault.settings}
              vaultMeta={vaultMeta}
              onUpdateSettings={(patch) =>
                updateVault((prev) => ({
                  ...prev,
                  settings: { ...prev.settings, ...patch },
                }))
              }
              onSetPassphrase={async (newPass) => {
                const rec = await setCustomVaultPassphrase(vault, newPass);
                setPassphrase(newPass);
                setVaultMeta({
                  updatedAt: rec.updatedAt,
                  ciphertextLength: rec.ciphertext.length,
                  customPassphrase: true,
                });
              }}
              onLockVault={() => {
                setVault(null);
                setPassphrase('');
                setIsLocked(true);
              }}
              onExportEncryptedVault={async () => {
                const record = await getVaultRecordMeta();
                if (!record) return;
                const blob = new Blob([JSON.stringify(record, null, 2)], {
                  type: 'application/json',
                });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `senorita-backup-${new Date().toISOString().slice(0, 10)}.senoritavault`;
                a.click();
                URL.revokeObjectURL(url);
              }}
              onResetVault={async () => {
                await clearVaultStorage();
                const devicePass = getOrCreateDevicePassphrase();
                const fresh = createInitialVaultData();
                const rec = await encryptAndSaveVault(fresh, devicePass);
                setPassphrase(devicePass);
                setVault(fresh);
                setVaultMeta({
                  updatedAt: rec.updatedAt,
                  ciphertextLength: rec.ciphertext.length,
                  customPassphrase: false,
                });
              }}
            />
          )}
        </section>
      </main>
    </div>
  );
}
