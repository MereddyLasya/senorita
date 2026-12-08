import { AgentStep } from '../types/agent';

export interface RecoveryPlan {
  shouldRetry: boolean;
  reason: string;
  patchedStep?: AgentStep;
}

export function analyzeAndRecover(step: AgentStep, errorMessage: string): RecoveryPlan {
  if (step.attempts >= step.maxAttempts) {
    return {
      shouldRetry: false,
      reason: `Max retry limit (${step.maxAttempts}) reached for "${step.title}": ${errorMessage}`,
    };
  }

  // Never retry CAPTCHA, login walls, cancellation, approval gates, or SSRF/security blocks
  if (/captcha|authentication|sign-in|blocked|traversal|not permitted|level [34] approval|approval|securityagent|cancelled|canceled|403|401|csrf/i.test(errorMessage)) {
    return {
      shouldRetry: false,
      reason: `Halted by security/access boundary: ${errorMessage}`,
    };
  }

  // Browser YouTube/navigation timeout -> fallback to web search query
  if (step.toolName === 'browser_navigate' && /timeout|err_name|failed/i.test(errorMessage)) {
    const url = String(step.args.url || '');
    return {
      shouldRetry: true,
      reason: `Direct navigation failed (${errorMessage}); retrying via web search lookup.`,
      patchedStep: {
        ...step,
        toolName: 'browser_search',
        args: { query: url.replace(/^https?:\/\//, '') },
      },
    };
  }

  // Transient error -> retry same step once
  if (/timeout|network|503|econnreset|temporarily/i.test(errorMessage)) {
    return {
      shouldRetry: true,
      reason: `Transient error detected (${errorMessage}); retrying step cleanly.`,
      patchedStep: { ...step },
    };
  }

  return {
    shouldRetry: false,
    reason: errorMessage,
  };
}
