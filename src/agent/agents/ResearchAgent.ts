import { AnalyzedIntent } from '../../types/agent';
import { AgentPlanDraftStep, SpecializedAgent } from './types';

export const ResearchAgent: SpecializedAgent = {
  role: 'research',
  displayName: 'Research Agent',
  description: 'Executes multi-source live web retrieval, snippet vs content verification, and cited report synthesis.',
  supportedTools: ['research_run'],
  canHandle: (intent: AnalyzedIntent) => intent.primaryDomain === 'research',
  planSteps: (intent: AnalyzedIntent): AgentPlanDraftStep[] => {
    const lower = intent.rawPrompt.toLowerCase();
    const exportFmt =
      intent.entities.format === 'pdf' || intent.entities.format === 'docx'
        ? intent.entities.format
        : 'pdf';
    return [
      {
        title: `Search & verify live sources for "${intent.entities.topic || intent.rawPrompt}"`,
        toolName: 'research_run',
        agentRole: 'research',
        stepTimeoutMs: 60_000,
        args: {
          topic: intent.entities.topic || intent.rawPrompt,
          urls: intent.entities.urls,
          exportFormat: exportFmt,
          maxSources: lower.includes('five') || lower.includes('5') ? 5 : 5,
        },
      },
    ];
  },
};
