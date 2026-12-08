import { postToolJson } from '../services/ExecutionService';

export interface AppBuilderToolResult {
  projectName: string;
  slug: string;
  archetype: string;
  stack: 'react-ts' | 'node-express' | 'python' | 'web-ts';
  files: Array<{ path: string; sizeBytes: number }>;
  previewUrl: string;
  separateOriginUrl?: string;
  zipDownloadUrl: string;
  zipRelativePath: string;
  compilePassed: boolean;
  runtimeTestPassed: boolean;
  testsPassed: boolean;
  repairAttempts: number;
  testOutput: string;
  entryHtml: string;
  engineUsed: string;
}

export async function executeAppBuilderTool(args: {
  taskId: string;
  prompt: string;
  projectName?: string;
  stack?: 'react-ts' | 'node-express' | 'python' | 'web-ts' | 'html-css-js' | 'react-vite-ts';
  installDependencies?: boolean;
  depsApprovalId?: string;
  useOllama?: boolean;
  ollamaEndpoint?: string;
  ollamaModel?: string;
}): Promise<AppBuilderToolResult> {
  if (!args.prompt.trim()) {
    throw new Error('Application description prompt is required.');
  }
  return postToolJson<AppBuilderToolResult>('/api/tools/app/build', args as unknown as Record<string, unknown>);
}
