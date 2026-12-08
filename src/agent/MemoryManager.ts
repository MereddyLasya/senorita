import { authFetch } from '../services/AuthClient';
import { AgentTaskState, MemoryStateSnapshot } from '../types/agent';

export interface FollowUpContext {
  lastPrompt: string;
  lastDomain: string;
  lastTopic?: string;
  lastFormat?: string;
  lastFolder?: string;
  lastArtifactPath?: string;
  lastArtifactArea?: 'docs' | 'files' | 'apps' | 'browser';
}

export class MemoryManager {
  private followUpContext: FollowUpContext | null = null;

  getFollowUpContext(): FollowUpContext | null {
    return this.followUpContext;
  }

  updateFollowUpContext(task: AgentTaskState): void {
    const firstFile = task.generatedFiles[0];
    this.followUpContext = {
      lastPrompt: task.prompt,
      lastDomain: task.intent.primaryDomain,
      lastTopic: task.intent.entities.topic || task.intent.entities.query,
      lastFormat: task.intent.entities.format,
      lastFolder: task.intent.entities.folderName,
      lastArtifactPath: firstFile?.relativePath,
      lastArtifactArea: firstFile?.area,
    };
  }

  async fetchState(): Promise<MemoryStateSnapshot> {
    const res = await authFetch('/api/memory/state');
    if (!res.ok) throw new Error('Failed to load memory state');
    return (await res.json()) as MemoryStateSnapshot;
  }

  async saveMemory(item: {
    kind: 'preference' | 'project' | 'workflow' | 'fact';
    title: string;
    content: string;
    tags?: string[];
    projectPath?: string;
  }): Promise<void> {
    const res = await authFetch('/api/memory/item', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(item),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to save memory');
    }
  }

  async deleteMemory(id: string): Promise<void> {
    await authFetch(`/api/memory/item/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  async updatePrivacy(privacy: MemoryStateSnapshot['privacy']): Promise<void> {
    await authFetch('/api/memory/privacy', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(privacy),
    });
  }

  async clearHistory(scope: 'tasks' | 'memories' | 'all'): Promise<void> {
    await authFetch('/api/memory/clear', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scope }),
    });
  }

  async exportMemoryJson(): Promise<Blob> {
    const res = await authFetch('/api/memory/export');
    if (!res.ok) {
      throw new Error('Failed to export memory archive');
    }
    return res.blob();
  }

  async persistTaskRun(task: AgentTaskState): Promise<void> {
    try {
      await authFetch('/api/memory/task-run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: task.id,
          prompt: task.prompt,
          intent: task.intent.primaryDomain,
          status: task.status === 'completed' ? 'completed' : task.status === 'stopped' ? 'stopped' : 'failed',
          stepsJson: JSON.stringify(task.steps.map((s) => ({ title: s.title, tool: s.toolName, status: s.status }))),
          summary: task.finalSummary || '',
          durationMs: task.elapsedMs,
          createdAt: task.startedAt,
        }),
      });

      if (task.status === 'completed') {
        await this.saveMemory({
          kind: 'workflow',
          title: `${task.intent.primaryDomain}: ${task.prompt.slice(0, 60)}`,
          content: task.finalSummary || task.prompt,
          tags: [task.intent.primaryDomain, ...task.intent.secondaryDomains],
          projectPath: task.generatedFiles[0]?.relativePath,
        });
      }
    } catch {
      // ignore non-critical persistence errors
    }
  }
}

export const memoryManager = new MemoryManager();
