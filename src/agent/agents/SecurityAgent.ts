import { AgentStep } from '../../types/agent';
import { SecurityPreFlightVerdict } from './types';

function isUnsafeTargetUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return `Disallowed URL protocol "${parsed.protocol}" (only HTTP/HTTPS allowed).`;
    }
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (
      host === 'localhost' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      /^127\./.test(host) ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return `Blocked internal/private/metadata host "${host}".`;
    }
    return null;
  } catch {
    return 'Malformed target URL.';
  }
}

export const SecurityAgent = {
  role: 'security' as const,
  displayName: 'Security Governance Agent',
  description: 'Performs pre-flight URL, path-traversal, and permission-level verification before step execution.',
  inspectStep(step: AgentStep): SecurityPreFlightVerdict {
    const urlCandidates: string[] = [];
    if (typeof step.args.url === 'string' && step.args.url.trim()) {
      urlCandidates.push(step.args.url.trim());
    }
    if (Array.isArray(step.args.urls)) {
      for (const u of step.args.urls) {
        if (typeof u === 'string' && u.trim()) urlCandidates.push(u.trim());
      }
    }

    for (const candidate of urlCandidates) {
      const urlErr = isUnsafeTargetUrl(candidate);
      if (urlErr) {
        return {
          safe: false,
          reason: `SecurityAgent blocked step "${step.title}": ${urlErr}`,
          requiresApproval: true,
        };
      }
    }

    const pathFields = ['path', 'from', 'to', 'sourcePath', 'zipPath', 'destFolder'];
    for (const field of pathFields) {
      const val = step.args[field];
      if (typeof val === 'string' && val.trim()) {
        if (val.includes('..') || val.startsWith('/') || /^[A-Za-z]:\\/.test(val)) {
          return {
            safe: false,
            reason: `SecurityAgent blocked path outside isolated user workspace: "${val}"`,
            requiresApproval: true,
          };
        }
      }
    }

    return {
      safe: true,
      reason:
        step.permissionLevel >= 3
          ? `Level ${step.permissionLevel} gated action requires explicit server-verified user approval.`
          : `Level ${step.permissionLevel} step cleared pre-flight workspace & network policy checks.`,
      requiresApproval: step.permissionLevel >= 3,
    };
  },
};
