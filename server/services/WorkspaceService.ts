import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  safeFetch,
  validateSafePublicUrlAsync,
  validateSafeUrlSyntaxSync,
} from './NetworkSecurity';

export type WorkspaceArea = 'files' | 'docs' | 'apps' | 'browser' | 'data';

const isTestProcess =
  process.argv.some((arg) => arg === '--test' || arg.endsWith('.test.ts')) ||
  process.execArgv.some((arg) => arg === '--test');

export const WORKSPACE_ROOT = process.env.SENORITA_WORKSPACE_DIR
  ? path.resolve(process.env.SENORITA_WORKSPACE_DIR)
  : isTestProcess
    ? path.join(os.tmpdir(), `senorita-test-ws-${process.pid}`)
    : path.resolve(process.cwd(), 'workspace');

const AREA_DIRS: Record<WorkspaceArea, string> = {
  files: path.join(WORKSPACE_ROOT, 'files'),
  docs: path.join(WORKSPACE_ROOT, 'docs'),
  apps: path.join(WORKSPACE_ROOT, 'apps'),
  browser: path.join(WORKSPACE_ROOT, 'browser'),
  data: path.join(WORKSPACE_ROOT, 'data'),
};

export function sanitizeUserId(userId?: string): string {
  if (!userId || userId === 'default') return 'default';
  const cleaned = userId.replace(/[^a-zA-Z0-9_-]/g, '');
  if (!cleaned) throw new Error('Invalid user workspace identifier.');
  return cleaned.slice(0, 64);
}

export function ensureWorkspace(userId?: string): void {
  fs.mkdirSync(WORKSPACE_ROOT, { recursive: true });
  fs.mkdirSync(AREA_DIRS.data, { recursive: true });

  const safeUser = sanitizeUserId(userId);
  if (safeUser === 'default') {
    for (const dir of Object.values(AREA_DIRS)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.mkdirSync(path.join(AREA_DIRS.browser, 'profile'), { recursive: true });
    fs.mkdirSync(path.join(AREA_DIRS.browser, 'screenshots'), { recursive: true });
    fs.mkdirSync(path.join(AREA_DIRS.browser, 'downloads'), { recursive: true });
    return;
  }

  const userRoot = path.join(WORKSPACE_ROOT, 'users', safeUser);
  for (const area of ['files', 'docs', 'apps', 'browser'] as const) {
    fs.mkdirSync(path.join(userRoot, area), { recursive: true });
  }
  fs.mkdirSync(path.join(userRoot, 'browser', 'profile'), { recursive: true });
  fs.mkdirSync(path.join(userRoot, 'browser', 'screenshots'), { recursive: true });
  fs.mkdirSync(path.join(userRoot, 'browser', 'downloads'), { recursive: true });
}

export function getAreaRoot(area: WorkspaceArea, userId?: string): string {
  ensureWorkspace(userId);
  if (area === 'data') {
    return AREA_DIRS.data;
  }
  const safeUser = sanitizeUserId(userId);
  if (safeUser === 'default') {
    return AREA_DIRS[area];
  }
  return path.join(WORKSPACE_ROOT, 'users', safeUser, area);
}

/**
 * Resolves a user/agent-supplied relative path strictly within the requested user's workspace area.
 * Blocks path traversal ("../"), null bytes, and symlink escapes outside the area boundary.
 */
export function resolveSafePath(area: WorkspaceArea, relativePath: string, userId?: string): string {
  const baseDir = getAreaRoot(area, userId);
  const cleaned = (relativePath || '').replace(/\0/g, '').trim();
  if (!cleaned || cleaned === '.') {
    return baseDir;
  }
  if (path.isAbsolute(cleaned)) {
    throw new Error(`Absolute paths are not permitted outside workspace/${area}.`);
  }

  const resolved = path.resolve(baseDir, cleaned);
  if (resolved !== baseDir && !resolved.startsWith(baseDir + path.sep)) {
    throw new Error(`Path traversal blocked: "${relativePath}" escapes workspace/${area}.`);
  }

  // If the target or its parent already exists, verify realpath confinement against symlinks
  const checkTarget = fs.existsSync(resolved) ? resolved : path.dirname(resolved);
  if (fs.existsSync(checkTarget)) {
    const realBase = fs.realpathSync(baseDir);
    const realCheck = fs.realpathSync(checkTarget);
    if (realCheck !== realBase && !realCheck.startsWith(realBase + path.sep)) {
      throw new Error(`Symlink escape blocked for "${relativePath}".`);
    }
  }

  return resolved;
}

export function toWorkspaceRelative(area: WorkspaceArea, absolutePath: string, userId?: string): string {
  const baseDir = getAreaRoot(area, userId);
  return path.relative(baseDir, absolutePath).split(path.sep).join('/');
}

export function sanitizeSlug(input: string, fallback = 'item'): string {
  const slug = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return slug || fallback;
}

export function validateSafePublicHttpUrl(rawUrl: string): URL {
  return validateSafeUrlSyntaxSync(rawUrl);
}

export { safeFetch, validateSafePublicUrlAsync };
