import { authFetch } from '../services/AuthClient';
import { postToolJson } from '../services/ExecutionService';

export interface ComputerToolResult {
  ok: boolean;
  supportedHere: boolean;
  message: string;
  screenshotUrl?: string;
  windows?: string[];
  environment: {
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
  };
}

export async function probeDesktopCompanionStatus(): Promise<{
  connected: boolean;
  endpoint: string;
  capabilities?: unknown;
}> {
  const res = await authFetch('/api/companion/status');
  if (!res.ok) {
    return { connected: false, endpoint: 'http://127.0.0.1:47291' };
  }
  return (await res.json()) as { connected: boolean; endpoint: string; capabilities?: unknown };
}

export async function executeComputerTool(args: {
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
  taskId?: string;
  approvalId?: string;
  appName?: string;
  detail?: string;
  x?: number;
  y?: number;
  text?: string;
  title?: string;
}): Promise<ComputerToolResult> {
  return postToolJson<ComputerToolResult>('/api/tools/computer/action', args as unknown as Record<string, unknown>);
}
