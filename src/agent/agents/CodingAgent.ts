import { AnalyzedIntent } from '../../types/agent';
import { AgentPlanDraftStep, SpecializedAgent } from './types';

function detectRequestedStack(prompt: string): 'react-ts' | 'node-express' | 'python' | 'web-ts' {
  const lower = prompt.toLowerCase();
  if (/\b(python|flask|fastapi|unittest)\b/i.test(lower)) return 'python';
  if (/\b(node\.?js|express|backend|rest api|api server)\b/i.test(lower)) return 'node-express';
  if (/\b(react|tsx|typescript)\b/i.test(lower)) return 'react-ts';
  return 'web-ts';
}

export const CodingAgent: SpecializedAgent = {
  role: 'coding',
  displayName: 'Coding & App Agent',
  description: 'Synthesizes multi-file React/TS, Node/Express, Python, or Web applications, compiles, runs functional tests, repairs failures, and packages isolated previews + ZIP.',
  supportedTools: ['app_build'],
  canHandle: (intent: AnalyzedIntent) => intent.primaryDomain === 'app_builder',
  planSteps: (intent: AnalyzedIntent): AgentPlanDraftStep[] => {
    const stack = detectRequestedStack(intent.entities.appPrompt || intent.rawPrompt);
    return [
      {
        title: `Generate, compile, test & sandbox "${stack}" app`,
        toolName: 'app_build',
        agentRole: 'coding',
        stepTimeoutMs: 65_000,
        args: {
          prompt: intent.entities.appPrompt || intent.rawPrompt,
          stack,
        },
      },
    ];
  },
};
