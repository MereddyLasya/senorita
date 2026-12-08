import { authFetch } from '../services/AuthClient';
import { AgentRoleId, AgentStep, AgentTaskState } from '../types/agent';
import { analyzeIntent } from './IntentAnalyzer';
import { createExecutionPlan } from './TaskPlanner';
import { ApprovalOutcome, executeTaskPlan } from './TaskExecutor';
import { memoryManager } from './MemoryManager';
import { issueServerApproval } from './PermissionManager';
import { localAIService } from '../services/LocalAIService';

export interface AgentRunCallbacks {
  onTaskChange: (task: AgentTaskState) => void;
  onVoiceUpdate?: (text: string) => void;
  onLegacyDirective?: (prompt: string) => Promise<{ reply: string; actionSummary?: string }>;
}

export interface ResumableTaskSummary {
  taskId: string;
  prompt: string;
  status: string;
  currentStepIndex: number;
  updatedAt: string;
}

export class AgentCore {
  private currentTask: AgentTaskState | null = null;
  private paused = false;
  private stopped = false;
  private resumeResolver: (() => void) | null = null;
  private approvalResolver: ((outcome: ApprovalOutcome) => void) | null = null;
  private approvalTargetStep: AgentStep | null = null;
  private callbacks: AgentRunCallbacks | null = null;
  private lastConfig = {
    ollamaEndpoint: 'http://127.0.0.1:11434',
    ollamaModel: 'llama3.2',
    useOllama: false,
  };

  getTask(): AgentTaskState | null {
    return this.currentTask;
  }

  pause(): void {
    this.paused = true;
  }

  resume(): void {
    this.paused = false;
    if (this.resumeResolver) {
      this.resumeResolver();
      this.resumeResolver = null;
    }
  }

