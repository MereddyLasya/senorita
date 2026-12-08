import type { ChildProcess } from 'node:child_process';

interface ActiveTaskEntry {
  userId: string;
  controller: AbortController;
  children: Set<ChildProcess>;
  cancelled: boolean;
}

const activeTasks = new Map<string, ActiveTaskEntry>();

export function registerTaskController(taskId: string, userId: string): AbortSignal {
  const existing = activeTasks.get(taskId);
  if (existing && !existing.cancelled) {
    return existing.controller.signal;
  }
  const entry: ActiveTaskEntry = {
    userId,
    controller: new AbortController(),
    children: new Set(),
    cancelled: false,
  };
  activeTasks.set(taskId, entry);
  return entry.controller.signal;
}

export function attachTaskChildProcess(taskId: string, child: ChildProcess): void {
  const entry = activeTasks.get(taskId);
  if (!entry) return;
  if (entry.cancelled) {
    try {
      child.kill('SIGTERM');
    } catch {
      // ignore
    }
    return;
  }
  entry.children.add(child);
  child.once('close', () => {
    entry.children.delete(child);
  });
}

export function isTaskCancelled(taskId: string): boolean {
  return Boolean(activeTasks.get(taskId)?.cancelled);
}

export function cancelTaskExecution(taskId: string, userId: string): { found: boolean; terminatedProcesses: number } {
  const entry = activeTasks.get(taskId);
  if (!entry || entry.userId !== userId) {
    return { found: false, terminatedProcesses: 0 };
  }
  entry.cancelled = true;
  entry.controller.abort();

  let terminated = 0;
  for (const child of entry.children) {
    try {
      child.kill('SIGTERM');
      terminated++;
      setTimeout(() => {
        if (!child.killed) {
          try {
            child.kill('SIGKILL');
          } catch {
            // ignore
          }
        }
      }, 1500);
    } catch {
      // ignore
    }
  }
  return { found: true, terminatedProcesses: terminated };
}

export function clearTaskController(taskId: string): void {
  activeTasks.delete(taskId);
}
