import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';

import {
  ensureWorkspace,
  resolveSafePath,
  validateSafePublicHttpUrl,
} from '../server/services/WorkspaceService';
import {
  appendAuditLog,
  clearMemoryHistory,
  listAuditLogs,
  listMemoryItems,
  saveMemoryItem,
} from '../server/services/MemoryDB';
import { detectLocalAIProvider } from '../server/services/OllamaService';
import { createDocumentFile, convertTextOrMarkdownToDocument } from '../server/tools/DocumentTool';
import { createSpreadsheetFile } from '../server/tools/SpreadsheetTool';
import { createPresentationFile } from '../server/tools/PresentationTool';
import { buildAutonomousApp } from '../server/tools/AppBuilderTool';
import {
  createWorkspaceFolder,
  deleteWorkspacePath,
  extractZipArchive,
  listWorkspaceFiles,
  organizeWorkspaceFolder,
  writeWorkspaceFile,
} from '../server/tools/FileTool';
import { runAutonomousResearch } from '../server/tools/ResearchTool';
import { closeSharedBrowser, runBrowserAction } from '../server/tools/BrowserTool';
import { runComputerAction } from '../server/tools/ComputerTool';
import { analyzeIntent } from '../src/agent/IntentAnalyzer';
import { createExecutionPlan } from '../src/agent/TaskPlanner';

ensureWorkspace();

test('Security: path traversal and SSRF protection block unsafe inputs', () => {
  assert.throws(() => resolveSafePath('files', '../../etc/passwd'), /Path traversal blocked/);
  assert.throws(() => resolveSafePath('docs', '/etc/shadow'), /Absolute paths are not permitted/);
  assert.throws(() => validateSafePublicHttpUrl('http://127.0.0.1:3000'), /Blocked private, loopback/);
  assert.throws(() => validateSafePublicHttpUrl('http://169.254.169.254/latest/meta-data/'), /Blocked internal\/reserved/);
  assert.throws(() => validateSafePublicHttpUrl('file:///etc/passwd'), /Unsupported URL scheme/);
  const okUrl = validateSafePublicHttpUrl('https://example.com/docs');
  assert.equal(okUrl.hostname, 'example.com');
});

test('SQLite Memory & Audit Log reject secret keys and persist records', () => {
  assert.throws(
    () =>
      saveMemoryItem({
        kind: 'fact',
        title: 'API_KEY storage test',
        content: 'sk-123456',
        tags: ['test'],
      }),
    /Refusing to store potential passwords/
  );

  const saved = saveMemoryItem({
    kind: 'preference',
    title: 'Preferred slide count',
    content: 'Use 12 slides for executive briefings.',
    tags: ['slides'],
  });
  assert.ok(saved?.id);
  const items = listMemoryItems(20);
  assert.ok(items.some((i) => i.id === saved?.id));

  appendAuditLog({
    id: `aud-test-${Date.now()}`,
    taskId: 'test-task',
    toolName: 'file_delete',
    permissionLevel: 4,
    decision: 'user_rejected',
    summary: 'Rejected test deletion',
    timestamp: new Date().toISOString(),
  });
  const logs = listAuditLogs(20);
  assert.ok(logs.some((l) => l.taskId === 'test-task'));
  clearMemoryHistory('memories');
});

test('Local AI Provider Manager probes Ollama gracefully without paid keys', async () => {
  const status = await detectLocalAIProvider('http://127.0.0.1:11434');
  assert.equal(typeof status.ollamaInstalled, 'boolean');
  assert.equal(typeof status.ollamaRunning, 'boolean');
  assert.ok(status.installInstructions.length >= 3);
  assert.ok(status.activeFallback.length > 5);
});

