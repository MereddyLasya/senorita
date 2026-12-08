import { AnalyzedIntent } from '../../types/agent';
import { AgentPlanDraftStep, SpecializedAgent } from './types';

export const BrowserAgent: SpecializedAgent = {
  role: 'browser',
  displayName: 'Browser Automation Agent',
  description: 'Runs headless Playwright Chromium sessions with SSRF route guards, DOM extraction, and screenshot capture.',
  supportedTools: ['browser_youtube_search', 'browser_navigate', 'browser_search', 'browser_download', 'browser_click', 'browser_fill'],
  canHandle: (intent: AnalyzedIntent) => intent.primaryDomain === 'browser',
  planSteps: (intent: AnalyzedIntent): AgentPlanDraftStep[] => {
    const lower = intent.rawPrompt.toLowerCase();
    if (lower.includes('youtube')) {
      return [
        {
          title: `Open YouTube & search "${intent.entities.query}"`,
          toolName: 'browser_youtube_search',
          agentRole: 'browser',
          stepTimeoutMs: 45_000,
          args: {
            query: intent.entities.query || 'React tutorials',
          },
        },
      ];
    }
    if (intent.entities.url) {
      return [
        {
          title: `Navigate to ${intent.entities.url} & inspect DOM`,
          toolName: 'browser_navigate',
          agentRole: 'browser',
          stepTimeoutMs: 45_000,
          args: {
            url: intent.entities.url,
          },
        },
      ];
    }
    return [
      {
        title: `Search web for "${intent.entities.query}"`,
        toolName: 'browser_search',
        agentRole: 'browser',
        stepTimeoutMs: 45_000,
        args: {
          query: intent.entities.query || intent.rawPrompt,
        },
      },
    ];
  },
};
