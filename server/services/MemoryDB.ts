import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { getAreaRoot } from './WorkspaceService';

export interface MemoryItemRecord {
  id: string;
  userId?: string;
  kind: 'preference' | 'project' | 'workflow' | 'fact';
  title: string;
  content: string;
  tags: string[];
  projectPath?: string;
  updatedAt: string;
}

export interface TaskRunRecord {
  id: string;
  userId?: string;
  prompt: string;
  intent: string;
  status: 'completed' | 'failed' | 'stopped' | 'paused' | 'running';
  stepsJson: string;
  summary: string;
  durationMs: number;
  createdAt: string;
}

export interface AuditLogRecord {
  id: string;
  userId?: string;
  taskId: string;
  toolName: string;
  permissionLevel: 1 | 2 | 3 | 4;
  decision: 'auto_approved' | 'user_approved' | 'user_rejected' | 'blocked';
  summary: string;
  timestamp: string;
}

export interface GeneratedArtifactRecord {
  id: string;
  userId?: string;
  taskId: string;
  name: string;
  format: string;
  area: 'docs' | 'files' | 'apps' | 'browser';
  relativePath: string;
  sizeBytes: number;
  validated: boolean;
  validationNote: string;
  previewUrl?: string;
  createdAt: string;
}

export interface TaskExecutionSnapshot {
  taskId: string;
  userId: string;
  prompt: string;
  stateJson: string;
  status: string;
  currentStepIndex: number;
  updatedAt: string;
}

export interface MemoryPrivacySettings {
  memoryConsentEnabled: boolean;
  storeTaskHistory: boolean;
  storeProjectContext: boolean;
}

const SECRET_KEY_PATTERN = /(password|passwd|api_?key|secret|token|bearer|private_?key|credential)/i;

let dbInstance: DatabaseSync | null = null;

