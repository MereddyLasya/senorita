import crypto from 'node:crypto';
import { appendAuditLog, getMemoryDb } from './MemoryDB';

export type ServerPermissionLevel = 1 | 2 | 3 | 4;

interface ToolPolicy {
  level: ServerPermissionLevel;
  reason: string;
}

const SERVER_TOOL_POLICIES: Record<string, ToolPolicy> = {
  // Level 1: Read-only
  browser_navigate: { level: 1, reason: 'Public web navigation & DOM inspection' },
  browser_search: { level: 1, reason: 'Public web search' },
  browser_youtube_search: { level: 1, reason: 'Public YouTube search' },
  browser_extract: { level: 1, reason: 'Read-only page inspection' },
  browser_screenshot: { level: 1, reason: 'Capture browser screenshot' },
  research_run: { level: 1, reason: 'Live web research and verification' },
  file_list: { level: 1, reason: 'List files in authorized user workspace' },
  file_read: { level: 1, reason: 'Read file in authorized user workspace' },
  file_search: { level: 1, reason: 'Search files in authorized user workspace' },
  computer_inspect: { level: 1, reason: 'Inspect host environment capabilities' },
  computer_list_windows: { level: 1, reason: 'List desktop windows via companion' },

  // Level 2: Reversible local creation/modification
  document_create: { level: 2, reason: 'Create document in workspace/docs' },
  document_convert: { level: 2, reason: 'Convert document inside workspace/docs' },
  spreadsheet_create: { level: 2, reason: 'Create spreadsheet in workspace/docs' },
  presentation_create: { level: 2, reason: 'Create presentation in workspace/docs' },
  app_build: { level: 2, reason: 'Generate and test isolated app in workspace/apps' },
  file_create_folder: { level: 2, reason: 'Create folder inside user workspace' },
  file_write: { level: 2, reason: 'Write file inside user workspace' },
  file_rename: { level: 2, reason: 'Rename/move file inside user workspace' },
  file_copy: { level: 2, reason: 'Copy file inside user workspace' },
  file_organize: { level: 2, reason: 'Organize workspace files by type' },
  file_extract_zip: { level: 2, reason: 'Extract ZIP safely inside user workspace' },
  browser_download: { level: 2, reason: 'Download public file into workspace/browser/downloads' },

  // Level 3: External submissions, dependency installs, desktop UI actions
  browser_click: { level: 3, reason: 'Click interactive page element' },
  browser_fill: { level: 3, reason: 'Fill form input on external page' },
  app_install_deps: { level: 3, reason: 'Install external packages in isolated app workspace' },
  computer_mouse_click: { level: 3, reason: 'Perform desktop mouse click via companion' },
  computer_keyboard_type: { level: 3, reason: 'Type keyboard input via desktop companion' },
  computer_window_focus: { level: 3, reason: 'Focus desktop window via companion' },
  computer_launch_app: { level: 3, reason: 'Launch desktop application via companion' },
  computer_screenshot: { level: 3, reason: 'Capture desktop screen via companion' },
  legacy_comms_dispatch: { level: 3, reason: 'Send external message or email' },

  // Level 4: Destructive or sensitive operations
  file_delete: { level: 4, reason: 'Permanently delete workspace file or folder' },
  computer_desktop_gui: { level: 4, reason: 'Unrestricted desktop GUI automation' },
};

export function canonicalArgsHash(args: unknown): string {
  const stable = stableStringify(args ?? {});
  return crypto.createHash('sha256').update(stable).digest('hex');
}

