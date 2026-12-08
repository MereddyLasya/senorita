import crypto from 'node:crypto';
import { getMemoryDb } from './MemoryDB';

export interface AuthUser {
  id: string;
  email: string;
  displayName: string;
  role: 'admin' | 'operator';
  createdAt: string;
}

export interface AuthSessionResult {
  user: AuthUser;
  token: string;
  csrfToken: string;
  expiresAt: string;
}

let fallbackSigningSecret: Buffer | null = null;

function getSigningSecret(): Buffer {
  const envSecret = process.env.SESSION_SECRET;
  if (envSecret && envSecret.length >= 16) {
    return crypto.createHash('sha256').update(envSecret).digest();
  }
  if (!fallbackSigningSecret) {
    fallbackSigningSecret = crypto.randomBytes(32);
  }
  return fallbackSigningSecret;
}

function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function hashPassword(password: string): string {
  if (password.length < 8) {
    throw new Error('Password must be at least 8 characters.');
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function getAuthBootstrapStatus(): { initialized: boolean; userCount: number } {
  const db = getMemoryDb();
  const row = db.prepare('SELECT COUNT(*) AS cnt FROM users').get() as { cnt: number };
  const userCount = Number(row?.cnt || 0);
  return {
    initialized: userCount > 0,
    userCount,
  };
}

function normalizeEmail(email: string): string {
  const clean = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean) || clean.length > 160) {
    throw new Error('Valid email address is required.');
  }
  return clean;
}

function createSessionForUser(user: AuthUser): AuthSessionResult {
  const db = getMemoryDb();
  const token = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashToken(token);
  const csrfToken = crypto.randomBytes(24).toString('base64url');
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();

  db.prepare(
    `INSERT INTO sessions (token_hash, user_id, csrf_token, expires_at, created_at)
     VALUES (?, ?, ?, ?, ?)`
  ).run(tokenHash, user.id, csrfToken, expiresAt, now.toISOString());

  return { user, token, csrfToken, expiresAt };
}