function ensureColumn(db: DatabaseSync, table: string, col: string, ddl: string): void {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === col)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${ddl}`);
  }
}

export function getMemoryDb(): DatabaseSync {
  if (dbInstance) return dbInstance;
  const dataRoot = getAreaRoot('data');
  const dbPath = path.join(dataRoot, 'senorita_memory.db');
  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'operator',
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      csrf_token TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS step_approvals (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      task_id TEXT NOT NULL,
      step_id TEXT NOT NULL,
      tool_name TEXT NOT NULL,
      permission_level INTEGER NOT NULL,
      args_hash TEXT NOT NULL,
      decision TEXT NOT NULL,
      used INTEGER NOT NULL DEFAULT 0,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS idempotency_records (
      idem_key TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      tool_name TEXT NOT NULL,
      result_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS task_executions (
      task_id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      prompt TEXT NOT NULL,
      state_json TEXT NOT NULL,
      status TEXT NOT NULL,
      current_step_index INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_settings (
      user_id TEXT NOT NULL,
      key TEXT NOT NULL,
      value TEXT NOT NULL,
      PRIMARY KEY (user_id, key)
    );

    CREATE TABLE IF NOT EXISTS memories (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL DEFAULT 'default',
      kind TEXT NOT NULL,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      tags_json TEXT NOT NULL DEFAULT '[]',
      project_path TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS task_runs (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL DEFAULT 'default',
      prompt TEXT NOT NULL,
      intent TEXT NOT NULL,
      status TEXT NOT NULL,
      steps_json TEXT NOT NULL,
      summary TEXT NOT NULL,
      duration_ms INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL DEFAULT 'default',
      task_id TEXT NOT NULL,
      tool_name TEXT NOT NULL,
      permission_level INTEGER NOT NULL,
      decision TEXT NOT NULL,
      summary TEXT NOT NULL,
      timestamp TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS artifacts (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL DEFAULT 'default',
      task_id TEXT NOT NULL,
      name TEXT NOT NULL,
      format TEXT NOT NULL,
      area TEXT NOT NULL,
      relative_path TEXT NOT NULL,
      size_bytes INTEGER NOT NULL DEFAULT 0,
      validated INTEGER NOT NULL DEFAULT 0,
      validation_note TEXT NOT NULL DEFAULT '',
      preview_url TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);

  // Safe migration for pre-existing databases
  ensureColumn(db, 'memories', 'user_id', "TEXT NOT NULL DEFAULT 'default'");
  ensureColumn(db, 'task_runs', 'user_id', "TEXT NOT NULL DEFAULT 'default'");
  ensureColumn(db, 'audit_logs', 'user_id', "TEXT NOT NULL DEFAULT 'default'");
  ensureColumn(db, 'artifacts', 'user_id', "TEXT NOT NULL DEFAULT 'default'");

  dbInstance = db;
  return db;
}

export function getMemoryPrivacySettings(userId = 'default'): MemoryPrivacySettings {
  const db = getMemoryDb();
  const row = db
    .prepare('SELECT value FROM user_settings WHERE user_id = ? AND key = ?')
    .get(userId, 'privacy') as { value: string } | undefined;
  if (!row) {
    return {
      memoryConsentEnabled: true,
      storeTaskHistory: true,
      storeProjectContext: true,
    };
  }
  try {
    return JSON.parse(row.value) as MemoryPrivacySettings;
  } catch {
    return {
      memoryConsentEnabled: true,
      storeTaskHistory: true,
      storeProjectContext: true,
    };
  }
}

export function setMemoryPrivacySettings(
  next: MemoryPrivacySettings,
  userId = 'default'
): MemoryPrivacySettings {
  const db = getMemoryDb();
  db.prepare(
    `INSERT INTO user_settings (user_id, key, value) VALUES (?, ?, ?)
     ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value`
  ).run(userId, 'privacy', JSON.stringify(next));
  return next;
}

export function saveMemoryItem(
  item: Omit<MemoryItemRecord, 'id' | 'updatedAt'> & { id?: string },
  userId = 'default'
): MemoryItemRecord | null {
  const privacy = getMemoryPrivacySettings(userId);
  if (!privacy.memoryConsentEnabled) return null;
  if (SECRET_KEY_PATTERN.test(item.title) || SECRET_KEY_PATTERN.test(item.content)) {
    throw new Error('Refusing to store potential passwords, API secrets, or credentials in memory.');
  }

  const db = getMemoryDb();
  const record: MemoryItemRecord = {
    id: item.id || `mem-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    userId,
    kind: item.kind,
    title: item.title.slice(0, 160),
    content: item.content.slice(0, 4000),
    tags: Array.isArray(item.tags) ? item.tags.slice(0, 12) : [],
    projectPath: item.projectPath,
    updatedAt: new Date().toISOString(),
  };

  db.prepare(
    `INSERT INTO memories (id, user_id, kind, title, content, tags_json, project_path, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       kind = excluded.kind,
       title = excluded.title,
       content = excluded.content,
       tags_json = excluded.tags_json,
       project_path = excluded.project_path,
       updated_at = excluded.updated_at
     WHERE memories.user_id = excluded.user_id`
  ).run(
    record.id,
    userId,
    record.kind,
    record.title,
    record.content,
    JSON.stringify(record.tags),
    record.projectPath ?? null,
    record.updatedAt
  );

  return record;
}

export function listMemoryItems(limit = 50, userId = 'default'): MemoryItemRecord[] {
  const db = getMemoryDb();
  const rows = db
    .prepare(
      'SELECT id, user_id AS userId, kind, title, content, tags_json, project_path, updated_at FROM memories WHERE user_id = ? ORDER BY updated_at DESC LIMIT ?'
    )
    .all(userId, limit) as Array<{
      id: string;
      userId: string;
      kind: MemoryItemRecord['kind'];
      title: string;
      content: string;
      tags_json: string;
      project_path: string | null;
      updated_at: string;
    }>;

  return rows.map((r) => ({
    id: r.id,
    userId: r.userId,
    kind: r.kind,
    title: r.title,
    content: r.content,
    tags: JSON.parse(r.tags_json || '[]') as string[],
    projectPath: r.project_path ?? undefined,
    updatedAt: r.updated_at,
  }));
}

export function deleteMemoryItem(id: string, userId = 'default'): boolean {
  const db = getMemoryDb();
  const info = db.prepare('DELETE FROM memories WHERE id = ? AND user_id = ?').run(id, userId);
  return info.changes > 0;
}

