import { authFetch } from '../services/AuthClient';
import { PermissionLevel } from '../types/agent';

export const PERMISSION_LABELS: Record<PermissionLevel, { title: string; badge: string; requiresApproval: boolean }> = {
  1: { title: 'LEVEL 1 · Read-Only Operation', badge: 'Read-Only', requiresApproval: false },
  2: { title: 'LEVEL 2 · Reversible Local Action', badge: 'Local Write', requiresApproval: false },
  3: { title: 'LEVEL 3 · External Submission / Comms', badge: 'Approval Required', requiresApproval: true },
  4: { title: 'LEVEL 4 · Destructive / Sensitive Action', badge: 'High Risk · Approval Required', requiresApproval: true },
};

export function requiresUserApproval(level: PermissionLevel): boolean {
  return level >= 3;
}

export async function issueServerApproval(params: {
  taskId: string;
  stepId: string;
  toolName: string;
  args: Record<string, unknown>;
  decision: 'approved' | 'rejected';
}): Promise<{ approvalId: string; permissionLevel: PermissionLevel; decision: 'approved' | 'rejected'; expiresAt: string }> {
  const res = await authFetch('/api/permissions/approve', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(typeof data?.error === 'string' ? data.error : `Failed to record permission decision (${res.status})`);
  }
  return data;
}

export async function recordAuditDecision(params: {
  taskId: string;
  toolName: string;
  permissionLevel: PermissionLevel;
  decision: 'auto_approved' | 'user_approved' | 'user_rejected' | 'blocked';
  summary: string;
}): Promise<void> {
  try {
    await authFetch('/api/memory/audit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
  } catch {
    // Non-fatal if audit endpoint temporarily unreachable
  }
}
