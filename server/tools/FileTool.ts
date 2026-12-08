import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import { registerArtifact } from '../services/MemoryDB';
import { resolveSafePath, toWorkspaceRelative, WorkspaceArea } from '../services/WorkspaceService';
import { createDownloadTicket } from '../services/AuthService';

export interface WorkspaceFileEntry {
  name: string;
  relativePath: string;
  type: 'file' | 'directory';
  sizeBytes: number;
  modifiedAt: string;
  downloadUrl?: string;
}

export function listWorkspaceFiles(
  area: WorkspaceArea = 'files',
  subPath = '',
  userId = 'default'
): WorkspaceFileEntry[] {
  const dir = resolveSafePath(area, subPath, userId);
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  return entries
    .map((entry) => {
      const full = path.join(dir, entry.name);
      const stat = fs.statSync(full);
      const rel = toWorkspaceRelative(area, full, userId);
      const isDir = entry.isDirectory();
      const ticket = !isDir ? createDownloadTicket({ userId, area, relativePath: rel }) : undefined;
      return {
        name: entry.name,
        relativePath: rel,
        type: isDir ? ('directory' as const) : ('file' as const),
        sizeBytes: isDir ? 0 : stat.size,
        modifiedAt: stat.mtime.toISOString(),
        downloadUrl: ticket
          ? `/api/workspace/download?area=${encodeURIComponent(area)}&path=${encodeURIComponent(rel)}&ticket=${encodeURIComponent(ticket)}`
          : undefined,
      };
    })
    .sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'directory' ? -1 : 1));
}

export function createWorkspaceFolder(
  relativePath: string,
  area: WorkspaceArea = 'files',
  userId = 'default'
): string {
  const target = resolveSafePath(area, relativePath, userId);
  fs.mkdirSync(target, { recursive: true });
  return toWorkspaceRelative(area, target, userId);
}