  stop(): void {
    this.stopped = true;
    this.paused = false;
    const activeTaskId = this.currentTask?.id;
    if (activeTaskId) {
      void authFetch('/api/execution/cancel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ taskId: activeTaskId }),
      }).catch(() => {});
    }
    if (this.resumeResolver) {
      this.resumeResolver();
      this.resumeResolver = null;
    }
    if (this.approvalResolver) {
      this.approvalResolver({ approved: false });
      this.approvalResolver = null;
      this.approvalTargetStep = null;
    }
  }

  async resolveApproval(approved: boolean): Promise<void> {
    const resolver = this.approvalResolver;
    const step = this.approvalTargetStep;
    const task = this.currentTask;
    this.approvalResolver = null;
    this.approvalTargetStep = null;

    if (!resolver) return;
    if (!task || !step) {
      resolver({ approved: false });
      return;
    }

    try {
      const serverDecision = await issueServerApproval({
        taskId: task.id,
        stepId: step.id,
        toolName: step.toolName,
        args: step.args,
        decision: approved ? 'approved' : 'rejected',
      });
      resolver({
        approved: approved && serverDecision.decision === 'approved',
        approvalId: serverDecision.approvalId,
      });
    } catch {
      resolver({ approved: false });
    }
  }

  private async persistSnapshot(state: AgentTaskState): Promise<void> {
    await authFetch('/api/execution/snapshot', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        taskId: state.id,
        prompt: state.prompt,
        stateJson: JSON.stringify(state),
        status: state.status,
        currentStepIndex: state.currentStepIndex,
      }),
    }).catch(() => {});
  }

  async fetchResumableTasks(): Promise<ResumableTaskSummary[]> {
    const res = await authFetch('/api/execution/resumable');
    if (!res.ok) return [];
    const data = (await res.json()) as { tasks?: ResumableTaskSummary[] };
    return data.tasks || [];
  }

  async resumeInterruptedTask(
    taskId: string,
    config: { ollamaEndpoint: string; ollamaModel: string; useOllama: boolean },
    callbacks: AgentRunCallbacks
  ): Promise<AgentTaskState | null> {
    const res = await authFetch(`/api/execution/snapshot/${encodeURIComponent(taskId)}`);
    if (!res.ok) return null;
    const snap = (await res.json()) as { stateJson?: string };
    if (!snap.stateJson) return null;

    const restored = JSON.parse(snap.stateJson) as AgentTaskState;
    this.paused = false;
    this.stopped = false;
    this.callbacks = callbacks;
    this.lastConfig = config;

    const resumedState: AgentTaskState = {
      ...restored,
      status: 'running',
      pendingApproval: null,
      logs: [
        ...restored.logs,
        {
          id: `log-resume-${Date.now()}`,
          timestamp: new Date().toISOString(),
          level: 'info',
          message: `Resuming interrupted task "${restored.id}" from step ${restored.currentStepIndex + 1}/${restored.steps.length}.`,
        },
      ],
    };

    this.currentTask = resumedState;
    callbacks.onTaskChange(resumedState);
    return this.executeState(resumedState, config, callbacks);
  }

  async runPrompt(
    prompt: string,
    config: { ollamaEndpoint: string; ollamaModel: string; useOllama: boolean },
    callbacks: AgentRunCallbacks
  ): Promise<AgentTaskState> {
    this.paused = false;
    this.stopped = false;
    this.callbacks = callbacks;
    this.lastConfig = config;

    const taskId = `task-${Date.now()}`;
    const followUp = memoryManager.getFollowUpContext();
    const intent = analyzeIntent(prompt, followUp);

    const provider = await localAIService.resolveExecutionProvider(
      config.ollamaEndpoint,
      config.ollamaModel,
      config.useOllama
    );

    const steps = await createExecutionPlan(intent, {
      taskId,
      followUp,
      useOllama: provider.mode === 'ollama_local',
      ollamaEndpoint: config.ollamaEndpoint,
      ollamaModel: provider.modelName,
    });

    const assignedAgents = Array.from(
      new Set<AgentRoleId>([
        'security',
        ...steps.map((s) => s.agentRole).filter((r): r is AgentRoleId => Boolean(r)),
      ])
    );

    const initial: AgentTaskState = {
      id: taskId,
      prompt,
      intent,
      assignedAgents,
      status: 'running',
      steps,
      currentStepIndex: 0,
      logs: [
        {
          id: `log-init-${Date.now()}`,
          timestamp: new Date().toISOString(),
          level: 'info',
          message: `Provider active: ${provider.note} · Orchestrated agents: ${assignedAgents.join(', ')}`,
        },
      ],
      generatedFiles: [],
      pendingApproval: null,
      startedAt: new Date().toISOString(),
      elapsedMs: 0,
    };

    this.currentTask = initial;
    callbacks.onTaskChange(initial);
    callbacks.onVoiceUpdate?.(`Starting task: ${intent.summary}.`);

    return this.executeState(
      initial,
      {
        ollamaEndpoint: config.ollamaEndpoint,
        ollamaModel: provider.modelName,
        useOllama: provider.mode === 'ollama_local',
      },
      callbacks
    );
  }

  private async executeState(
    state: AgentTaskState,
    config: { ollamaEndpoint: string; ollamaModel: string; useOllama: boolean },
    callbacks: AgentRunCallbacks
  ): Promise<AgentTaskState> {
    const finalState = await executeTaskPlan(
      state,
      {
        taskId: state.id,
        ollamaEndpoint: config.ollamaEndpoint,
        ollamaModel: config.ollamaModel,
        useOllama: config.useOllama,
        onLegacyDirective: callbacks.onLegacyDirective,
      },
      {
        isPaused: () => this.paused,
        isStopped: () => this.stopped,
        waitForResume: () =>
          new Promise<void>((resolve) => {
            this.resumeResolver = resolve;
          }),
        requestApproval: (step) =>
          new Promise<ApprovalOutcome>((resolve) => {
            this.approvalTargetStep = step;
            this.approvalResolver = resolve;
          }),
        onUpdate: (mutator) => {
          if (!this.currentTask) return;
          this.currentTask = mutator(this.currentTask);
          callbacks.onTaskChange(this.currentTask);
        },
        onPersistSnapshot: (snap) => this.persistSnapshot(snap),
      }
    );

    this.currentTask = finalState;
    if (finalState.status === 'completed') {
      memoryManager.updateFollowUpContext(finalState);
      callbacks.onVoiceUpdate?.(`Task complete. ${finalState.finalSummary || ''}`);
    } else if (finalState.status === 'failed') {
      callbacks.onVoiceUpdate?.(`Task halted. ${finalState.finalSummary || 'Check execution logs.'}`);
    }
    await memoryManager.persistTaskRun(finalState);
    return finalState;
  }

  async retryCurrentTask(): Promise<AgentTaskState | null> {
    if (!this.currentTask || !this.callbacks) return null;
    return this.runPrompt(this.currentTask.prompt, this.lastConfig, this.callbacks);
  }
}

export const agentCore = new AgentCore();
