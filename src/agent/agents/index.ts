import { AgentRoleId, AnalyzedIntent } from '../../types/agent';
import { AgentPlanDraftStep, SpecializedAgent } from './types';
import { ResearchAgent } from './ResearchAgent';
import { CodingAgent } from './CodingAgent';
import { BrowserAgent } from './BrowserAgent';
import { DocumentAgent } from './DocumentAgent';
import { DataAnalysisAgent } from './DataAnalysisAgent';
import { FileAgent } from './FileAgent';
import { ComputerAgent } from './ComputerAgent';
import { SecurityAgent } from './SecurityAgent';

export const SPECIALIZED_AGENTS: SpecializedAgent[] = [
  ResearchAgent,
  CodingAgent,
  BrowserAgent,
  DocumentAgent,
  DataAnalysisAgent,
  FileAgent,
  ComputerAgent,
];

export {
  ResearchAgent,
  CodingAgent,
  BrowserAgent,
  DocumentAgent,
  DataAnalysisAgent,
  FileAgent,
  ComputerAgent,
  SecurityAgent,
};

export const AGENT_ROLE_LABELS: Record<AgentRoleId, string> = {
  research: 'Research Agent',
  coding: 'Coding Agent',
  browser: 'Browser Agent',
  document: 'Document Agent',
  data_analysis: 'Data Analysis Agent',
  file: 'File Management Agent',
  computer: 'Computer Automation Agent',
  security: 'Security Agent',
};

export function inferAgentRoleForTool(toolName: string): AgentRoleId {
  if (toolName.startsWith('research_')) return 'research';
  if (toolName.startsWith('app_')) return 'coding';
  if (toolName.startsWith('browser_')) return 'browser';
  if (toolName.startsWith('document_') || toolName.startsWith('presentation_')) return 'document';
  if (toolName.startsWith('spreadsheet_')) return 'data_analysis';
  if (toolName.startsWith('file_')) return 'file';
  if (toolName.startsWith('computer_')) return 'computer';
  return 'security';
}

export function delegateIntentToSpecializedAgent(
  intent: AnalyzedIntent,
  context: { followUpLastArtifactArea?: string; followUpLastArtifactPath?: string }
): { agent: SpecializedAgent; steps: AgentPlanDraftStep[] } | null {
  const matched = SPECIALIZED_AGENTS.find((a) => a.canHandle(intent));
  if (!matched) return null;
  return {
    agent: matched,
    steps: matched.planSteps(intent, context),
  };
}
