import { AgentRoleId, AgentStep, AnalyzedIntent } from '../../types/agent';

export interface AgentPlanDraftStep {
  title: string;
  toolName: string;
  args: Record<string, unknown>;
  agentRole: AgentRoleId;
  stepTimeoutMs?: number;
}

export interface SpecializedAgent {
  role: AgentRoleId;
  displayName: string;
  description: string;
  supportedTools: string[];
  canHandle: (intent: AnalyzedIntent) => boolean;
  planSteps: (intent: AnalyzedIntent, context: { followUpLastArtifactArea?: string; followUpLastArtifactPath?: string }) => AgentPlanDraftStep[];
}

export interface SecurityPreFlightVerdict {
  safe: boolean;
  reason: string;
  requiresApproval: boolean;
}

export type SecurityInspector = (step: AgentStep) => SecurityPreFlightVerdict;
