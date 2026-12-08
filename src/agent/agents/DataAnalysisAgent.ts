import { AnalyzedIntent } from '../../types/agent';
import { AgentPlanDraftStep, SpecializedAgent } from './types';

function formatTitle(raw: string): string {
  const clean = raw.replace(/\s+/g, ' ').trim();
  if (!clean) return 'Monthly Expense Calculator';
  return clean.slice(0, 64).replace(/\b\w/g, (c) => c.toUpperCase());
}

export const DataAnalysisAgent: SpecializedAgent = {
  role: 'data_analysis',
  displayName: 'Data & Spreadsheet Agent',
  description: 'Builds formula-driven Excel XLSX workbooks and structured CSV analytical datasets.',
  supportedTools: ['spreadsheet_create'],
  canHandle: (intent: AnalyzedIntent) => intent.primaryDomain === 'spreadsheet',
  planSteps: (intent: AnalyzedIntent): AgentPlanDraftStep[] => {
    const fmt = intent.entities.format === 'csv' ? 'csv' : 'xlsx';
    return [
      {
        title: `Generate formula-driven ${fmt.toUpperCase()} workbook`,
        toolName: 'spreadsheet_create',
        agentRole: 'data_analysis',
        stepTimeoutMs: 40_000,
        args: {
          title: formatTitle(intent.entities.topic || 'Monthly Expense Calculator'),
          topic: intent.entities.topic || intent.rawPrompt,
          format: fmt,
        },
      },
    ];
  },
};
