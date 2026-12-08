import { AnalyzedIntent } from '../../types/agent';
import { AgentPlanDraftStep, SpecializedAgent } from './types';

export const ComputerAgent: SpecializedAgent = {
  role: 'computer',
  displayName: 'Computer Automation Agent',
  description: 'Inspects runtime binaries and coordinates explicit-approval Desktop Companion OS interactions (mouse, keyboard, windows, screen capture).',
  supportedTools: [
    'computer_inspect',
    'computer_screenshot',
    'computer_mouse_click',
    'computer_keyboard_type',
    'computer_window_focus',
    'computer_launch_app',
  ],
  canHandle: (intent: AnalyzedIntent) => intent.primaryDomain === 'computer',
  planSteps: (intent: AnalyzedIntent): AgentPlanDraftStep[] => {
    const lower = intent.rawPrompt.toLowerCase();
    if (lower.includes('screenshot') || lower.includes('screen capture')) {
      return [
        {
          title: 'Capture desktop screen observation via Companion',
          toolName: 'computer_screenshot',
          agentRole: 'computer',
          stepTimeoutMs: 25_000,
          args: { action: 'capture_screenshot' },
        },
      ];
    }
    if (lower.includes('list windows') || lower.includes('active windows')) {
      return [
        {
          title: 'Inspect host environment & open desktop windows',
          toolName: 'computer_inspect',
          agentRole: 'computer',
          stepTimeoutMs: 20_000,
          args: { action: 'list_windows' },
        },
      ];
    }
    return [
      {
        title: 'Inspect host runtime, CLI tools & Desktop Companion status',
        toolName: 'computer_inspect',
        agentRole: 'computer',
        stepTimeoutMs: 20_000,
        args: { action: 'inspect_env' },
      },
    ];
  },
};
