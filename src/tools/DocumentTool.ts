import { postToolJson } from '../services/ExecutionService';
import { GeneratedFileItem } from '../types/agent';

export interface DocumentToolResult {
  artifact: Omit<GeneratedFileItem, 'downloadUrl'>;
  downloadUrl: string;
  pageCount: number;
  sectionCount: number;
}

export async function executeDocumentTool(args: {
  taskId: string;
  title: string;
  topic: string;
  format: 'pdf' | 'docx' | 'txt' | 'md';
  pageCount?: number;
  author?: string;
  useOllama?: boolean;
  ollamaEndpoint?: string;
  ollamaModel?: string;
}): Promise<DocumentToolResult> {
  if (!args.title.trim()) {
    throw new Error('Document title is required.');
  }
  return postToolJson<DocumentToolResult>('/api/tools/document/create', args as unknown as Record<string, unknown>);
}

export async function convertWorkspaceDocument(args: {
  taskId: string;
  sourceArea: 'files' | 'docs';
  sourcePath: string;
  targetFormat: 'pdf' | 'docx';
}): Promise<DocumentToolResult> {
  return postToolJson<DocumentToolResult>('/api/tools/document/convert', args as unknown as Record<string, unknown>);
}
