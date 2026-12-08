import { postToolJson } from '../services/ExecutionService';

export interface BrowserToolInput {
  taskId: string;
  action:
    | 'navigate'
    | 'search'
    | 'youtube_search'
    | 'click'
    | 'fill'
    | 'scroll'
    | 'extract'
    | 'screenshot'
    | 'new_tab'
    | 'switch_tab'
    | 'close_tab'
    | 'download';
  url?: string;
  query?: string;
  selector?: string;
  text?: string;
  direction?: 'up' | 'down';
  tabIndex?: number;
  approvalId?: string;
  idempotencyKey?: string;
}

export interface BrowserToolOutput {
  ok: boolean;
  url: string;
  title: string;
  textExcerpt: string;
  links: Array<{ text: string; href: string }>;
  interactiveElements: Array<{ tag: string; role: string; label: string; selectorHint: string }>;
  screenshotUrl?: string;
  screenshotPath?: string;
  tabs: Array<{ index: number; title: string; url: string; active: boolean }>;
  blockedByGate?: boolean;
  gateReason?: string;
  downloadedFile?: string;
  error?: string;
}

export async function executeBrowserTool(input: BrowserToolInput): Promise<BrowserToolOutput> {
  if (input.action === 'navigate' && !input.url?.trim()) {
    throw new Error('Browser navigate requires a valid URL.');
  }
  if ((input.action === 'search' || input.action === 'youtube_search') && !input.query?.trim()) {
    throw new Error('Browser search requires a search query.');
  }
  return postToolJson<BrowserToolOutput>('/api/tools/browser/action', input as unknown as Record<string, unknown>);
}