test('IntentAnalyzer & TaskPlanner decompose multi-step & follow-up commands', async () => {
  const ytIntent = analyzeIntent('Open YouTube and search for React tutorials');
  assert.equal(ytIntent.primaryDomain, 'browser');
  const ytPlan = await createExecutionPlan(ytIntent, {
    followUp: null,
    useOllama: false,
    ollamaEndpoint: 'http://127.0.0.1:11434',
    ollamaModel: 'llama3.2',
  });
  assert.equal(ytPlan[0].toolName, 'browser_youtube_search');

  const followUpIntent = analyzeIntent('Make it 15 slides', {
    lastPrompt: 'Create a presentation about space exploration',
    lastDomain: 'presentation',
    lastTopic: 'Space Exploration',
  });
  assert.equal(followUpIntent.primaryDomain, 'presentation');
  assert.equal(followUpIntent.entities.slideCount, 15);
  assert.equal(followUpIntent.entities.isFollowUp, true);
});

test('Acceptance Test 2: Create a professional PDF about artificial intelligence (validates %PDF- & page count)', async () => {
  const res = await createDocumentFile({
    taskId: 'acc-test-2',
    title: 'Artificial Intelligence Technical Report',
    topic: 'Artificial Intelligence',
    format: 'pdf',
    pageCount: 20,
  });
  assert.equal(res.artifact.validated, true);
  assert.ok(res.pageCount >= 20, `Expected >= 20 pages, got ${res.pageCount}`);
  const abs = resolveSafePath('docs', res.artifact.relativePath);
  const buf = fs.readFileSync(abs);
  assert.equal(buf.subarray(0, 5).toString('ascii'), '%PDF-');
  assert.ok(buf.length > 5000);

  // Also test DOCX + MD conversion
  const docxRes = await createDocumentFile({
    taskId: 'acc-test-2b',
    title: 'Senior Engineer Resume',
    topic: 'Resume',
    format: 'docx',
  });
  assert.equal(docxRes.artifact.validated, true);
  const mdFile = writeWorkspaceFile('sample-note.md', '# Sample Note\n\n- Verified local conversion\n', {
    area: 'files',
  });
  const converted = await convertTextOrMarkdownToDocument('acc-test-2c', 'files', mdFile.relativePath, 'pdf');
  assert.equal(converted.artifact.validated, true);
});

test('Acceptance Test 3: Create an Excel spreadsheet with a monthly expense calculator', async () => {
  const res = await createSpreadsheetFile({
    taskId: 'acc-test-3',
    title: 'Monthly Expense Calculator',
    topic: 'Monthly Expense Calculator',
    format: 'xlsx',
  });
  assert.equal(res.artifact.validated, true);
  assert.equal(res.sheetCount, 2);
  const abs = resolveSafePath('docs', res.artifact.relativePath);
  const buf = fs.readFileSync(abs);
  assert.equal(buf[0], 0x50);
  assert.equal(buf[1], 0x4b);

  const csvRes = await createSpreadsheetFile({
    taskId: 'acc-test-3b',
    title: 'Expense Export',
    topic: 'Monthly Expense Calculator',
    format: 'csv',
  });
  assert.equal(csvRes.artifact.validated, true);
});

test('Acceptance Test 4: Build a responsive portfolio website, run isolated tests, launch preview, and package ZIP', async () => {
  const res = await buildAutonomousApp({
    taskId: 'acc-test-4',
    prompt: 'Build a responsive portfolio website and launch its preview',
  });
  assert.equal(res.archetype, 'portfolio');
  assert.equal(res.compilePassed, true, res.testOutput);
  assert.equal(res.runtimeTestPassed, true, res.testOutput);
  assert.equal(res.testsPassed, true, res.testOutput);
  assert.ok(res.previewUrl.startsWith('/sandbox-preview/'));
  assert.ok(res.files.some((f) => f.path === 'index.html'));
  assert.ok(res.files.some((f) => f.path === 'styles.css'));
  assert.ok(res.files.some((f) => f.path === 'src/app.ts' || f.path === 'src/main.tsx' || f.path === 'app.js'));
  const zipAbs = resolveSafePath('docs', res.zipRelativePath);
  assert.ok(fs.existsSync(zipAbs));
  const zip = await JSZip.loadAsync(fs.readFileSync(zipAbs));
  assert.ok(Object.keys(zip.files).some((k) => k.endsWith('index.html')));
});