export function setupInitialAdmin(params: {
  email: string;
  displayName?: string;
  password: string;
}): AuthSessionResult {
  const db = getMemoryDb();
  const countRow = db.prepare('SELECT COUNT(*) AS cnt FROM users').get() as { cnt: number };
  if (Number(countRow?.cnt || 0) > 0) {
    const err = new Error('Initial admin has already been claimed. Please sign in.');
    (err as Error & { statusCode?: number }).statusCode = 409;
    throw err;
  }

  const email = normalizeEmail(params.email);
  const displayName = (params.displayName || email.split('@')[0] || 'Admin').trim().slice(0, 64);
  const passwordHash = hashPassword(params.password);
  const user: AuthUser = {
    id: `usr-${crypto.randomBytes(8).toString('hex')}`,
    email,
    displayName,
    role: 'admin',
    createdAt: new Date().toISOString(),
  };

  db.prepare(
    `INSERT INTO users (id, email, display_name, role, password_hash, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(user.id, user.email, user.displayName, user.role, passwordHash, user.createdAt);

  return createSessionForUser(user);
}

export function registerOperatorUser(params: {
  email: string;
  displayName?: string;
  password: string;
}): AuthSessionResult {
  const db = getMemoryDb();
  const countRow = db.prepare('SELECT COUNT(*) AS cnt FROM users').get() as { cnt: number };
  if (Number(countRow?.cnt || 0) === 0) {
    // First account must use setupInitialAdmin
    return setupInitialAdmin(params);
  }

  const email = normalizeEmail(params.email);
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email) as { id: string } | undefined;
  if (existing) {
    const err = new Error('An account with this email already exists.');
    (err as Error & { statusCode?: number }).statusCode = 409;
    throw err;
  }

  const displayName = (params.displayName || email.split('@')[0] || 'Operator').trim().slice(0, 64);
  const passwordHash = hashPassword(params.password);
  const user: AuthUser = {
    id: `usr-${crypto.randomBytes(8).toString('hex')}`,
    email,
    displayName,
    // Always least-privilege role on self-registration
    role: 'operator',
    createdAt: new Date().toISOString(),
  };

  db.prepare(
    `INSERT INTO users (id, email, display_name, role, password_hash, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(user.id, user.email, user.displayName, user.role, passwordHash, user.createdAt);

  return createSessionForUser(user);
}

export function loginWithPassword(emailRaw: string, password: string): AuthSessionResult {
  const db = getMemoryDb();
  const email = normalizeEmail(emailRaw);
  const row = db
    .prepare(
      'SELECT id, email, display_name AS displayName, role, password_hash AS passwordHash, created_at AS createdAt FROM users WHERE email = ?'
    )
    .get(email) as
    | (AuthUser & { passwordHash: string })
    | undefined;

  if (!row || !verifyPassword(password, row.passwordHash)) {
    const err = new Error('Invalid email or password.');
    (err as Error & { statusCode?: number }).statusCode = 401;
    throw err;
  }

  return createSessionForUser({
    id: row.id,
    email: row.email,
    displayName: row.displayName,
    role: row.role,
    createdAt: row.createdAt,
  });
}

export function verifySessionToken(
  rawToken: string
): { user: AuthUser; csrfToken: string; tokenHash: string } | null {
  if (!rawToken || rawToken.length < 16) return null;
  const db = getMemoryDb();
  const tokenHash = hashToken(rawToken);
  const row = db
    .prepare(
      `SELECT s.csrf_token AS csrfToken, s.expires_at AS expiresAt,
              u.id, u.email, u.display_name AS displayName, u.role, u.created_at AS createdAt
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`
    )
    .get(tokenHash) as
    | (AuthUser & { csrfToken: string; expiresAt: string })
    | undefined;

  if (!row) return null;
  if (new Date(row.expiresAt).getTime() <= Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    return null;
  }

  return {
    user: {
      id: row.id,
      email: row.email,
      displayName: row.displayName,
      role: row.role,
      createdAt: row.createdAt,
    },
    csrfToken: row.csrfToken,
    tokenHash,
  };
}

export function revokeSessionToken(rawToken: string): void {
  if (!rawToken) return;
  const db = getMemoryDb();
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(rawToken));
}

// =========================================================================
// SIGNED PER-USER DOWNLOAD & PREVIEW CAPABILITY TICKETS
// =========================================================================
function signPayload(payloadObj: Record<string, unknown>): string {
  const payloadB64 = Buffer.from(JSON.stringify(payloadObj), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getSigningSecret()).update(payloadB64).digest('base64url');
  return `${payloadB64}.${sig}`;
}

function verifySignedPayload<T>(token: string): T | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return null;
  const expectedSig = crypto.createHmac('sha256', getSigningSecret()).update(payloadB64).digest();
  let actualSig: Buffer;
  try {
    actualSig = Buffer.from(sigB64, 'base64url');
  } catch {
    return null;
  }
  if (actualSig.length !== expectedSig.length || !crypto.timingSafeEqual(actualSig, expectedSig)) {
    return null;
  }
  try {
    return JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as T;
  } catch {
    return null;
  }
}

export function createDownloadTicket(params: {
  userId: string;
  area: string;
  relativePath: string;
  ttlMs?: number;
}): string {
  return signPayload({
    u: params.userId,
    a: params.area,
    p: params.relativePath,
    exp: Date.now() + (params.ttlMs ?? 2 * 60 * 60 * 1000),
  });
}

export function verifyDownloadTicket(
  ticket: string,
  area: string,
  relativePath: string
): { valid: boolean; userId?: string } {
  const data = verifySignedPayload<{ u?: string; a?: string; p?: string; exp?: number }>(ticket);
  if (!data || !data.u || !data.exp || data.exp <= Date.now()) {
    return { valid: false };
  }
  if (data.a !== area || data.p !== relativePath) {
    return { valid: false };
  }
  return { valid: true, userId: data.u };
}

export function createPreviewToken(params: { userId: string; slug: string; ttlMs?: number }): string {
  return signPayload({
    kind: 'preview',
    u: params.userId,
    s: params.slug,
    exp: Date.now() + (params.ttlMs ?? 12 * 60 * 60 * 1000),
  });
}

export function verifyPreviewToken(token: string, slug: string): { valid: boolean; userId?: string } {
  const data = verifySignedPayload<{ kind?: string; u?: string; s?: string; exp?: number }>(token);
  if (!data || data.kind !== 'preview' || !data.u || !data.exp || data.exp <= Date.now()) {
    return { valid: false };
  }
  if (data.s !== slug) {
    return { valid: false };
  }
  return { valid: true, userId: data.u };
}
