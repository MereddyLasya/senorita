import { postToolJson } from '../services/ExecutionService';
import { GeneratedFileItem } from '../types/agent';

export interface PresentationToolResult {
  artifact: Omit<GeneratedFileItem, 'downloadUrl'>;
  downloadUrl: string;
  slideCount: number;
}

export async function executePresentationTool(args: {
  taskId: string;
  title: string;
  topic: string;
  slideCount?: number;
  useOllama?: boolean;
  ollamaEndpoint?: string;
  ollamaModel?: string;
}): Promise<PresentationToolResult> {
  if (!args.title.trim()) {
    throw new Error('Presentation title is required.');
  }
  return postToolJson<PresentationToolResult>('/api/tools/presentation/create', args as unknown as Record<string, unknown>);
}
