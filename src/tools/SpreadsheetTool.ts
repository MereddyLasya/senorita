import { postToolJson } from '../services/ExecutionService';
import { GeneratedFileItem } from '../types/agent';

export interface SpreadsheetToolResult {
  artifact: Omit<GeneratedFileItem, 'downloadUrl'>;
  downloadUrl: string;
  sheetCount: number;
  rowCount: number;
}

export async function executeSpreadsheetTool(args: {
  taskId: string;
  title: string;
  topic: string;
  format: 'xlsx' | 'csv';
  headers?: string[];
  rows?: Array<Array<string | number>>;
}): Promise<SpreadsheetToolResult> {
  if (!args.title.trim()) {
    throw new Error('Spreadsheet title is required.');
  }
  return postToolJson<SpreadsheetToolResult>('/api/tools/spreadsheet/create', args as unknown as Record<string, unknown>);
}
