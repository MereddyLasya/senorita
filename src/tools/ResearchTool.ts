import { postToolJson } from '../services/ExecutionService';

export interface ResearchToolSource {
  title: string;
  requestedUrl: string;
  finalUrl: string;
  url: string;
  httpStatus: number | null;
  contentType: string | null;
  status: 'fetched' | 'snippet_only' | 'unavailable';
  reliability: 'high' | 'medium' | 'low' | 'unverified';
  searchSnippet: string;
  retrievedContent: string;
  summary: string;
  keyPoints: string[];
  failureReason?: string;
}

export interface ResearchToolResult {
  topic: string;
  sources: ResearchToolSource[];
  verifiedCount: number;
  snippetOnlyCount: number;
  unavailableCount: number;
  synthesis: string;
  conflictsOrGaps: string[];
  markdownPath: string;
  markdownDownloadUrl: string;
  exportedDocumentUrl?: string;
  exportedFormat?: string;
}

export async function executeResearchTool(args: {
  taskId: string;
  topic: string;
  urls?: string[];
  exportFormat?: 'pdf' | 'docx' | 'md';
  maxSources?: number;
}): Promise<ResearchToolResult> {
  if (!args.topic.trim()) {
    throw new Error('Research topic is required.');
  }
  return postToolJson<ResearchToolResult>('/api/tools/research/run', args as unknown as Record<string, unknown>);
}
