import { authFetch } from './AuthClient';

export type WorkspaceAreaClient = 'files' | 'docs' | 'apps' | 'browser';

export interface WorkspaceEntry {
  name: string;
  relativePath: string;
  type: 'file' | 'directory';
  sizeBytes: number;
  modifiedAt: string;
}

export async function listAreaFiles(
  area: WorkspaceAreaClient = 'files',
  subPath = ''
): Promise<WorkspaceEntry[]> {
  const res = await authFetch(
    `/api/workspace/files?area=${encodeURIComponent(area)}&path=${encodeURIComponent(subPath)}`
  );
  if (!res.ok) {
    throw new Error('Failed to list workspace files.');
  }
  const json = (await res.json()) as { entries: WorkspaceEntry[] };
  return json.entries || [];
}

export function buildDownloadUrl(area: WorkspaceAreaClient, relativePath: string, inline = false): string {
  return `/api/workspace/download?area=${encodeURIComponent(area)}&path=${encodeURIComponent(relativePath)}${inline ? '&inline=1' : ''}`;
}

export async function downloadAuthenticatedUrl(url: string, fallbackName = 'artifact'): Promise<void> {
  const res = await authFetch(url);
  if (!res.ok) {
    throw new Error(`Download failed (${res.status})`);
  }
  const blob = await res.blob();
  const objUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objUrl;
  a.download = fallbackName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(objUrl), 5000);
}