export function saveTaskRun(run: TaskRunRecord, userId = 'default'): void {
  const privacy = getMemoryPrivacySettings(userId);
  if (!privacy.memoryConsentEnabled || !privacy.storeTaskHistory) return;
  const db = getMemoryDb();
  db.prepare(
    `INSERT INTO task_runs (id, user_id, prompt, intent, status, steps_json, summary, duration_ms, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       status = excluded.status,
       steps_json = excluded.steps_json,
       summary = excluded.summary,
       duration_ms = excluded.duration_ms
     WHERE task_runs.user_id = excluded.user_id`
  ).run(
    run.id,
    userId,
    run.prompt.slice(0, 2000),
    run.intent,
    run.status,
    run.stepsJson,
    run.summary.slice(0, 4000),
    run.durationMs,
    run.createdAt
  );
}

export function listTaskRuns(limit = 30, userId = 'default'): TaskRunRecord[] {
  const db = getMemoryDb();
  const rows = db
    .prepare(
      'SELECT id, user_id AS userId, prompt, intent, status, steps_json, summary, duration_ms, created_at FROM task_runs WHERE user_id = ? ORDER BY created_at DESC LIMIT ?'
    )
    .all(userId, limit) as Array<{
      id: string;
      userId: string;
      prompt: string;
      intent: string;
      status: TaskRunRecord['status'];
      steps_json: string;
      summary: string;
      duration_ms: number;
      created_at: string;
    }>;

  return rows.map((r) => ({
    id: r.id,
    userId: r.userId,
    prompt: r.prompt,
    intent: r.intent,
    status: r.status,
    stepsJson: r.steps_json,
    summary: r.summary,
    durationMs: r.duration_ms,
    createdAt: r.created_at,
  }));
}

