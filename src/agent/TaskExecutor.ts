import {
  AgentExecutionLog,
  AgentStep,
  AgentTaskState,
} from '../types/agent';
import { SecurityAgent } from './agents';
import { getToolDefinition, ToolExecutionContext } from './ToolRegistry';
import { recordAuditDecision, requiresUserApproval } from './PermissionManager';
import { observeStepResult } from './ObservationEngine';
import { analyzeAndRecover } from './RecoveryEngine';

export interface ApprovalOutcome {
  approved: boolean;
  approvalId?: string;
}

export interface ExecutorControl {
  isPaused: () => boolean;
  isStopped: () => boolean;
  waitForResume: () => Promise<void>;
  requestApproval: (step: AgentStep) => Promise<ApprovalOutcome>;
  onUpdate: (mutator: (prev: AgentTaskState) => AgentTaskState) => void;
  onPersistSnapshot?: (state: AgentTaskState) => Promise<void> | void;
}

async function runWithTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`Step timeout exceeded (${Math.round(timeoutMs / 1000)}s) while running "${label}".`));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function executeTaskPlan(
  initialTask: AgentTaskState,
  execContext: Omit<ToolExecutionContext, 'approvedByUser' | 'approvalId' | 'idempotencyKey'>,
  control: ExecutorControl
): Promise<AgentTaskState> {
  let state = initialTask;

  const persistSnapshot = () => {
    void Promise.resolve(control.onPersistSnapshot?.(state)).catch(() => {});
  };

  const pushLog = (level: AgentExecutionLog['level'], message: string, stepId?: string) => {
    const entry: AgentExecutionLog = {
      id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      timestamp: new Date().toISOString(),
      level,
      message,
      stepId,
    };
    control.onUpdate((prev) => {
      state = {
        ...prev,
        logs: [...prev.logs, entry],
        elapsedMs: Date.now() - new Date(prev.startedAt).getTime(),
      };
      return state;
    });
  };

  pushLog(
    'info',
    `Plan ready (${initialTask.steps.length} step(s)): ${initialTask.intent.summary}`
  );
  persistSnapshot();

  for (let i = 0; i < state.steps.length; i++) {
    if (control.isStopped()) {
      control.onUpdate((prev) => {
        state = {
          ...prev,
          status: 'stopped',
          finishedAt: new Date().toISOString(),
          elapsedMs: Date.now() - new Date(prev.startedAt).getTime(),
          finalSummary: 'Execution stopped by user.',
        };
        return state;
      });
      pushLog('warn', 'Task execution stopped by user.');
      persistSnapshot();
      return state;
    }

    if (control.isPaused()) {
      control.onUpdate((prev) => {
        state = { ...prev, status: 'paused' };
        return state;
      });
      pushLog('warn', 'Execution paused. Waiting for user to resume...');
      persistSnapshot();
      await control.waitForResume();
      if (control.isStopped()) continue;
      control.onUpdate((prev) => {
        state = { ...prev, status: 'running' };
        return state;
      });
      pushLog('info', 'Execution resumed.');
    }

    let step = state.steps[i];
    if (step.status === 'completed' || step.status === 'recovered') continue;

    const tool = getToolDefinition(step.toolName);
    if (!tool) {
      const msg = `Unknown tool "${step.toolName}"`;
      control.onUpdate((prev) => {
        const steps = prev.steps.map((s, idx) => (idx === i ? { ...s, status: 'failed' as const, error: msg } : s));
        state = { ...prev, steps, status: 'failed' };
        return state;
      });
      pushLog('error', msg, step.id);
      persistSnapshot();
      break;
    }

    // SecurityAgent pre-flight policy validation
    const preFlight = SecurityAgent.inspectStep(step);
    step = { ...step, securityCheck: preFlight };
    if (!preFlight.safe) {
      await recordAuditDecision({
        taskId: state.id,
        toolName: step.toolName,
        permissionLevel: step.permissionLevel,
        decision: 'blocked',
        summary: preFlight.reason,
      });
      control.onUpdate((prev) => {
        const steps = prev.steps.map((s, idx) =>
          idx === i ? { ...step, status: 'failed' as const, error: preFlight.reason } : s
        );
        state = {
          ...prev,
          steps,
          status: 'failed',
          finishedAt: new Date().toISOString(),
          finalSummary: preFlight.reason,
        };
        return state;
      });
      pushLog('error', preFlight.reason, step.id);
      persistSnapshot();
      return state;
    }

    // Immediate Pre-Execution Permission & Server Approval Gate
    let approvedByUser = false;
    let approvalId = step.approvalId;

    if (requiresUserApproval(step.permissionLevel)) {
      control.onUpdate((prev) => {
        const steps = prev.steps.map((s, idx) =>
          idx === i ? { ...step, status: 'awaiting_approval' as const } : s
        );
        state = {
          ...prev,
          status: 'awaiting_approval',
          currentStepIndex: i,
          steps,
          pendingApproval: {
            taskId: prev.id,
            stepId: step.id,
            toolName: step.toolName,
            agentRole: step.agentRole,
            permissionLevel: step.permissionLevel,
            reason: step.permissionReason,
            argsPreview: JSON.stringify(step.args, null, 2),
          },
        };
        return state;
      });
      pushLog('warn', `Waiting for server-verified Level ${step.permissionLevel} approval: ${step.title}`, step.id);
      persistSnapshot();

      const outcome = await control.requestApproval(step);
      approvedByUser = outcome.approved;
      approvalId = outcome.approvalId;

      if (!approvedByUser || !approvalId) {
        control.onUpdate((prev) => {
          const steps = prev.steps.map((s, idx) =>
            idx === i ? { ...step, status: 'rejected' as const, error: 'Rejected by user' } : s
          );
          state = {
            ...prev,
            steps,
            pendingApproval: null,
            status: 'stopped',
            finishedAt: new Date().toISOString(),
            finalSummary: `Step "${step.title}" was rejected by user.`,
          };
          return state;
        });
        pushLog('warn', `Permission denied by user for "${step.title}".`, step.id);
        persistSnapshot();
        return state;
      }

      step = { ...step, approvalId };
      control.onUpdate((prev) => {
        state = { ...prev, pendingApproval: null, status: 'running' };
        return state;
      });
      pushLog('info', `Server approval ${approvalId.slice(0, 12)}… verified for Level ${step.permissionLevel} step.`, step.id);
    } else {
      await recordAuditDecision({
        taskId: state.id,
        toolName: step.toolName,
        permissionLevel: step.permissionLevel,
        decision: 'auto_approved',
        summary: step.title,
      });
    }

    // Re-check stop right before launching step
    if (control.isStopped()) continue;

    // Execute with Bounded Timeout, Idempotency, Observation & Recovery loop
    const stepIdempotencyKey = step.idempotencyKey || `${state.id}:${step.id}:${step.toolName}`;
    const timeoutMs = step.stepTimeoutMs ?? 45_000;

    let stepSucceeded = false;
    while (!stepSucceeded) {
      if (control.isStopped()) {
        control.onUpdate((prev) => {
          state = {
            ...prev,
            status: 'stopped',
            finishedAt: new Date().toISOString(),
            finalSummary: 'Execution stopped by user.',
          };
          return state;
        });
        persistSnapshot();
        return state;
      }

      step = {
        ...step,
        attempts: step.attempts + 1,
        status: 'running',
        idempotencyKey: stepIdempotencyKey,
        startedAt: new Date().toISOString(),
      };
      control.onUpdate((prev) => {
        const steps = prev.steps.map((s, idx) => (idx === i ? step : s));
        state = { ...prev, status: 'running', currentStepIndex: i, steps };
        return state;
      });
      pushLog('info', `Executing [${step.toolName}] (attempt ${step.attempts}/${step.maxAttempts}): ${step.title}`, step.id);

      try {
        const currentTool = getToolDefinition(step.toolName) || tool;
        const output = await runWithTimeout(
          currentTool.execute(step.args, {
            ...execContext,
            approvedByUser,
            approvalId,
            idempotencyKey: stepIdempotencyKey,
          }),
          timeoutMs,
          step.title
        );

        const verdict = observeStepResult(state.id, step, output);
        if (!verdict.verified) {
          throw new Error(verdict.note);
        }

        const finalStep: AgentStep = {
          ...step,
          status: step.attempts > 1 ? 'recovered' : 'completed',
          output,
          observationNote: verdict.note,
          finishedAt: new Date().toISOString(),
        };
        control.onUpdate((prev) => {
          const steps = prev.steps.map((s, idx) => (idx === i ? finalStep : s));
          state = {
            ...prev,
            steps,
            generatedFiles: [...prev.generatedFiles, ...verdict.artifacts],
            elapsedMs: Date.now() - new Date(prev.startedAt).getTime(),
          };
          return state;
        });
        pushLog('success', verdict.note, step.id);
        persistSnapshot();
        stepSucceeded = true;
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : 'Step execution error';
        const recovery = analyzeAndRecover(step, errMsg);
        if (recovery.shouldRetry && recovery.patchedStep) {
          pushLog('warn', `Recovery triggered: ${recovery.reason}`, step.id);
          step = recovery.patchedStep;
        } else {
          const failedStep: AgentStep = {
            ...step,
            status: 'failed',
            error: recovery.reason,
            finishedAt: new Date().toISOString(),
          };
          control.onUpdate((prev) => {
            const steps = prev.steps.map((s, idx) => (idx === i ? failedStep : s));
            state = {
              ...prev,
              steps,
              status: 'failed',
              finishedAt: new Date().toISOString(),
              elapsedMs: Date.now() - new Date(prev.startedAt).getTime(),
              finalSummary: `Blocked at step "${step.title}": ${recovery.reason}`,
            };
            return state;
          });
          pushLog('error', recovery.reason, step.id);
          persistSnapshot();
          return state;
        }
      }
    }
  }

  const completedSteps = state.steps.filter((s) => s.status === 'completed' || s.status === 'recovered').length;
  const summaryParts = state.steps
    .map((s) => s.observationNote)
    .filter(Boolean);

  const finalSummary =
    summaryParts.length > 0
      ? `Completed ${completedSteps}/${state.steps.length} steps. ${summaryParts.join(' ')}`
      : `Completed ${completedSteps}/${state.steps.length} steps.`;

  control.onUpdate((prev) => {
    state = {
      ...prev,
      status: 'completed',
      finishedAt: new Date().toISOString(),
      elapsedMs: Date.now() - new Date(prev.startedAt).getTime(),
      finalSummary,
    };
    return state;
  });
  pushLog('success', finalSummary);
  persistSnapshot();
  return state;
}
