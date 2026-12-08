export type PermissionLevel = 1 | 2 | 3 | 4;

export type AgentRoleId =
  | 'research'
  | 'coding'
  | 'browser'
  | 'document'
  | 'data_analysis'
  | 'file'
  | 'computer'
  | 'security';

export type AgentDomain =
  | 'browser'
  | 'document'
  | 'spreadsheet'
  | 'presentation'
  | 'app_builder'
  | 'research'
  | 'file_management'
  | 'computer'
  | 'smart_home'
  | 'comms'
  | 'calendar'
  | 'general';

export interface AnalyzedIntent {
  rawPrompt: string;
  primaryDomain: AgentDomain;
  secondaryDomains: AgentDomain[];
  summary: string;
  entities: {
    topic?: string;
    url?: string;
    urls?: string[];
    query?: string;
    format?: 'pdf' | 'docx' | 'xlsx' | 'csv' | 'pptx' | 'txt' | 'md';
    pageCount?: number;
    slideCount?: number;
    folderName?: string;
    appPrompt?: string;
    isFollowUp?: boolean;
  };
  dependencies: string[];
  expectedOutput: string;
}

export type StepStatus =
  | 'pending'
  | 'running'
  | 'awaiting_approval'
  | 'completed'
  | 'failed'
  | 'rejected'
  | 'recovered';

export interface AgentStep {
  id: string;
  index: number;
  title: string;
  toolName: string;
  agentRole?: AgentRoleId;
  args: Record<string, unknown>;
  permissionLevel: PermissionLevel;
  permissionReason: string;
  approvalId?: string;
  idempotencyKey?: string;
  stepTimeoutMs?: number;
  securityCheck?: {
    safe: boolean;
    reason: string;
    requiresApproval: boolean;
  };
  status: StepStatus;
  attempts: number;
  maxAttempts: number;
  output?: Record<string, unknown>;
  observationNote?: string;
  error?: string;
  startedAt?: string;
  finishedAt?: string;
}

export type TaskStatus =
  | 'idle'
  | 'planning'
  | 'running'
  | 'paused'
  | 'awaiting_approval'
  | 'completed'
  | 'failed'
  | 'stopped';

export interface AgentExecutionLog {
  id: string;
  timestamp: string;
  level: 'info' | 'warn' | 'error' | 'success';
  message: string;
  stepId?: string;
}

export interface GeneratedFileItem {
  id: string;
  taskId: string;
  name: string;
  format: string;
  area: 'docs' | 'files' | 'apps' | 'browser';
  relativePath: string;
  downloadUrl: string;
  previewUrl?: string;
  separateOriginUrl?: string;
  compilePassed?: boolean;
  runtimeTestPassed?: boolean;
  repairAttempts?: number;
  engineUsed?: string;
  sizeBytes: number;
  validated: boolean;
  validationNote: string;
  createdAt: string;
}

export interface PendingApprovalRequest {
  taskId: string;
  stepId: string;
  toolName: string;
  agentRole?: AgentRoleId;
  permissionLevel: PermissionLevel;
  reason: string;
  argsPreview: string;
}

export interface AgentTaskState {
  id: string;
  prompt: string;
  intent: AnalyzedIntent;
  assignedAgents?: AgentRoleId[];
  status: TaskStatus;
  steps: AgentStep[];
  currentStepIndex: number;
  logs: AgentExecutionLog[];
  generatedFiles: GeneratedFileItem[];
  pendingApproval: PendingApprovalRequest | null;
  startedAt: string;
  finishedAt?: string;
  elapsedMs: number;
  finalSummary?: string;
}

export interface LocalAIProviderState {
  ollamaInstalled: boolean;
  ollamaRunning: boolean;
  endpoint: string;
  models: Array<{
    name: string;
    sizeBytes: number;
    parameterSize?: string;
    quantization?: string;
  }>;
  recommendedModel: string | null;
  hardwareNote: string;
  installInstructions: string[];
  activeFallback: string;
}

export interface MemoryStateSnapshot {
  privacy: {
    memoryConsentEnabled: boolean;
    storeTaskHistory: boolean;
    storeProjectContext: boolean;
  };
  memories: Array<{
    id: string;
    kind: 'preference' | 'project' | 'workflow' | 'fact';
    title: string;
    content: string;
    tags: string[];
    projectPath?: string;
    updatedAt: string;
  }>;
  taskRuns: Array<{
    id: string;
    prompt: string;
    intent: string;
    status: string;
    summary: string;
    durationMs: number;
    createdAt: string;
  }>;
  artifacts: Array<{
    id: string;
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
  }>;
  auditLogs: Array<{
    id: string;
    taskId: string;
    toolName: string;
    permissionLevel: PermissionLevel;
    decision: 'auto_approved' | 'user_approved' | 'user_rejected' | 'blocked';
    summary: string;
    timestamp: string;
  }>;
}
