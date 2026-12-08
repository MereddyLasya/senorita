import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { AuthUser, verifySessionToken } from '../services/AuthService';

export interface AuthenticatedRequest extends Request {
  authUser?: AuthUser;
  sessionCsrfToken?: string;
  sessionTokenHash?: string;
}

export function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || typeof header !== 'string') return null;
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Authentication required. Please sign in to Senorita.' });
    return;
  }
  const verified = verifySessionToken(token);
  if (!verified) {
    res.status(401).json({ error: 'Invalid or expired session. Please sign in again.' });
    return;
  }
  req.authUser = verified.user;
  req.sessionCsrfToken = verified.csrfToken;
  req.sessionTokenHash = verified.tokenHash;
  next();
}

/**
 * Validates Origin/Referer host matching (when sent by browser) and session-bound CSRF token
 * on authenticated state-changing requests.
 */
export function enforceCsrfAndOrigin(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase())) {
    next();
    return;
  }

  const originHeader = req.headers.origin;
  const hostHeader = (req.headers['x-forwarded-host'] || req.headers.host || '') as string;

  if (typeof originHeader === 'string' && originHeader !== 'null') {
    try {
      const originHost = new URL(originHeader).host.toLowerCase();
      const expectedHost = hostHeader.split(',')[0].trim().toLowerCase();
      if (expectedHost && originHost !== expectedHost) {
        res.status(403).json({ error: 'Cross-origin mutation rejected.' });
        return;
      }
    } catch {
      res.status(403).json({ error: 'Invalid Origin header.' });
      return;
    }
  } else if (originHeader === 'null') {
    // Opaque null origin (e.g. sandboxed generated app iframe) must never mutate Senorita APIs
    res.status(403).json({ error: 'Sandboxed opaque origin cannot call privileged APIs.' });
    return;
  }

  // Verify CSRF header bound to the authenticated session
  if (req.sessionCsrfToken) {
    const providedCsrf = req.headers['x-senorita-csrf'];
    if (typeof providedCsrf !== 'string') {
      res.status(403).json({ error: 'Missing X-Senorita-CSRF header.' });
      return;
    }
    const expectedBuf = Buffer.from(req.sessionCsrfToken, 'utf8');
    const actualBuf = Buffer.from(providedCsrf, 'utf8');
    if (expectedBuf.length !== actualBuf.length || !crypto.timingSafeEqual(expectedBuf, actualBuf)) {
      res.status(403).json({ error: 'Invalid CSRF token.' });
      return;
    }
  }

  next();
}

export function verifySameOriginForPublicAuth(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const originHeader = req.headers.origin;
  const hostHeader = (req.headers['x-forwarded-host'] || req.headers.host || '') as string;
  if (typeof originHeader === 'string') {
    if (originHeader === 'null') {
      res.status(403).json({ error: 'Opaque origin cannot invoke authentication endpoints.' });
      return;
    }
    try {
      const originHost = new URL(originHeader).host.toLowerCase();
      const expectedHost = hostHeader.split(',')[0].trim().toLowerCase();
      if (expectedHost && originHost !== expectedHost) {
        res.status(403).json({ error: 'Cross-origin auth request rejected.' });
        return;
      }
    } catch {
      res.status(403).json({ error: 'Invalid Origin header.' });
      return;
    }
  }
  next();
}

interface RateBucket {
  count: number;
  resetAt: number;
}

export function createRateLimiter(options: { windowMs: number; max: number; keyPrefix: string }) {
  const buckets = new Map<string, RateBucket>();
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    const actor = req.authUser?.id || req.ip || 'anon';
    const key = `${options.keyPrefix}:${actor}`;
    const now = Date.now();
    const current = buckets.get(key);

    if (!current || current.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + options.windowMs });
      next();
      return;
    }

    if (current.count >= options.max) {
      const retrySec = Math.max(1, Math.ceil((current.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retrySec));
      res.status(429).json({
        error: `Rate limit exceeded. Retry in ${retrySec}s.`,
      });
      return;
    }

    current.count += 1;
    next();
  };
}
