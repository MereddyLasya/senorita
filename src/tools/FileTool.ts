import { authFetch } from '../services/AuthClient';
import { postToolJson } from '../services/ExecutionService';
import { listAreaFiles, WorkspaceAreaClient, WorkspaceEntry } from '../services/WorkspaceService';

export interface FileToolResult {
  ok: boolean;
  message: string;
  entries?: WorkspaceEntry[];
  moved?: Array<{ file: string; destination: string }>;
  extractedFiles?: string[];
  matches?: Array<{ relativePath: string; matches: string[] }>;
  content?: string;
}

export async function executeFileTool(args: {
  action:
    | 'list'
    | 'create_folder'
    | 'write_file'
    | 'read_file'
    | 'rename'
    | 'copy'
    | 'delete'
    | 'organize'
    | 'extract_zip'
    | 'search';
  area?: WorkspaceAreaClient;
  path?: string;
  content?: string;
  from?: string;
  to?: string;
  zipPath?: string;
  destFolder?: string;
  query?: string;
  allowOverwrite?: boolean;
  approvalId?: string;
  taskId?: string;
}): Promise<FileToolResult> {
  const area = args.area || 'files';

  if (args.action === 'list') {
    const entries = await listAreaFiles(area, args.path || '');
    return { ok: true, message: `Listed ${entries.length} workspace item(s).`, entries };
  }
  if (args.action === 'create_folder') {
    if (!args.path?.trim()) throw new Error('Folder path is required.');
    const res = await postToolJson<{ ok: boolean; path: string }>('/api/workspace/folder', { path: args.path });
    return { ok: res.ok, message: `Created folder "${res.path}".` };
  }
  if (args.action === 'write_file') {
    if (!args.path?.trim()) throw new Error('File path is required.');
    const res = await postToolJson<{ ok: boolean; relativePath: string; sizeBytes: number }>('/api/workspace/file/write', {
      path: args.path,
      content: args.content ?? '',
      allowOverwrite: Boolean(args.allowOverwrite),
      taskId: args.taskId,
    });
    return { ok: res.ok, message: `Saved "${res.relativePath}" (${res.sizeBytes} bytes).` };
  }
  if (args.action === 'read_file') {
    if (!args.path?.trim()) throw new Error('File path is required.');
    const res = await postToolJson<{ content: string; sizeBytes: number }>('/api/workspace/file/read', {
      area,
      path: args.path,
    });
    return { ok: true, message: `Read "${args.path}" (${res.sizeBytes} bytes).`, content: res.content };
  }
  if (args.action === 'rename') {
    const res = await postToolJson<{ ok: boolean; from: string; to: string }>('/api/workspace/file/rename', {
      from: args.from,
      to: args.to,
    });
    return { ok: res.ok, message: `Moved "${res.from}" to "${res.to}".` };
  }
  if (args.action === 'copy') {
    const res = await postToolJson<{ ok: boolean; from: string; to: string }>('/api/workspace/file/copy', {
      from: args.from,
      to: args.to,
    });
    return { ok: res.ok, message: `Copied "${res.from}" to "${args.to}".` };
  }
  if (args.action === 'delete') {
    const res = await postToolJson<{ ok: boolean; deleted: string }>('/api/workspace/file/delete', {
      path: args.path,
      approvalId: args.approvalId,
    });
    return { ok: res.ok, message: `Deleted "${res.deleted}".` };
  }
  if (args.action === 'organize') {
    const res = await postToolJson<{
      ok: boolean;
      moved: Array<{ file: string; destination: string }>;
      categories: Record<string, number>;
    }>('/api/workspace/organize', { path: args.path || '' });
    return {
      ok: res.ok,
      message: `Organized ${res.moved.length} file(s) into categorized folders.`,
      moved: res.moved,
    };
  }
  if (args.action === 'extract_zip') {
    const res = await postToolJson<{ ok: boolean; extractedFiles: string[] }>('/api/workspace/extract-zip', {
      zipPath: args.zipPath || args.path,
      destFolder: args.destFolder || '',
    });
    return {
      ok: res.ok,
      message: `Extracted ${res.extractedFiles.length} file(s) from archive.`,
      extractedFiles: res.extractedFiles,
    };
  }

  const q = encodeURIComponent(args.query || '');
  const res = await authFetch(`/api/workspace/search?area=${encodeURIComponent(area)}&q=${q}`);
  if (!res.ok) {
    throw new Error(`Workspace search failed (${res.status}).`);
  }
  const data = (await res.json()) as { results: Array<{ relativePath: string; matches: string[] }> };
  return {
    ok: true,
    message: `Found ${data.results?.length || 0} matching document(s).`,
    matches: data.results || [],
  };
}