test('Acceptance Test 6: Create a PowerPoint presentation about space exploration', async () => {
  const res = await createPresentationFile({
    taskId: 'acc-test-6',
    title: 'Space Exploration & Deep Space Horizon',
    topic: 'Space Exploration',
    slideCount: 12,
  });
  assert.equal(res.artifact.validated, true);
  assert.equal(res.slideCount, 12);
  const abs = resolveSafePath('docs', res.artifact.relativePath);
  const buf = fs.readFileSync(abs);
  assert.equal(buf[0], 0x50);
  assert.equal(buf[1], 0x4b);
});

test('Acceptance Test 7: Create a folder, organize project files, and extract ZIP safely', async () => {
  const folder = `acc7-proj-${Date.now()}`;
  createWorkspaceFolder(folder, 'files');
  writeWorkspaceFile(`${folder}/brief.md`, '# Project Brief\nAlpha launch plan\n', { area: 'files' });
  writeWorkspaceFile(`${folder}/budget.csv`, 'Category,Cost\nInfra,200\n', { area: 'files' });
  writeWorkspaceFile(`${folder}/main.ts`, 'export const ready = true;\n', { area: 'files' });

  const org = organizeWorkspaceFolder(folder, 'files');
  assert.equal(org.moved.length, 3);
  const entries = listWorkspaceFiles('files', folder);
  assert.ok(entries.some((e) => e.name === 'documents' && e.type === 'directory'));
  assert.ok(entries.some((e) => e.name === 'spreadsheets' && e.type === 'directory'));
  assert.ok(entries.some((e) => e.name === 'code' && e.type === 'directory'));

  // Test ZIP creation + extraction
  const zip = new JSZip();
  zip.file('inside/hello.txt', 'hello from archive');
  const zipBuf = await zip.generateAsync({ type: 'nodebuffer' });
  const zipAbs = resolveSafePath('files', `${folder}/bundle.zip`);
  fs.writeFileSync(zipAbs, zipBuf);
  const extracted = await extractZipArchive(`${folder}/bundle.zip`, `${folder}/unzipped`, 'files');
  assert.ok(extracted.extractedFiles.some((f) => f.endsWith('hello.txt')));

  deleteWorkspacePath(folder, 'files');
});

test('ComputerTool inspects host environment honestly', async () => {
  const res = await runComputerAction({ action: 'inspect_env' });
  assert.equal(res.ok, true);
  assert.equal(typeof res.environment.hasGuiDisplay, 'boolean');
  assert.ok(res.environment.availableCliTools.node);

  const guiRes = await runComputerAction({ action: 'desktop_gui_action', detail: 'click' });
  if (!res.environment.hasGuiDisplay) {
    assert.equal(guiRes.supportedHere, false);
  }
});

test('Acceptance Test 1 & 5: Playwright Browser & Live Research execute cleanly', async () => {
  try {
    const yt = await runBrowserAction({
      taskId: 'acc-test-1',
      action: 'youtube_search',
      query: 'React tutorials',
    });
    assert.equal(typeof yt.title, 'string');
    if (yt.ok) {
      assert.ok(yt.url.includes('youtube.com'));
      assert.ok(yt.screenshotPath);
      const shotAbs = resolveSafePath('browser', path.normalize(yt.screenshotPath!));
      assert.ok(fs.existsSync(shotAbs));
    }

    const research = await runAutonomousResearch({
      taskId: 'acc-test-5',
      topic: 'five project management tools comparison',
      exportFormat: 'pdf',
      maxSources: 3,
    });
    assert.ok(research.markdownPath.endsWith('.md'));
    assert.ok(research.exportedDocumentUrl);
  } finally {
    await closeSharedBrowser();
  }
});
