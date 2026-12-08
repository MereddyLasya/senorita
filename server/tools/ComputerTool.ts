import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { registerArtifact } from '../services/MemoryDB';
import { createDownloadTicket } from '../services/AuthService';
import { isSafeLocalLoopbackUrl } from '../services/NetworkSecurity';
import { getAreaRoot, resolveSafePath, toWorkspaceRelative } from '../services/WorkspaceService';

export interface ComputerEnvironmentInfo {
  platform: string;
  arch: string;
  hostname: string;
  hasGuiDisplay: boolean;
  displayVar: string | null;
  companionConnected: boolean;
  companionEndpoint: string;
  availableCliTools: Record<string, boolean>;
  workspaceRoot: string;
  browserVsDesktopNote: string;
  capabilityNote: string;
}

const INSPECTABLE_TOOLS = ['node', 'npm', 'python3', 'git', 'ollama', 'chromium', 'code', 'xdg-open'];

function getCompanionEndpoint(): string {
  const raw = process.env.SENORITA_COMPANION_URL || 'http://127.0.0.1:47291';
  return isSafeLocalLoopbackUrl(raw) ? raw.replace(/\/$/, '') : 'http://127.0.0.1:47291';
}

export async function probeDesktopCompanion(): Promise<{ connected: boolean; endpoint: string; capabilities?: unknown }> {
  const endpoint = getCompanionEndpoint();
  try {
    const res = await fetch(`${endpoint}/health`, { signal: AbortSignal.timeout(1500) });
    if (!res.ok) return { connected: false, endpoint };
    const data = await res.json();
    return { connected: Boolean(data?.ok), endpoint, capabilities: data?.capabilities };
  } catch {
    return { connected: false, endpoint };
  }
}

export function inspectComputerEnvironment(userId = 'default'): ComputerEnvironmentInfo {
  const availableCliTools: Record<string, boolean> = {};
  for (const bin of INSPECTABLE_TOOLS) {
    const res = spawnSync('which', [bin], { encoding: 'utf8', timeout: 1500, shell: false });
    availableCliTools[bin] = res.status === 0 && Boolean(res.stdout?.trim());
  }

  const displayVar = process.env.DISPLAY || process.env.WAYLAND_DISPLAY || null;
  const hasGuiDisplay = Boolean(displayVar);
  const endpoint = getCompanionEndpoint();

  return {
    platform: os.platform(),
    arch: os.arch(),
    hostname: os.hostname(),
    hasGuiDisplay,
    displayVar,
    companionConnected: false,
    companionEndpoint: endpoint,
    availableCliTools,
    workspaceRoot: getAreaRoot('files', userId),
    browserVsDesktopNote:
      'Browser Automation (Playwright headless Chromium) operates inside isolated browser sessions for web apps. Desktop OS Control (mouse, keyboard, native windows, screen capture) operates exclusively through the separately installed Senorita Desktop Companion with explicit user approval.',
    capabilityNote: hasGuiDisplay
      ? 'Graphical display detected. Browser automation uses Playwright; native desktop automation uses the authenticated Senorita Desktop Companion.'
      : 'Running in a headless Linux server container (no X11/Wayland desktop GUI). Browser workflows run via headless Playwright Chromium, while native OS mouse/keyboard/window automation requires launching the standalone Senorita Desktop Companion on your workstation.',
  };
}