export function writeWorkspaceFile(
  relativePath: string,
  content: string,
  opts?: { area?: WorkspaceArea; allowOverwrite?: boolean; taskId?: string; userId?: string }
): { relativePath: string; sizeBytes: number; existed: boolean; downloadUrl?: string } {
  const userId = opts?.userId || 'default';
  const area = opts?.area || 'files';
  const target = resolveSafePath(area, relativePath, userId);
  const existed = fs.existsSync(target);
  if (existed && opts?.allowOverwrite === false) {
    throw new Error(`File "${relativePath}" already exists and overwrite permission was not granted.`);
  }
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content, 'utf8');
  const stat = fs.statSync(target);
  const rel = toWorkspaceRelative(area, target, userId);
  const ticket =
    area !== 'data' ? createDownloadTicket({ userId, area, relativePath: rel }) : undefined;
  const downloadUrl = ticket
    ? `/api/workspace/download?area=${encodeURIComponent(area)}&path=${encodeURIComponent(rel)}&ticket=${encodeURIComponent(ticket)}`
    : undefined;

  if (opts?.taskId && area !== 'data') {
    registerArtifact(
      {
        id: `art-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        userId,
        taskId: opts.taskId,
        name: path.basename(target),
        format: path.extname(target).replace('.', '').toUpperCase() || 'FILE',
        area,
        relativePath: rel,
        sizeBytes: stat.size,
        validated: true,
        validationNote: `Written to workspace/${area}/${rel}`,
        createdAt: new Date().toISOString(),
      },
      userId
    );
  }
  return { relativePath: rel, sizeBytes: stat.size, existed, downloadUrl };
}

export function readWorkspaceFile(
  relativePath: string,
  area: WorkspaceArea = 'files',
  userId = 'default'
): { content: string; sizeBytes: number } {
  const target = resolveSafePath(area, relativePath, userId);
  if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) {
    throw new Error(`File not found: ${relativePath}`);
  }
  const stat = fs.statSync(target);
  if (stat.size > 2 * 1024 * 1024) {
    throw new Error('File exceeds 2 MB inline read limit.');
  }
  return {
    content: fs.readFileSync(target, 'utf8'),
    sizeBytes: stat.size,
  };
}

export function renameOrMoveWorkspacePath(
  sourceRel: string,
  destRel: string,
  area: WorkspaceArea = 'files',
  userId = 'default'
): { from: string; to: string } {
  const src = resolveSafePath(area, sourceRel, userId);
  const dst = resolveSafePath(area, destRel, userId);
  if (!fs.existsSync(src)) {
    throw new Error(`Source not found: ${sourceRel}`);
  }
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.renameSync(src, dst);
  return { from: toWorkspaceRelative(area, src, userId), to: toWorkspaceRelative(area, dst, userId) };
}

export function copyWorkspacePath(
  sourceRel: string,
  destRel: string,
  area: WorkspaceArea = 'files',
  userId = 'default'
): { from: string; to: string } {
  const src = resolveSafePath(area, sourceRel, userId);
  const dst = resolveSafePath(area, destRel, userId);
  if (!fs.existsSync(src)) {
    throw new Error(`Source not found: ${sourceRel}`);
  }
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.cpSync(src, dst, { recursive: true });
  return { from: toWorkspaceRelative(area, src, userId), to: toWorkspaceRelative(area, dst, userId) };
}

export function deleteWorkspacePath(
  relativePath: string,
  area: WorkspaceArea = 'files',
  userId = 'default'
): { deleted: string } {
  const target = resolveSafePath(area, relativePath, userId);
  const root = resolveSafePath(area, '', userId);
  if (target === root) {
    throw new Error('Refusing to delete workspace root directory.');
  }
  if (!fs.existsSync(target)) {
    throw new Error(`Path not found: ${relativePath}`);
  }
  fs.rmSync(target, { recursive: true, force: true });
  return { deleted: relativePath };
}

export function organizeWorkspaceFolder(
  folderRel = '',
  area: WorkspaceArea = 'files',
  userId = 'default'
): {
  moved: Array<{ file: string; destination: string }>;
  categories: Record<string, number>;
} {
  const targetDir = resolveSafePath(area, folderRel, userId);
  if (!fs.existsSync(targetDir)) {
    fs.mkdirSync(targetDir, { recursive: true });
  }

  const categoryMap: Record<string, string> = {
    '.pdf': 'documents',
    '.doc': 'documents',
    '.docx': 'documents',
    '.txt': 'documents',
    '.md': 'documents',
    '.xlsx': 'spreadsheets',
    '.csv': 'spreadsheets',
    '.pptx': 'presentations',
    '.ts': 'code',
    '.tsx': 'code',
    '.js': 'code',
    '.jsx': 'code',
    '.py': 'code',
    '.html': 'code',
    '.css': 'code',
    '.json': 'data',
    '.png': 'images',
    '.jpg': 'images',
    '.jpeg': 'images',
    '.svg': 'images',
    '.zip': 'archives',
  };

  const entries = fs.readdirSync(targetDir, { withFileTypes: true });
  const moved: Array<{ file: string; destination: string }> = [];
  const categories: Record<string, number> = {};

  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const ext = path.extname(entry.name).toLowerCase();
    const bucket = categoryMap[ext] || 'other';
    const destDir = path.join(targetDir, bucket);
    fs.mkdirSync(destDir, { recursive: true });
    const srcFile = path.join(targetDir, entry.name);
    const dstFile = path.join(destDir, entry.name);
    fs.renameSync(srcFile, dstFile);
    moved.push({
      file: entry.name,
      destination: toWorkspaceRelative(area, dstFile, userId),
    });
    categories[bucket] = (categories[bucket] || 0) + 1;
  }

  return { moved, categories };
}

export async function extractZipArchive(
  zipRelativePath: string,
  destFolderRel: string,
  area: WorkspaceArea = 'files',
  userId = 'default'
): Promise<{ extractedFiles: string[] }> {
  const zipAbs = resolveSafePath(area, zipRelativePath, userId);
  if (!fs.existsSync(zipAbs)) {
    throw new Error(`ZIP archive not found: ${zipRelativePath}`);
  }
  const destRoot = resolveSafePath(area, destFolderRel || path.basename(zipAbs, '.zip'), userId);
  fs.mkdirSync(destRoot, { recursive: true });

  const zip = await JSZip.loadAsync(fs.readFileSync(zipAbs));
  const extractedFiles: string[] = [];

  for (const [entryName, zipEntry] of Object.entries(zip.files)) {
    const safeOut = resolveSafePath(
      area,
      path.join(toWorkspaceRelative(area, destRoot, userId), entryName),
      userId
    );
    if (zipEntry.dir) {
      fs.mkdirSync(safeOut, { recursive: true });
    } else {
      fs.mkdirSync(path.dirname(safeOut), { recursive: true });
      const content = await zipEntry.async('nodebuffer');
      fs.writeFileSync(safeOut, content);
      extractedFiles.push(toWorkspaceRelative(area, safeOut, userId));
    }
  }

  return { extractedFiles };
}

export function searchInWorkspaceFiles(
  query: string,
  area: WorkspaceArea = 'files',
  userId = 'default'
): Array<{ relativePath: string; matches: string[] }> {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  const root = resolveSafePath(area, '', userId);
  const results: Array<{ relativePath: string; matches: string[] }> = [];

  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (/\.(txt|md|json|csv|ts|tsx|js|html|css|py|log)$/i.test(entry.name)) {
        const text = fs.readFileSync(full, 'utf8');
        const matchingLines = text
          .split(/\r?\n/)
          .filter((line) => line.toLowerCase().includes(needle))
          .slice(0, 5);
        if (matchingLines.length > 0) {
          results.push({
            relativePath: toWorkspaceRelative(area, full, userId),
            matches: matchingLines.map((l) => l.trim().slice(0, 140)),
          });
        }
      }
    }
  };

  walk(root);
  return results;
}