export function appendAuditLog(entry: AuditLogRecord, userId = 'default'): void {
  const db = getMemoryDb();
  db.prepare(
    `INSERT INTO audit_logs (id, user_id, task_id, tool_name, permission_level, decision, summary, timestamp)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    entry.id,
    userId,
    entry.taskId,
    entry.toolName,
    entry.permissionLevel,
    entry.decision,
    entry.summary.slice(0, 1000),
    entry.timestamp
  );
}

export function listAuditLogs(limit = 100, userId = 'default'): AuditLogRecord[] {
  const db = getMemoryDb();
  return db
    .prepare(
      'SELECT id, user_id AS userId, task_id AS taskId, tool_name AS toolName, permission_level AS permissionLevel, decision, summary, timestamp FROM audit_logs WHERE user_id = ? ORDER BY timestamp DESC LIMIT ?'
    )
    .all(userId, limit) as unknown as AuditLogRecord[];
}

export function registerArtifact(artifact: GeneratedArtifactRecord, userId = 'default'): void {
  const db = getMemoryDb();
  db.prepare(
    `INSERT INTO artifacts (id, user_id, task_id, name, format, area, relative_path, size_bytes, validated, validation_note, preview_url, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       size_bytes = excluded.size_bytes,
       validated = excluded.validated,
       validation_note = excluded.validation_note,
       preview_url = excluded.preview_url
     WHERE artifacts.user_id = excluded.user_id`
  ).run(
    artifact.id,
    userId,
    artifact.taskId,
    artifact.name,
    artifact.format,
    artifact.area,
    artifact.relativePath,
    artifact.sizeBytes,
    artifact.validated ? 1 : 0,
    artifact.validationNote,
    artifact.previewUrl ?? null,
    artifact.createdAt
  );
}

export function listArtifacts(limit = 60, userId = 'default'): GeneratedArtifactRecord[] {
  const db = getMemoryDb();
  const rows = db
    .prepare(
      'SELECT id, user_id AS userId, task_id AS taskId, name, format, area, relative_path AS relativePath, size_bytes AS sizeBytes, validated, validation_note AS validationNote, preview_url AS previewUrl, created_at AS createdAt FROM artifacts WHERE user_id = ? ORDER BY created_at DESC LIMIT ?'
    )
    .all(userId, limit) as Array<{
      id: string;
      userId: string;
      taskId: string;
      name: string;
      format: string;
      area: GeneratedArtifactRecord['area'];
      relativePath: string;
      sizeBytes: number;
      validated: number;
      validationNote: string;
      previewUrl: string | null;
      createdAt: string;
    }>;

  return rows.map((r) => ({
    ...r,
    validated: Boolean(r.validated),
    previewUrl: r.previewUrl ?? undefined,
  }));
}

export function deleteArtifactRecord(id: string, userId = 'default'): void {
  const db = getMemoryDb();
  db.prepare('DELETE FROM artifacts WHERE id = ? AND user_id = ?').run(id, userId);
}

export function clearMemoryHistory(scope: 'tasks' | 'memories' | 'all', userId = 'default'): void {
  const db = getMemoryDb();
  if (scope === 'tasks' || scope === 'all') {
    db.prepare('DELETE FROM task_runs WHERE user_id = ?').run(userId);
    db.prepare('DELETE FROM task_executions WHERE user_id = ?').run(userId);
  }
  if (scope === 'memories' || scope === 'all') {
    db.prepare('DELETE FROM memories WHERE user_id = ?').run(userId);
  }
}

export function exportAllMemoryData(userId = 'default') {
  return {
    exportedAt: new Date().toISOString(),
    userId,
    privacy: getMemoryPrivacySettings(userId),
    memories: listMemoryItems(500, userId),
    taskRuns: listTaskRuns(200, userId),
    artifacts: listArtifacts(200, userId),
    auditLogs: listAuditLogs(500, userId),
  };
}

// =========================================================================
// PERSISTENT RESUMABLE EXECUTION STATE & IDEMPOTENCY
// =========================================================================
export function saveTaskExecutionSnapshot(snap: TaskExecutionSnapshot): void {
  const db = getMemoryDb();
  db.prepare(
    `INSERT INTO task_executions (task_id, user_id, prompt, state_json, status, current_step_index, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(task_id) DO UPDATE SET
       state_json = excluded.state_json,
       status = excluded.status,
       current_step_index = excluded.current_step_index,
       updated_at = excluded.updated_at
     WHERE task_executions.user_id = excluded.user_id`
  ).run(
    snap.taskId,
    snap.userId,
    snap.prompt.slice(0, 2000),
    snap.stateJson,
    snap.status,
    snap.currentStepIndex,
    snap.updatedAt
  );
}

export function getTaskExecutionSnapshot(taskId: string, userId: string): TaskExecutionSnapshot | null {
  const db = getMemoryDb();
  const row = db
    .prepare(
      'SELECT task_id AS taskId, user_id AS userId, prompt, state_json AS stateJson, status, current_step_index AS currentStepIndex, updated_at AS updatedAt FROM task_executions WHERE task_id = ? AND user_id = ?'
    )
    .get(taskId, userId) as TaskExecutionSnapshot | undefined;
  return row ?? null;
}

export function listResumableTasks(userId: string): TaskExecutionSnapshot[] {
  const db = getMemoryDb();
  return db
    .prepare(
      `SELECT task_id AS taskId, user_id AS userId, prompt, state_json AS stateJson, status, current_step_index AS currentStepIndex, updated_at AS updatedAt
       FROM task_executions
       WHERE user_id = ? AND status IN ('running', 'paused', 'awaiting_approval', 'stopped', 'failed')
       ORDER BY updated_at DESC LIMIT 15`
    )
    .all(userId) as unknown as TaskExecutionSnapshot[];
}

export function getIdempotencyResult(idemKey: string, userId: string): unknown | null {
  const db = getMemoryDb();
  const row = db
    .prepare('SELECT result_json FROM idempotency_records WHERE idem_key = ? AND user_id = ?')
    .get(idemKey, userId) as { result_json: string } | undefined;
  if (!row) return null;
  try {
    return JSON.parse(row.result_json);
  } catch {
    return null;
  }
}

export function saveIdempotencyResult(
  idemKey: string,
  userId: string,
  toolName: string,
  result: unknown
): void {
  const db = getMemoryDb();
  db.prepare(
    `INSERT INTO idempotency_records (idem_key, user_id, tool_name, result_json, created_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(idem_key) DO NOTHING`
  ).run(idemKey, userId, toolName, JSON.stringify(result), new Date().toISOString());
}