export async function runComputerAction(params: {
  action:
    | 'inspect_env'
    | 'check_app'
    | 'open_workspace_folder'
    | 'desktop_gui_action'
    | 'list_windows'
    | 'window_focus'
    | 'mouse_click'
    | 'keyboard_type'
    | 'launch_app'
    | 'capture_screenshot';
  userId?: string;
  taskId?: string;
  appName?: string;
  detail?: string;
  x?: number;
  y?: number;
  text?: string;
  title?: string;
}): Promise<{
  ok: boolean;
  environment: ComputerEnvironmentInfo;
  message: string;
  supportedHere: boolean;
  screenshotUrl?: string;
  windows?: string[];
}> {
  const userId = params.userId || 'default';
  const env = inspectComputerEnvironment(userId);
  const probe = await probeDesktopCompanion();
  env.companionConnected = probe.connected;

  if (params.action === 'inspect_env') {
    return {
      ok: true,
      environment: env,
      supportedHere: true,
      message: env.capabilityNote,
    };
  }

  if (params.action === 'check_app') {
    const clean = (params.appName || '').toLowerCase().replace(/[^a-z0-9_-]/g, '');
    const res = clean
      ? spawnSync('which', [clean], { encoding: 'utf8', timeout: 1500, shell: false })
      : null;
    const found = Boolean(res && res.status === 0 && res.stdout?.trim());
    return {
      ok: true,
      environment: env,
      supportedHere: found,
      message: found
        ? `Binary "${clean}" is installed at ${res?.stdout.trim()}.`
        : `Desktop binary "${params.appName || 'unknown'}" is not installed inside this backend host. Use Playwright for web apps or connect the Desktop Companion on your workstation.`,
    };
  }

  if (params.action === 'open_workspace_folder') {
    return {
      ok: true,
      environment: env,
      supportedHere: true,
      message: `Authorized user workspace folder is active at ${env.workspaceRoot}.`,
    };
  }

  // All real OS mouse/keyboard/window/screenshot actions delegate strictly to the paired Desktop Companion
  if (!probe.connected) {
    return {
      ok: false,
      environment: env,
      supportedHere: false,
      message:
        'Senorita Desktop Companion is not connected on localhost:47291. Native OS mouse, keyboard, window, and desktop screenshot actions require running `companion/senorita-companion.mjs` on your workstation with SENORITA_COMPANION_TOKEN. Headless Playwright browser automation remains available independently.',
    };
  }

  const companionToken = process.env.SENORITA_COMPANION_TOKEN || '';
  if (!companionToken) {
    return {
      ok: false,
      environment: env,
      supportedHere: false,
      message: 'SENORITA_COMPANION_TOKEN is not configured in the backend environment.',
    };
  }

  const mappedAction = params.action === 'desktop_gui_action' ? 'list_windows' : params.action;
  const resp = await fetch(`${probe.endpoint}/action`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Senorita-Companion-Token': companionToken,
    },
    body: JSON.stringify({
      action: mappedAction,
      x: params.x,
      y: params.y,
      text: params.text,
      title: params.title,
      appName: params.appName,
    }),
    signal: AbortSignal.timeout(8000),
  });

  const payload = (await resp.json().catch(() => ({}))) as {
    ok?: boolean;
    error?: string;
    message?: string;
    windows?: string[];
    imageBase64?: string;
  };

  if (!resp.ok || !payload.ok) {
    return {
      ok: false,
      environment: env,
      supportedHere: false,
      message: payload.error || `Desktop companion action failed (${resp.status}).`,
    };
  }

  let screenshotUrl: string | undefined;
  if (mappedAction === 'capture_screenshot' && payload.imageBase64) {
    const fname = `desktop-${Date.now().toString().slice(-5)}.png`;
    const abs = resolveSafePath('browser', path.join('screenshots', fname), userId);
    fs.writeFileSync(abs, Buffer.from(payload.imageBase64, 'base64'));
    const rel = toWorkspaceRelative('browser', abs, userId);
    const ticket = createDownloadTicket({ userId, area: 'browser', relativePath: rel });
    screenshotUrl = `/api/workspace/download?area=browser&path=${encodeURIComponent(rel)}&inline=1&ticket=${encodeURIComponent(ticket)}`;
    registerArtifact(
      {
        id: `art-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        userId,
        taskId: params.taskId || 'companion',
        name: fname,
        format: 'PNG',
        area: 'browser',
        relativePath: rel,
        sizeBytes: Buffer.from(payload.imageBase64, 'base64').length,
        validated: true,
        validationNote: 'Desktop Companion screen observation',
        previewUrl: screenshotUrl,
        createdAt: new Date().toISOString(),
      },
      userId
    );
  }

  return {
    ok: true,
    environment: env,
    supportedHere: true,
    message: payload.message || `Desktop companion executed "${mappedAction}".`,
    screenshotUrl,
    windows: payload.windows,
  };
}
