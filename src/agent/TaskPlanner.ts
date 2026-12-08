import { authFetch } from '../services/AuthClient';
import { AgentRoleId, AgentStep, AnalyzedIntent } from '../types/agent';
import { delegateIntentToSpecializedAgent, inferAgentRoleForTool } from './agents';
import { FollowUpContext } from './MemoryManager';
import { getToolDefinition, listRegisteredTools } from './ToolRegistry';

function buildStep(
  taskId: string,
  index: number,
  title: string,
  toolName: string,
  args: Record<string, unknown>,
  agentRole?: AgentRoleId,
  stepTimeoutMs = 45_000
): AgentStep {
  const def = getToolDefinition(toolName);
  const stepId = `step-${index + 1}-${Math.random().toString(36).slice(2, 6)}`;
  return {
    id: stepId,
    index,
    title,
    toolName,
    agentRole: agentRole || inferAgentRoleForTool(toolName),
    args,
    permissionLevel: def?.permissionLevel ?? 2,
    permissionReason: def?.permissionReason ?? 'Execute local workflow step',
    idempotencyKey: `${taskId}:${index}:${toolName}`,
    stepTimeoutMs,
    status: 'pending',
    attempts: 0,
    maxAttempts: 2,
  };
}

export async function createExecutionPlan(
  intent: AnalyzedIntent,
  options: {
    taskId?: string;
    followUp: FollowUpContext | null;
    useOllama: boolean;
    ollamaEndpoint: string;
    ollamaModel: string;
  }
): Promise<AgentStep[]> {
  const taskId = options.taskId || `task-${Date.now()}`;

  // Attempt optional local Ollama structured decomposition when general intent & Ollama active
  if (options.useOllama && intent.primaryDomain === 'general') {
    try {
      const toolsDesc = listRegisteredTools()
        .map((t) => `- ${t.name}: ${t.description}`)
        .join('\n');
      const res = await authFetch('/api/agent/plan-with-ollama', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          endpoint: options.ollamaEndpoint,
          model: options.ollamaModel,
          prompt: intent.rawPrompt,
          toolsDesc,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as { raw?: string };
        const jsonMatch = (data.raw || '').match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          const parsed = JSON.parse(jsonMatch[0]) as {
            steps?: Array<{ title: string; toolName: string; args?: Record<string, unknown> }>;
          };
          if (Array.isArray(parsed.steps) && parsed.steps.length > 0) {
            const validSteps = parsed.steps
              .filter((s) => Boolean(getToolDefinition(s.toolName)))
              .map((s, idx) => buildStep(taskId, idx, s.title, s.toolName, s.args || {}));
            if (validSteps.length > 0) return validSteps;
          }
        }
      }
    } catch {
      // Fall through cleanly to specialized agent delegation
    }
  }

  // Delegate planning to specialized agents (Research, Coding, Browser, Document, DataAnalysis, File, Computer)
  const delegated = delegateIntentToSpecializedAgent(intent, {
    followUpLastArtifactArea: options.followUp?.lastArtifactArea,
    followUpLastArtifactPath: options.followUp?.lastArtifactPath,
  });

  if (delegated && delegated.steps.length > 0) {
    return delegated.steps.map((draft, idx) =>
      buildStep(
        taskId,
        idx,
        draft.title,
        draft.toolName,
        draft.args,
        draft.agentRole,
        draft.stepTimeoutMs ?? 45_000
      )
    );
  }

  if (intent.primaryDomain === 'comms') {
    return [
      buildStep(taskId, 0, 'Dispatch communication directive', 'legacy_comms_dispatch', { prompt: intent.rawPrompt }, 'security'),
    ];
  }

  return [
    buildStep(taskId, 0, 'Execute local directive', 'legacy_local_directive', { prompt: intent.rawPrompt }, 'security'),
  ];
}