function stableStringify(val: unknown): string {
  if (val === null || typeof val !== 'object') return JSON.stringify(val);
  if (Array.isArray(val)) return `[${val.map(stableStringify).join(',')}]`;
  const obj = val as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(',')}}`;
}

export function getServerToolPolicy(toolName: string): ToolPolicy {
  return SERVER_TOOL_POLICIES[toolName] ?? { level: 3, reason: `Execute tool "${toolName}"` };
}

export function issueStepApproval(params: {
  userId: string;
  taskId: string;
  stepId: string;
  toolName: string;
  args: unknown;
  decision: 'approved' | 'rejected';
}): { approvalId: string; permissionLevel: ServerPermissionLevel; expiresAt: string } {
  const db = getMemoryDb();
  const policy = getServerToolPolicy(params.toolName);
  const approvalId = `apr-${crypto.randomBytes(10).toString('hex')}`;
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 10 * 60 * 1000).toISOString();
  const argsHash = canonicalArgsHash(params.args);

  db.prepare(
    `INSERT INTO step_approvals (id, user_id, task_id, step_id, tool_name, permission_level, args_hash, decision, used, expires_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
  ).run(
    approvalId,
    params.userId,
    params.taskId,
    params.stepId,
    params.toolName,
    policy.level,
    argsHash,
    params.decision,
    expiresAt,
    now.toISOString()
  );

  appendAuditLog(
    {
      id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      userId: params.userId,
      taskId: params.taskId,
      toolName: params.toolName,
      permissionLevel: policy.level,
      decision: params.decision === 'approved' ? 'user_approved' : 'user_rejected',
      summary: `${policy.reason} (${params.decision})`,
      timestamp: now.toISOString(),
    },
    params.userId
  );

  return { approvalId, permissionLevel: policy.level, expiresAt };
}

/**
 * Revalidates server-side approval immediately prior to executing a Level 3/4 action.
 * Atomically marks the approval as consumed so it cannot be replayed.
 */
export function revalidateAndConsumeStepApproval(params: {
  userId: string;
  approvalId?: string;
  toolName: string;
  args: unknown;
}): void {
  const policy = getServerToolPolicy(params.toolName);
  if (policy.level < 3) {
    return;
  }

  if (!params.approvalId) {
    appendAuditLog(
      {
        id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        userId: params.userId,
        taskId: 'direct-api',
        toolName: params.toolName,
        permissionLevel: policy.level,
        decision: 'blocked',
        summary: `Blocked Level ${policy.level} action without server approval token`,
        timestamp: new Date().toISOString(),
      },
      params.userId
    );
    const err = new Error(
      `Explicit Level ${policy.level} server approval is required for "${params.toolName}".`
    );
    (err as Error & { statusCode?: number }).statusCode = 403;
    throw err;
  }

  const db = getMemoryDb();
  const row = db
    .prepare(
      `SELECT id, user_id AS userId, tool_name AS toolName, args_hash AS argsHash, decision, used, expires_at AS expiresAt
       FROM step_approvals
       WHERE id = ? AND user_id = ?`
    )
    .get(params.approvalId, params.userId) as
    | {
        id: string;
        userId: string;
        toolName: string;
        argsHash: string;
        decision: string;
        used: number;
        expiresAt: string;
      }
    | undefined;

  if (!row || row.decision !== 'approved' || row.used !== 0) {
    const err = new Error('Permission approval token is missing, rejected, or already consumed.');
    (err as Error & { statusCode?: number }).statusCode = 403;
    throw err;
  }

  if (new Date(row.expiresAt).getTime() <= Date.now()) {
    const err = new Error('Permission approval token has expired. Please re-approve.');
    (err as Error & { statusCode?: number }).statusCode = 403;
    throw err;
  }

  const expectedHash = canonicalArgsHash(params.args);
  if (row.toolName !== params.toolName || row.argsHash !== expectedHash) {
    const err = new Error('Permission approval does not match the requested tool or parameters.');
    (err as Error & { statusCode?: number }).statusCode = 403;
    throw err;
  }

  const update = db
    .prepare('UPDATE step_approvals SET used = 1 WHERE id = ? AND user_id = ? AND used = 0')
    .run(params.approvalId, params.userId);
  if (update.changes !== 1) {
    const err = new Error('Permission approval already consumed.');
    (err as Error & { statusCode?: number }).statusCode = 403;
    throw err;
  }
}
