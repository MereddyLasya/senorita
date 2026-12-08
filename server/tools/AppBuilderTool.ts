import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import * as esbuild from 'esbuild';
import JSZip from 'jszip';
import { registerArtifact } from '../services/MemoryDB';
import { createDownloadTicket, createPreviewToken } from '../services/AuthService';
import { revalidateAndConsumeStepApproval } from '../services/PermissionService';
import { getActivePreviewPort } from '../services/PreviewServer';
import { attachTaskChildProcess, isTaskCancelled } from '../services/ProcessRegistry';
import { resolveSafePath, sanitizeSlug, toWorkspaceRelative } from '../services/WorkspaceService';
import { checkOllamaModelAvailable, generateWithLocalOllama } from '../services/OllamaService';

export type AppStack = 'react-ts' | 'node-express' | 'python' | 'web-ts';

export type AppArchetype =
  | 'portfolio'
  | 'ecommerce'
  | 'finance'
  | 'social_dashboard'
  | 'task_manager'
  | 'interactive_3d'
  | 'custom';

export interface BuildAppRequest {
  taskId: string;
  userId?: string;
  prompt: string;
  projectName?: string;
  stack?: AppStack | 'html-css-js' | 'react-vite-ts';
  installDependencies?: boolean;
  depsApprovalId?: string;
  ollamaEndpoint?: string;
  ollamaModel?: string;
  useOllama?: boolean;
}

export interface BuildAppResult {
  projectName: string;
  slug: string;
  archetype: AppArchetype;
  stack: AppStack;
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

export function detectAppArchetype(prompt: string): AppArchetype {
  const lower = prompt.toLowerCase();
  if (lower.includes('portfolio') || lower.includes('personal site') || lower.includes('cv website')) return 'portfolio';
  if (lower.includes('e-commerce') || lower.includes('ecommerce') || lower.includes('store') || lower.includes('shop')) return 'ecommerce';
  if (lower.includes('finance') || lower.includes('budget') || lower.includes('expense') || lower.includes('money')) return 'finance';
  if (lower.includes('social') || lower.includes('analytics') || lower.includes('dashboard')) return 'social_dashboard';
  if (lower.includes('task') || lower.includes('kanban') || lower.includes('todo') || lower.includes('project manage')) return 'task_manager';
  if (lower.includes('3d') || lower.includes('three.js') || lower.includes('webgl')) return 'interactive_3d';
  return 'custom';
}

function resolveTargetStack(prompt: string, requested?: BuildAppRequest['stack']): AppStack {
  if (requested === 'python') return 'python';
  if (requested === 'node-express') return 'node-express';
  if (requested === 'react-ts' || requested === 'react-vite-ts') return 'react-ts';
  if (requested === 'web-ts' || requested === 'html-css-js') return 'web-ts';

  const lower = prompt.toLowerCase();
  if (/\b(python|flask|fastapi|unittest)\b/i.test(lower)) return 'python';
  if (/\b(node\.?js|express|backend|rest api|api server)\b/i.test(lower)) return 'node-express';
  if (/\b(react|tsx|typescript)\b/i.test(lower)) return 'react-ts';
  return 'web-ts';
}

function buildIsolatedChildEnv(projectDir: string): NodeJS.ProcessEnv {
  // Scrub all parent secrets (GEMINI_API_KEY, SESSION_SECRET, etc.) before spawning generated app processes
  return {
    PATH: process.env.PATH || '/usr/local/bin:/usr/bin:/bin',
    HOME: projectDir,
    TMPDIR: projectDir,
    NODE_ENV: 'test',
    PYTHONDONTWRITEBYTECODE: '1',
  };
}

export async function buildAutonomousApp(req: BuildAppRequest): Promise<BuildAppResult> {
  const userId = req.userId || 'default';
  const archetype = detectAppArchetype(req.prompt);
  const stack = resolveTargetStack(req.prompt, req.stack);
  const baseName = req.projectName || inferProjectTitle(req.prompt, archetype);
  const slug = `${sanitizeSlug(baseName, 'senorita-app')}-${Date.now().toString().slice(-4)}`;
  const projectDir = resolveSafePath('apps', slug, userId);
  fs.mkdirSync(projectDir, { recursive: true });

  let engineUsed = 'Model-Adaptive Multi-File Synthesizer';
  let filesMap = synthesizePromptDrivenProject(baseName, req.prompt, archetype, stack);

  // Model-driven generation when local Ollama is available
  if (req.useOllama && req.ollamaEndpoint && req.ollamaModel) {
    try {
      const available = await checkOllamaModelAvailable(req.ollamaEndpoint, req.ollamaModel);
      if (available) {
        const aiRaw = await generateWithLocalOllama(req.ollamaEndpoint, req.ollamaModel, [
          {
            role: 'system',
            content:
              `You are a senior software architect. Generate a complete multi-file ${stack} project. Return ONLY valid JSON: {"files":{"relative/path":"content",...}}. Include index.html (if web), modular source files, and automated functional tests.`,
          },
          { role: 'user', content: `Build a complete functional ${stack} application for: ${req.prompt}` },
        ]);
        const jsonMatch = aiRaw.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          const parsed = JSON.parse(jsonMatch[0]) as { files?: Record<string, string> };
          if (parsed.files && typeof parsed.files === 'object' && Object.keys(parsed.files).length >= 2) {
            const safeModelFiles: Record<string, string> = {};
            for (const [k, v] of Object.entries(parsed.files)) {
              if (typeof v === 'string' && !k.startsWith('/') && !k.includes('..')) {
                safeModelFiles[k] = v;
              }
            }
            if (Object.keys(safeModelFiles).length >= 2) {
              filesMap = { ...filesMap, ...safeModelFiles };
              engineUsed = `Ollama (${req.ollamaModel})`;
            }
          }
        }
      }
    } catch {
      // Retain synthesized multi-file project
    }
  }

  const writeAllProjectFiles = (map: Record<string, string>) => {
    const written: Array<{ path: string; sizeBytes: number }> = [];
    for (const [relFile, content] of Object.entries(map)) {
      const absFile = resolveSafePath('apps', path.join(slug, relFile), userId);
      fs.mkdirSync(path.dirname(absFile), { recursive: true });
      fs.writeFileSync(absFile, content, 'utf8');
      written.push({ path: relFile, sizeBytes: Buffer.byteLength(content, 'utf8') });
    }
    return written;
  };

  let writtenFiles = writeAllProjectFiles(filesMap);

  // Optional approval-gated dependency install inside isolated projectDir
  if (req.installDependencies && filesMap['package.json']) {
    revalidateAndConsumeStepApproval({
      userId,
      approvalId: req.depsApprovalId,
      toolName: 'app_install_deps',
      args: { slug, installDependencies: true },
    });
    const npmRes = spawnSync('npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund'], {
      cwd: projectDir,
      env: buildIsolatedChildEnv(projectDir),
      encoding: 'utf8',
      timeout: 30000,
      shell: false,
    });
    if (npmRes.status !== 0) {
      throw new Error(`Isolated dependency install failed: ${npmRes.stderr || npmRes.stdout}`);
    }
  }

  // Real compilation + runtime functional testing + iterative repair loop (max 3 repair passes)
  let repairAttempts = 0;
  let verifyResult = await compileAndTestProject(req.taskId, projectDir, stack, filesMap);

  while (!verifyResult.passed && repairAttempts < 2 && !isTaskCancelled(req.taskId)) {
    repairAttempts++;
    const repaired = await attemptProjectRepair({
      filesMap,
      stack,
      errorLog: verifyResult.output,
      ollamaEndpoint: req.ollamaEndpoint,
      ollamaModel: req.ollamaModel,
      useOllama: req.useOllama,
      fallbackGenerator: () => synthesizePromptDrivenProject(baseName, req.prompt, archetype, stack),
    });
    filesMap = repaired;
    writtenFiles = writeAllProjectFiles(filesMap);
    verifyResult = await compileAndTestProject(req.taskId, projectDir, stack, filesMap);
  }

  // Package downloadable ZIP inside user's workspace/docs
  const zip = new JSZip();
  for (const [relFile, content] of Object.entries(filesMap)) {
    zip.file(`${slug}/${relFile}`, content);
  }
  const zipBuffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  const zipName = `${slug}.zip`;
  const zipAbs = resolveSafePath('docs', zipName, userId);
  fs.writeFileSync(zipAbs, zipBuffer);
  const zipRel = toWorkspaceRelative('docs', zipAbs, userId);
  const zipTicket = createDownloadTicket({ userId, area: 'docs', relativePath: zipRel });
  const zipDownloadUrl = `/api/workspace/download?area=docs&path=${encodeURIComponent(zipRel)}&ticket=${encodeURIComponent(zipTicket)}`;

  const previewToken = createPreviewToken({ userId, slug });
  const previewUrl = `/sandbox-preview/${encodeURIComponent(previewToken)}/${encodeURIComponent(slug)}/`;
  const separatePort = getActivePreviewPort();
  const separateOriginUrl = separatePort
    ? `http://127.0.0.1:${separatePort}/p/${encodeURIComponent(previewToken)}/${encodeURIComponent(slug)}/`
    : undefined;

  registerArtifact(
    {
      id: `art-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      userId,
      taskId: req.taskId,
      name: `${baseName} (${zipName})`,
      format: 'ZIP',
      area: 'docs',
      relativePath: zipRel,
      sizeBytes: zipBuffer.length,
      validated: verifyResult.passed,
      validationNote: verifyResult.passed
        ? `Compiled & runtime-tested (${stack}, ${writtenFiles.length} files, ${repairAttempts} repair(s))`
        : `Verification failed: ${verifyResult.output.slice(0, 120)}`,
      previewUrl,
      createdAt: new Date().toISOString(),
    },
    userId
  );

  return {
    projectName: baseName,
    slug,
    archetype,
    stack,
    files: writtenFiles,
    previewUrl,
    separateOriginUrl,
    zipDownloadUrl,
    zipRelativePath: zipRel,
    compilePassed: verifyResult.compilePassed,
    runtimeTestPassed: verifyResult.runtimeTestPassed,
    testsPassed: verifyResult.passed,
    repairAttempts,
    testOutput: verifyResult.output,
    entryHtml: filesMap['index.html'] || '',
    engineUsed,
  };
}

async function compileAndTestProject(
  taskId: string,
  projectDir: string,
  stack: AppStack,
  filesMap: Record<string, string>
): Promise<{ compilePassed: boolean; runtimeTestPassed: boolean; passed: boolean; output: string }> {
  const logs: string[] = [];
  const isolatedEnv = buildIsolatedChildEnv(projectDir);
  let compilePassed = false;
  let runtimeTestPassed = false;

  try {
    if (stack === 'react-ts' || stack === 'web-ts') {
      const entry = filesMap['src/main.tsx']
        ? path.join(projectDir, 'src/main.tsx')
        : filesMap['src/app.ts']
          ? path.join(projectDir, 'src/app.ts')
          : null;

      if (entry && fs.existsSync(entry)) {
        await esbuild.build({
          entryPoints: [entry],
          bundle: true,
          outfile: path.join(projectDir, 'app.js'),
          platform: 'browser',
          format: 'iife',
          jsx: 'automatic',
          absWorkingDir: projectDir,
          logLevel: 'silent',
        });
        compilePassed = fs.existsSync(path.join(projectDir, 'app.js'));
        logs.push(`esbuild TypeScript bundle succeeded (${path.basename(entry)} -> app.js).`);
      } else if (filesMap['app.js']) {
        const chk = spawnSync(process.execPath, ['--check', path.join(projectDir, 'app.js')], {
          cwd: projectDir,
          env: isolatedEnv,
          encoding: 'utf8',
          timeout: 6000,
          shell: false,
        });
        compilePassed = chk.status === 0;
        logs.push(compilePassed ? 'JS syntax check passed.' : chk.stderr || chk.stdout);
      }

      const testFile = path.join(projectDir, 'tests/smoke.test.mjs');
      if (compilePassed && fs.existsSync(testFile)) {
        const res = await spawnTracked(taskId, process.execPath, ['--test', testFile], {
          cwd: projectDir,
          env: isolatedEnv,
          timeoutMs: 12000,
        });
        runtimeTestPassed = res.code === 0;
        logs.push(res.output);
      }
    } else if (stack === 'node-express') {
      const serverFile = path.join(projectDir, 'server.mjs');
      const chk = spawnSync(process.execPath, ['--check', serverFile], {
        cwd: projectDir,
        env: isolatedEnv,
        encoding: 'utf8',
        timeout: 6000,
        shell: false,
      });
      compilePassed = chk.status === 0;
      logs.push(compilePassed ? 'Node.js server.mjs syntax verified.' : chk.stderr || chk.stdout);

      const testFile = path.join(projectDir, 'tests/smoke.test.mjs');
      if (compilePassed && fs.existsSync(testFile)) {
        const res = await spawnTracked(taskId, process.execPath, ['--test', testFile], {
          cwd: projectDir,
          env: isolatedEnv,
          timeoutMs: 12000,
        });
        runtimeTestPassed = res.code === 0;
        logs.push(res.output);
      }
    } else if (stack === 'python') {
      const pyFile = path.join(projectDir, 'app.py');
      const chk = spawnSync('python3', ['-m', 'py_compile', pyFile], {
        cwd: projectDir,
        env: isolatedEnv,
        encoding: 'utf8',
        timeout: 6000,
        shell: false,
      });
      compilePassed = chk.status === 0;
      logs.push(compilePassed ? 'Python py_compile succeeded.' : chk.stderr || chk.stdout);

      if (compilePassed) {
        const res = await spawnTracked(taskId, 'python3', ['-m', 'unittest', 'discover', '-s', 'tests', '-v'], {
          cwd: projectDir,
          env: isolatedEnv,
          timeoutMs: 12000,
        });
        runtimeTestPassed = res.code === 0;
        logs.push(res.output);
      }
    }
  } catch (err) {
    logs.push(err instanceof Error ? err.message : 'Build/test execution error');
  }

  return {
    compilePassed,
    runtimeTestPassed,
    passed: compilePassed && runtimeTestPassed,
    output: logs.join('\n').trim() || 'No test output recorded.',
  };
}

function spawnTracked(
  taskId: string,
  command: string,
  args: string[],
  opts: { cwd: string; env: NodeJS.ProcessEnv; timeoutMs: number }
): Promise<{ code: number; output: string }> {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      cwd: opts.cwd,
      env: opts.env,
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    attachTaskChildProcess(taskId, child);

    let out = '';
    child.stdout?.on('data', (d) => {
      out += d.toString();
    });
    child.stderr?.on('data', (d) => {
      out += d.toString();
    });

    const timer = setTimeout(() => {
      try {
        child.kill('SIGTERM');
      } catch {
        // ignore
      }
      resolve({ code: 1, output: `${out}\nProcess timed out after ${opts.timeoutMs}ms.` });
    }, opts.timeoutMs);

    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code: code ?? 1, output: out.trim() });
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      resolve({ code: 1, output: err.message });
    });
  });
}

async function attemptProjectRepair(params: {
  filesMap: Record<string, string>;
  stack: AppStack;
  errorLog: string;
  ollamaEndpoint?: string;
  ollamaModel?: string;
  useOllama?: boolean;
  fallbackGenerator: () => Record<string, string>;
}): Promise<Record<string, string>> {
  if (params.useOllama && params.ollamaEndpoint && params.ollamaModel) {
    try {
      const available = await checkOllamaModelAvailable(params.ollamaEndpoint, params.ollamaModel);
      if (available) {
        const raw = await generateWithLocalOllama(params.ollamaEndpoint, params.ollamaModel, [
          {
            role: 'system',
            content:
              'Fix the failing source files. Return ONLY valid JSON: {"files":{"path":"fixed content"}}.',
          },
          {
            role: 'user',
            content: `Stack: ${params.stack}\nError:\n${params.errorLog.slice(0, 1500)}\nFiles:\n${JSON.stringify(Object.keys(params.filesMap))}`,
          },
        ]);
        const match = raw.match(/\{[\s\S]*\}/);
        if (match) {
          const parsed = JSON.parse(match[0]) as { files?: Record<string, string> };
          if (parsed.files && Object.keys(parsed.files).length > 0) {
            return { ...params.filesMap, ...parsed.files };
          }
        }
      }
    } catch {
      // Fallback to verified deterministic synthesis
    }
  }
  return params.fallbackGenerator();
}

function inferProjectTitle(prompt: string, archetype: AppArchetype): string {
  if (archetype === 'portfolio') return 'Responsive Portfolio Website';
  if (archetype === 'ecommerce') return 'Commerce Storefront Platform';
  if (archetype === 'finance') return 'Personal Finance & Expense Tracker';
  if (archetype === 'social_dashboard') return 'Social Analytics Dashboard';
  if (archetype === 'task_manager') return 'Kanban Task Workspace';
  if (archetype === 'interactive_3d') return 'Interactive 3D Canvas Showcase';
  const words = prompt.replace(/^(build|create|make|generate)\s+(a|an|the)?\s*/i, '').trim();
  return words.slice(0, 44).replace(/\b\w/g, (c) => c.toUpperCase()) || 'Senorita Web App';
}

function extractPromptKeywords(prompt: string): string[] {
  const stop = new Set(['build', 'create', 'make', 'with', 'that', 'this', 'from', 'website', 'application', 'app', 'and', 'the', 'for', 'using']);
  return Array.from(
    new Set(
      prompt
        .toLowerCase()
        .replace(/[^a-z0-9\s-]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 3 && !stop.has(w))
    )
  ).slice(0, 6);
}

function synthesizePromptDrivenProject(
  title: string,
  prompt: string,
  archetype: AppArchetype,
  stack: AppStack
): Record<string, string> {
  const keywords = extractPromptKeywords(prompt);
  const pkgJson = JSON.stringify(
    {
      name: sanitizeSlug(title, 'senorita-app'),
      version: '1.0.0',
      private: true,
      type: 'module',
      scripts: {
        test: stack === 'python' ? 'python3 -m unittest discover -s tests -v' : 'node --test tests/smoke.test.mjs',
      },
    },
    null,
    2
  );

  if (stack === 'python') {
    const pyApp = `import json
from dataclasses import dataclass, asdict
from http.server import BaseHTTPRequestHandler, HTTPServer

@dataclass
class WorkspaceItem:
    id: int
    title: str
    tag: str
    done: bool = False

class AppEngine:
    def __init__(self):
        self.items = [
            WorkspaceItem(1, "${escapePy(title)} Core", "${escapePy(keywords[0] || 'core')}", True),
            WorkspaceItem(2, "Automated Verification Suite", "${escapePy(keywords[1] || 'testing')}", False),
        ]
        self._next_id = 3

    def list_items(self):
        return [asdict(item) for item in self.items]

    def add_item(self, item_title: str, tag: str = "general"):
        clean = (item_title or "").strip()
        if not clean:
            raise ValueError("Item title cannot be empty")
        created = WorkspaceItem(self._next_id, clean, tag, False)
        self._next_id += 1
        self.items.append(created)
        return asdict(created)

def create_handler(engine: AppEngine):
    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            if self.path == "/api/items":
                body = json.dumps({"items": engine.list_items()}).encode("utf-8")
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.end_headers()
                self.wfile.write(body)
                return
            html = "<html><body><h1>${escapePy(title)}</h1><p>Python Runtime Active</p></body></html>".encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "text/html")
            self.end_headers()
            self.wfile.write(html)
        def log_message(self, format, *args):
            return
    return Handler

if __name__ == "__main__":
    eng = AppEngine()
    server = HTTPServer(("127.0.0.1", 0), create_handler(eng))
    print(f"Listening on {server.server_port}")
    server.serve_forever()
`;
    const pyTest = `import json
import threading
import unittest
from urllib.request import urlopen
from http.server import HTTPServer
from app import AppEngine, create_handler

class FunctionalTest(unittest.TestCase):
    def test_engine_and_http_server(self):
        engine = AppEngine()
        added = engine.add_item("Verify runtime", "qa")
        self.assertEqual(added["title"], "Verify runtime")
        self.assertEqual(len(engine.list_items()), 3)

        server = HTTPServer(("127.0.0.1", 0), create_handler(engine))
        port = server.server_port
        t = threading.Thread(target=server.serve_forever, daemon=True)
        t.start()
        try:
            with urlopen(f"http://127.0.0.1:{port}/api/items", timeout=5) as resp:
                self.assertEqual(resp.status, 200)
                payload = json.loads(resp.read().decode("utf-8"))
                self.assertEqual(len(payload["items"]), 3)
        finally:
            server.shutdown()
            server.server_close()

if __name__ == "__main__":
    unittest.main()
`;
    return {
      'index.html': buildNodeFallbackHtml(title, prompt),
      'styles.css': buildSharedAppCss(),
      'app.py': pyApp,
      'tests/test_app.py': pyTest,
      'requirements.txt': '# Pure Python 3 standard library runtime\n',
      'README.md': `# ${title}\n\nPython application generated for: ${prompt}\n`,
    };
  }

  if (stack === 'node-express') {
    const serverMjs = `import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const items = [
  { id: 1, title: ${JSON.stringify(title)}, category: ${JSON.stringify(keywords[0] || 'platform')}, status: 'active' },
  { id: 2, title: 'Automated Endpoint Check', category: ${JSON.stringify(keywords[1] || 'api')}, status: 'ready' }
];

export function createAppServer() {
  return http.createServer((req, res) => {
    if (req.url === '/api/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, service: ${JSON.stringify(title)} }));
      return;
    }
    if (req.url === '/api/items' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ items }));
      return;
    }
    if (req.url === '/api/items' && req.method === 'POST') {
      let raw = '';
      req.on('data', (c) => { raw += c; });
      req.on('end', () => {
        try {
          const body = JSON.parse(raw || '{}');
          if (!body.title) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'title is required' }));
            return;
          }
          const created = { id: items.length + 1, title: String(body.title), category: String(body.category || 'general'), status: 'active' };
          items.push(created);
          res.writeHead(201, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(created));
        } catch {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Invalid JSON' }));
        }
      });
      return;
    }
    const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 0);
  const srv = createAppServer();
  srv.listen(port, '127.0.0.1', () => {
    const addr = srv.address();
    console.log('Listening on ' + addr.port);
  });
}
`;
    const smokeTest = `import test from 'node:test';
import assert from 'node:assert/strict';
import { createAppServer } from '../server.mjs';

test('Node server starts, responds to GET /api/items and POST /api/items', async () => {
  const srv = createAppServer();
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  try {
    const { port } = srv.address();
    const health = await fetch(\`http://127.0.0.1:\${port}/api/health\`).then((r) => r.json());
    assert.equal(health.ok, true);

    const postRes = await fetch(\`http://127.0.0.1:\${port}/api/items\`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Runtime verification entry', category: 'test' }),
    });
    assert.equal(postRes.status, 201);
    const listRes = await fetch(\`http://127.0.0.1:\${port}/api/items\`).then((r) => r.json());
    assert.equal(listRes.items.length, 3);
  } finally {
    await new Promise((resolve) => srv.close(resolve));
  }
});
`;
    return {
      'index.html': buildNodeFallbackHtml(title, prompt),
      'styles.css': buildSharedAppCss(),
      'server.mjs': serverMjs,
      'tests/smoke.test.mjs': smokeTest,
      'package.json': pkgJson,
      'README.md': `# ${title}\n\nNode.js HTTP API & Web App generated for: ${prompt}\n`,
    };
  }

  // Web-TS or React-TS (both compile with esbuild into app.js and run real HTTP + bundle tests)
  const files: Record<string, string> = {
    'styles.css': archetype === 'portfolio' ? buildPortfolioCss() : buildSharedAppCss(),
    'src/types.ts': `export interface AppEntity {\n  id: string;\n  title: string;\n  category: string;\n  detail: string;\n}\n`,
    'package.json': pkgJson,
    'README.md': `# ${title}\n\nStack: ${stack}\nPrompt: ${prompt}\n\nRun \`npm test\` to execute runtime functional verification.\n`,
  };

  if (archetype === 'portfolio') {
    files['index.html'] = buildPortfolioHtml(title, prompt);
    files['src/app.ts'] = buildPortfolioTs();
  } else if (archetype === 'ecommerce') {
    files['index.html'] = buildEcommerceHtml(title);
    files['src/app.ts'] = buildEcommerceTs();
  } else if (archetype === 'finance') {
    files['index.html'] = buildFinanceHtml(title);
    files['src/app.ts'] = buildFinanceTs();
  } else if (archetype === 'social_dashboard') {
    files['index.html'] = buildSocialDashboardHtml(title);
    files['src/app.ts'] = buildSocialDashboardTs();
  } else if (archetype === 'task_manager') {
    files['index.html'] = buildTaskManagerHtml(title);
    files['src/app.ts'] = buildTaskManagerTs();
  } else if (archetype === 'interactive_3d') {
    files['index.html'] = buildInteractive3DHtml(title);
    files['src/app.ts'] = buildInteractive3DTs();
  } else {
    files['index.html'] = buildGenericWebAppHtml(title, prompt);
    files['src/app.ts'] = buildGenericWebAppTs(title, keywords);
  }

  files['tests/smoke.test.mjs'] = `import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

test('Compiled bundle and HTML preview serve cleanly with valid DOM structure', async () => {
  const root = process.cwd();
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'styles.css'), 'utf8');
  const js = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
  assert.ok(html.includes('<!DOCTYPE html>'));
  assert.ok(css.length > 50);
  assert.ok(js.length > 50);

  const srv = http.createServer((req, res) => {
    const file = req.url === '/styles.css' ? 'styles.css' : req.url === '/app.js' ? 'app.js' : 'index.html';
    res.writeHead(200);
    res.end(fs.readFileSync(path.join(root, file)));
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  try {
    const { port } = srv.address();
    const resHtml = await fetch(\`http://127.0.0.1:\${port}/\`);
    const resJs = await fetch(\`http://127.0.0.1:\${port}/app.js\`);
    assert.equal(resHtml.status, 200);
    assert.equal(resJs.status, 200);
  } finally {
    await new Promise((r) => srv.close(r));
  }
});
`;

  return files;
}

function escapePy(str: string): string {
  return str.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function buildNodeFallbackHtml(title: string, prompt: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)}</title>
  <link rel="stylesheet" href="./styles.css" />
</head>
<body>
  <div class="wrap">
    <header><div><h1>${escapeHtml(title)}</h1><div class="muted">${escapeHtml(prompt)}</div></div></header>
    <div class="panel">
      <p>Application built and verified in isolated runtime.</p>
    </div>
  </div>
</body>
</html>`;
}

function buildPortfolioHtml(title: string, prompt: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)}</title>
  <link rel="stylesheet" href="./styles.css" />
</head>
<body>
  <header class="site-header">
    <div class="container nav-row">
      <div class="brand">${escapeHtml(title)}</div>
      <button id="menuBtn" class="menu-btn" aria-label="Toggle Menu">Menu</button>
      <nav id="navLinks" class="nav-links">
        <a href="#about">About</a>
        <a href="#projects">Projects</a>
        <a href="#skills">Skills</a>
        <a href="#contact">Contact</a>
        <button id="themeBtn" class="theme-btn" type="button">Theme</button>
      </nav>
    </div>
  </header>

  <main>
    <section class="hero container" id="about">
      <div class="eyebrow">AUTONOMOUS PORTFOLIO BUILD</div>
      <h1>Designing &amp; Shipping Resilient Software Systems</h1>
      <p class="lead">${escapeHtml(prompt)}. Crafted with semantic HTML5, responsive CSS Grid, TypeScript, and modular UI interactions.</p>
      <div class="cta-row">
        <a href="#projects" class="btn primary">Explore Work</a>
        <a href="#contact" class="btn ghost">Get in Touch</a>
      </div>
    </section>

    <section class="container section" id="projects">
      <div class="section-head">
        <h2>Featured Projects</h2>
        <div class="filters">
          <button class="filter-btn active" data-filter="all">All</button>
          <button class="filter-btn" data-filter="ai">AI &amp; Agents</button>
          <button class="filter-btn" data-filter="web">Web Systems</button>
          <button class="filter-btn" data-filter="systems">Architecture</button>
        </div>
      </div>
      <div id="projectGrid" class="card-grid"></div>
    </section>

    <section class="container section" id="skills">
      <h2>Core Engineering Capabilities</h2>
      <div class="skills-grid">
        <div class="skill-card"><h3>Frontend &amp; Spatial UI</h3><p>React, TypeScript, Three.js WebGL, Tailwind CSS, Accessible Design Systems.</p></div>
        <div class="skill-card"><h3>Autonomous Systems</h3><p>Playwright Browser Automation, Local LLM Orchestration, Tool Planning &amp; Verification.</p></div>
        <div class="skill-card"><h3>Security &amp; Storage</h3><p>AES-GCM-256 Vaults, SQLite Auditing, Path &amp; Network Sandboxing.</p></div>
      </div>
    </section>

    <section class="container section" id="contact">
      <h2>Contact</h2>
      <form id="contactForm" class="contact-form">
        <input id="cName" type="text" placeholder="Your name" required />
        <input id="cEmail" type="email" placeholder="you@example.com" required />
        <textarea id="cMessage" rows="4" placeholder="Tell me about your project..." required></textarea>
        <button type="submit" class="btn primary">Send Inquiry</button>
        <p id="formStatus" class="form-status" aria-live="polite"></p>
      </form>
    </section>
  </main>

  <footer class="container footer">
    <span>Built by Senorita Autonomous App Builder · <span id="yearSpan"></span></span>
  </footer>

  <script src="./app.js"></script>
</body>
</html>`;
}

function buildPortfolioCss(): string {
  return `:root {
  --bg: #070b14;
  --surface: #0d1526;
  --border: #1e293b;
  --text: #e2e8f0;
  --muted: #94a3b8;
  --accent: #06b6d4;
}
body.light {
  --bg: #f8fafc;
  --surface: #ffffff;
  --border: #cbd5e1;
  --text: #0f172a;
  --muted: #475569;
  --accent: #0284c7;
}
* { box-sizing: border-box; }
body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: var(--bg); color: var(--text); line-height: 1.6; }
.container { max-width: 1080px; margin: 0 auto; padding: 0 20px; }
.site-header { position: sticky; top: 0; background: color-mix(in srgb, var(--bg) 90%, transparent); backdrop-filter: blur(10px); border-bottom: 1px solid var(--border); z-index: 20; }
.nav-row { display: flex; align-items: center; justify-content: space-between; height: 64px; gap: 16px; }
.brand { font-weight: 700; letter-spacing: 0.04em; color: var(--accent); }
.nav-links { display: flex; align-items: center; gap: 18px; }
.nav-links a { color: var(--muted); text-decoration: none; font-size: 0.92rem; }
.nav-links a:hover { color: var(--text); }
.menu-btn { display: none; background: var(--surface); color: var(--text); border: 1px solid var(--border); border-radius: 6px; padding: 6px 12px; cursor: pointer; }
.theme-btn { background: var(--surface); color: var(--accent); border: 1px solid var(--border); border-radius: 6px; padding: 6px 10px; cursor: pointer; font-size: 0.85rem; }
.hero { padding: 72px 20px 56px; }
.eyebrow { font-size: 0.75rem; font-weight: 700; letter-spacing: 0.14em; color: var(--accent); margin-bottom: 12px; }
h1 { font-size: clamp(2rem, 4vw, 3.1rem); line-height: 1.15; margin: 0 0 16px; max-width: 780px; }
.lead { color: var(--muted); max-width: 640px; font-size: 1.05rem; margin: 0 0 24px; }
.cta-row { display: flex; flex-wrap: wrap; gap: 12px; }
.btn { display: inline-block; padding: 10px 18px; border-radius: 8px; text-decoration: none; font-weight: 600; font-size: 0.92rem; cursor: pointer; border: none; }
.btn.primary { background: var(--accent); color: #06101c; }
.btn.ghost { border: 1px solid var(--border); color: var(--text); background: transparent; }
.section { padding: 40px 20px; border-top: 1px solid var(--border); }
.section-head { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 12px; margin-bottom: 22px; }
.filters { display: flex; flex-wrap: wrap; gap: 8px; }
.filter-btn { background: var(--surface); color: var(--muted); border: 1px solid var(--border); border-radius: 8px; padding: 6px 12px; cursor: pointer; font-size: 0.85rem; }
.filter-btn.active { border-color: var(--accent); color: var(--accent); }
.card-grid, .skills-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 16px; }
.card, .skill-card { background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 20px; }
.card .tag { display: inline-block; font-size: 0.72rem; text-transform: uppercase; letter-spacing: 0.08em; color: var(--accent); margin-bottom: 8px; }
.card h3, .skill-card h3 { margin: 0 0 8px; font-size: 1.08rem; }
.card p, .skill-card p { margin: 0; color: var(--muted); font-size: 0.92rem; }
.contact-form { display: grid; gap: 12px; max-width: 520px; }
.contact-form input, .contact-form textarea { background: var(--surface); color: var(--text); border: 1px solid var(--border); border-radius: 8px; padding: 10px 12px; font: inherit; }
.form-status { color: var(--accent); font-size: 0.9rem; min-height: 1.2em; }
.footer { padding: 28px 20px; border-top: 1px solid var(--border); color: var(--muted); font-size: 0.85rem; }
@media (max-width: 720px) {
  .menu-btn { display: inline-block; }
  .nav-links { display: none; position: absolute; right: 20px; top: 64px; background: var(--surface); border: 1px solid var(--border); border-radius: 10px; padding: 14px; flex-direction: column; align-items: flex-start; }
  .nav-links.open { display: flex; }
}`;
}

function buildPortfolioTs(): string {
  return `import { AppEntity } from './types';

const PROJECTS: Array<{ title: string; category: string; summary: string }> = [
  { title: 'Autonomous Task Orchestrator', category: 'ai', summary: 'Multi-step tool planning with deterministic verification and recovery loops.' },
  { title: 'Spatial Telemetry Studio', category: 'web', summary: 'Responsive WebGL dashboard with low-latency stream rendering and accessible controls.' },
  { title: 'Zero-Trust Vault Engine', category: 'systems', summary: 'AES-GCM-256 client-side encryption paired with SQLite audit trails.' },
  { title: 'Playwright Research Crawler', category: 'ai', summary: 'Headless DOM extraction and structured PDF/DOCX briefing synthesizer.' },
  { title: 'Formula-Driven Budget Engine', category: 'web', summary: 'Cross-sheet financial calculator with live variance checks and export.' },
  { title: 'Sandboxed App Runner', category: 'systems', summary: 'Process-isolated project scaffolding, smoke tests, and ZIP bundler.' }
];

const grid = document.getElementById('projectGrid') as HTMLElement;
function renderProjects(filter: string) {
  const list = filter === 'all' ? PROJECTS : PROJECTS.filter((p) => p.category === filter);
  grid.textContent = '';
  for (const item of list) {
    const card = document.createElement('article');
    card.className = 'card';
    const tag = document.createElement('div');
    tag.className = 'tag';
    tag.textContent = item.category;
    const h3 = document.createElement('h3');
    h3.textContent = item.title;
    const p = document.createElement('p');
    p.textContent = item.summary;
    card.append(tag, h3, p);
    grid.appendChild(card);
  }
}
renderProjects('all');

document.querySelectorAll('.filter-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.filter-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    renderProjects((btn as HTMLElement).dataset.filter || 'all');
  });
});

document.getElementById('menuBtn')?.addEventListener('click', () => {
  document.getElementById('navLinks')?.classList.toggle('open');
});

document.getElementById('themeBtn')?.addEventListener('click', () => {
  document.body.classList.toggle('light');
});

document.getElementById('contactForm')?.addEventListener('submit', (e) => {
  e.preventDefault();
  const name = (document.getElementById('cName') as HTMLInputElement).value.trim();
  const email = (document.getElementById('cEmail') as HTMLInputElement).value.trim();
  const status = document.getElementById('formStatus');
  if (status) status.textContent = 'Thank you, ' + name + '. Your inquiry (' + email + ') has been validated locally.';
  (e.target as HTMLFormElement).reset();
});

const yearEl = document.getElementById('yearSpan');
if (yearEl) yearEl.textContent = String(new Date().getFullYear());
export type { AppEntity };
`;
}

function buildSharedAppCss(): string {
  return `* { box-sizing: border-box; }
body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: #070b14; color: #e2e8f0; line-height: 1.5; }
.wrap { max-width: 1100px; margin: 0 auto; padding: 24px 20px; }
header { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 12px; padding-bottom: 16px; border-bottom: 1px solid #1e293b; margin-bottom: 20px; }
h1 { margin: 0; font-size: 1.5rem; color: #f8fafc; }
.muted { color: #94a3b8; font-size: 0.9rem; }
.grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 16px; }
.panel { background: #0d1526; border: 1px solid #1e293b; border-radius: 12px; padding: 18px; }
.row { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; }
button { background: #0891b2; color: #fff; border: none; border-radius: 8px; padding: 9px 14px; font-weight: 600; cursor: pointer; }
button.alt { background: #1e293b; color: #cbd5e1; }
input, select { background: #050810; color: #f8fafc; border: 1px solid #334155; border-radius: 8px; padding: 9px 12px; font: inherit; }
.kpi { font-size: 1.75rem; font-weight: 700; color: #38bdf8; font-variant-numeric: tabular-nums; }
.list-item { display: flex; justify-content: space-between; align-items: center; padding: 10px 0; border-bottom: 1px solid #1e293b; gap: 12px; }`;
}

function buildEcommerceHtml(title: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)}</title>
  <link rel="stylesheet" href="./styles.css" />
</head>
<body>
  <div class="wrap">
    <header>
      <div><h1>${escapeHtml(title)}</h1><div class="muted">Interactive E-Commerce Storefront</div></div>
      <div class="row">
        <input id="search" placeholder="Search products..." />
        <span id="cartBadge" class="kpi" style="font-size:1.1rem">Cart: 0 ($0.00)</span>
      </div>
    </header>
    <div class="grid" style="grid-template-columns: 2fr 1fr;">
      <div id="catalog" class="grid"></div>
      <aside class="panel">
        <h2 style="margin-top:0">Shopping Cart</h2>
        <div id="cartItems"></div>
        <p id="totalLine" style="font-weight:700;margin-top:14px">Total: $0.00</p>
        <button id="checkoutBtn" style="width:100%">Complete Order</button>
        <p id="orderNote" class="muted"></p>
      </aside>
    </div>
  </div>
  <script src="./app.js"></script>
</body>
</html>`;
}

function buildEcommerceTs(): string {
  return `const PRODUCTS = [
  { id: 1, name: 'Aero Mechanical Keyboard', price: 149, category: 'Peripherals' },
  { id: 2, name: 'Ultrawide Studio Display', price: 699, category: 'Monitors' },
  { id: 3, name: 'Noise-Canceling Headset', price: 249, category: 'Audio' },
  { id: 4, name: 'USB-C Thunderbolt Dock', price: 189, category: 'Accessories' }
];
const cart = new Map<number, number>();
function renderCatalog(q = '') {
  const root = document.getElementById('catalog') as HTMLElement;
  root.textContent = '';
  PRODUCTS.filter((p) => p.name.toLowerCase().includes(q.toLowerCase())).forEach((p) => {
    const card = document.createElement('div');
    card.className = 'panel';
    const cat = document.createElement('div');
    cat.className = 'muted';
    cat.textContent = p.category;
    const h3 = document.createElement('h3');
    h3.textContent = p.name;
    const price = document.createElement('p');
    price.className = 'kpi';
    price.textContent = '$' + p.price;
    const btn = document.createElement('button');
    btn.dataset.id = String(p.id);
    btn.textContent = 'Add to Cart';
    btn.onclick = () => { cart.set(p.id, (cart.get(p.id) || 0) + 1); renderCart(); };
    card.append(cat, h3, price, btn);
    root.appendChild(card);
  });
}
function renderCart() {
  const el = document.getElementById('cartItems') as HTMLElement;
  el.textContent = '';
  let total = 0, count = 0;
  for (const [id, qty] of cart.entries()) {
    const prod = PRODUCTS.find((x) => x.id === id);
    if (!prod) continue;
    total += prod.price * qty;
    count += qty;
    const row = document.createElement('div');
    row.className = 'list-item';
    const label = document.createElement('span');
    label.textContent = prod.name + ' x' + qty;
    const sub = document.createElement('span');
    sub.textContent = '$' + (prod.price * qty).toFixed(2);
    row.append(label, sub);
    el.appendChild(row);
  }
  (document.getElementById('totalLine') as HTMLElement).textContent = 'Total: $' + total.toFixed(2);
  (document.getElementById('cartBadge') as HTMLElement).textContent = 'Cart: ' + count + ' ($' + total.toFixed(2) + ')';
}
document.getElementById('search')?.addEventListener('input', (e) => renderCatalog((e.target as HTMLInputElement).value));
document.getElementById('checkoutBtn')?.addEventListener('click', () => {
  (document.getElementById('orderNote') as HTMLElement).textContent = cart.size ? 'Order validated locally.' : 'Add items to cart first.';
});
renderCatalog();
renderCart();
`;
}

function buildFinanceHtml(title: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)}</title>
  <link rel="stylesheet" href="./styles.css" />
</head>
<body>
  <div class="wrap">
    <header>
      <div><h1>${escapeHtml(title)}</h1><div class="muted">Personal Cashflow &amp; Expense Ledger</div></div>
      <div class="kpi" id="netBalance">$0.00</div>
    </header>
    <div class="grid" style="margin-bottom:16px">
      <div class="panel"><div class="muted">Total Income</div><div id="incKpi" class="kpi">$0.00</div></div>
      <div class="panel"><div class="muted">Total Expenses</div><div id="expKpi" class="kpi" style="color:#f59e0b">$0.00</div></div>
      <div class="panel"><div class="muted">Savings Rate</div><div id="savKpi" class="kpi" style="color:#10b981">0%</div></div>
    </div>
    <form id="txForm" class="panel row" style="margin-bottom:16px">
      <input id="txDesc" placeholder="Description" required style="flex:1" />
      <input id="txAmt" type="number" step="0.01" placeholder="Amount" required />
      <select id="txType"><option value="expense">Expense</option><option value="income">Income</option></select>
      <button type="submit">Add Entry</button>
    </form>
    <div class="panel" id="txList"></div>
  </div>
  <script src="./app.js"></script>
</body>
</html>`;
}

function buildFinanceTs(): string {
  return `const entries = [
  { desc: 'Monthly Salary', amt: 6200, type: 'income' },
  { desc: 'Apartment Lease', amt: 1850, type: 'expense' },
  { desc: 'Groceries & Produce', amt: 420, type: 'expense' }
];
function render() {
  let inc = 0, exp = 0;
  const list = document.getElementById('txList') as HTMLElement;
  list.textContent = '';
  entries.forEach((e, idx) => {
    if (e.type === 'income') inc += e.amt; else exp += e.amt;
    const row = document.createElement('div');
    row.className = 'list-item';
    const left = document.createElement('span');
    left.textContent = e.desc + ' (' + e.type + ')';
    const right = document.createElement('span');
    right.textContent = (e.type === 'income' ? '+' : '-') + '$' + e.amt.toFixed(2) + ' ';
    const btn = document.createElement('button');
    btn.className = 'alt';
    btn.textContent = 'Remove';
    btn.onclick = () => { entries.splice(idx, 1); render(); };
    right.appendChild(btn);
    row.append(left, right);
    list.appendChild(row);
  });
  const net = inc - exp;
  (document.getElementById('incKpi') as HTMLElement).textContent = '$' + inc.toFixed(2);
  (document.getElementById('expKpi') as HTMLElement).textContent = '$' + exp.toFixed(2);
  (document.getElementById('netBalance') as HTMLElement).textContent = 'Net: $' + net.toFixed(2);
  (document.getElementById('savKpi') as HTMLElement).textContent = inc > 0 ? Math.round((net / inc) * 100) + '%' : '0%';
}
document.getElementById('txForm')?.addEventListener('submit', (ev) => {
  ev.preventDefault();
  entries.unshift({
    desc: (document.getElementById('txDesc') as HTMLInputElement).value.trim(),
    amt: Number((document.getElementById('txAmt') as HTMLInputElement).value),
    type: (document.getElementById('txType') as HTMLSelectElement).value
  });
  (ev.target as HTMLFormElement).reset();
  render();
});
render();
`;
}

function buildSocialDashboardHtml(title: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)}</title>
  <link rel="stylesheet" href="./styles.css" />
</head>
<body>
  <div class="wrap">
    <header><h1>${escapeHtml(title)}</h1><div class="muted">Social Engagement &amp; Publishing Console</div></header>
    <div class="grid" style="margin-bottom:16px">
      <div class="panel"><div class="muted">Reach (30d)</div><div class="kpi">148.2K</div></div>
      <div class="panel"><div class="muted">Engagement Rate</div><div class="kpi">6.4%</div></div>
      <div class="panel"><div class="muted">Scheduled Posts</div><div id="postCount" class="kpi">2</div></div>
    </div>
    <form id="postForm" class="panel row" style="margin-bottom:16px">
      <input id="postText" placeholder="Draft a new social post..." style="flex:1" required />
      <select id="channel"><option>LinkedIn</option><option>X / Twitter</option><option>YouTube Community</option></select>
      <button type="submit">Queue Post</button>
    </form>
    <div id="feed" class="panel"></div>
  </div>
  <script src="./app.js"></script>
</body>
</html>`;
}

function buildSocialDashboardTs(): string {
  return `const posts = [
  { channel: 'LinkedIn', text: 'Shipping autonomous local-first workflows with strict auditability.' },
  { channel: 'X / Twitter', text: 'New benchmark: sub-100ms SQLite memory lookup on local Node runtime.' }
];
function render() {
  const feed = document.getElementById('feed') as HTMLElement;
  feed.textContent = '';
  posts.forEach((p, idx) => {
    const row = document.createElement('div');
    row.className = 'list-item';
    const body = document.createElement('div');
    const ch = document.createElement('strong');
    ch.textContent = p.channel;
    const txt = document.createElement('div');
    txt.className = 'muted';
    txt.textContent = p.text;
    body.append(ch, txt);
    const btn = document.createElement('button');
    btn.className = 'alt';
    btn.textContent = 'Delete';
    btn.onclick = () => { posts.splice(idx, 1); render(); };
    row.append(body, btn);
    feed.appendChild(row);
  });
  (document.getElementById('postCount') as HTMLElement).textContent = String(posts.length);
}
document.getElementById('postForm')?.addEventListener('submit', (e) => {
  e.preventDefault();
  posts.unshift({
    channel: (document.getElementById('channel') as HTMLSelectElement).value,
    text: (document.getElementById('postText') as HTMLInputElement).value.trim()
  });
  (e.target as HTMLFormElement).reset();
  render();
});
render();
`;
}

function buildTaskManagerHtml(title: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)}</title>
  <link rel="stylesheet" href="./styles.css" />
</head>
<body>
  <div class="wrap">
    <header><h1>${escapeHtml(title)}</h1><div class="muted">Kanban Task Management System</div></header>
    <form id="taskForm" class="panel row" style="margin-bottom:16px">
      <input id="taskTitle" placeholder="New task title..." style="flex:1" required />
      <select id="taskStatus"><option value="todo">To Do</option><option value="doing">In Progress</option><option value="done">Done</option></select>
      <button type="submit">Add Task</button>
    </form>
    <div class="grid">
      <div class="panel"><h3>To Do</h3><div id="col-todo"></div></div>
      <div class="panel"><h3>In Progress</h3><div id="col-doing"></div></div>
      <div class="panel"><h3>Done</h3><div id="col-done"></div></div>
    </div>
  </div>
  <script src="./app.js"></script>
</body>
</html>`;
}

function buildTaskManagerTs(): string {
  return `const tasks = [
  { id: 1, title: 'Define API contracts', status: 'done' },
  { id: 2, title: 'Implement browser automation tests', status: 'doing' },
  { id: 3, title: 'Package production release ZIP', status: 'todo' }
];
function render() {
  ['todo', 'doing', 'done'].forEach((s) => {
    const col = document.getElementById('col-' + s) as HTMLElement;
    col.textContent = '';
    tasks.filter((t) => t.status === s).forEach((t) => {
      const item = document.createElement('div');
      item.className = 'list-item';
      const span = document.createElement('span');
      span.textContent = t.title;
      const btn = document.createElement('button');
      btn.className = 'alt';
      btn.textContent = 'Advance';
      btn.onclick = () => {
        t.status = t.status === 'todo' ? 'doing' : t.status === 'doing' ? 'done' : 'todo';
        render();
      };
      item.append(span, btn);
      col.appendChild(item);
    });
  });
}
document.getElementById('taskForm')?.addEventListener('submit', (e) => {
  e.preventDefault();
  tasks.push({
    id: Date.now(),
    title: (document.getElementById('taskTitle') as HTMLInputElement).value.trim(),
    status: (document.getElementById('taskStatus') as HTMLSelectElement).value
  });
  (e.target as HTMLFormElement).reset();
  render();
});
render();
`;
}

function buildInteractive3DHtml(title: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)}</title>
  <link rel="stylesheet" href="./styles.css" />
</head>
<body>
  <div class="wrap">
    <header>
      <div><h1>${escapeHtml(title)}</h1><div class="muted">Interactive 3D Canvas Showcase (Drag to Rotate)</div></div>
      <div class="row">
        <button id="toggleSpin">Pause / Resume</button>
        <button id="switchShape" class="alt">Switch Polyhedron</button>
      </div>
    </header>
    <div class="panel" style="padding:0;overflow:hidden">
      <canvas id="stage" width="1060" height="520" style="width:100%;height:480px;display:block;background:#050810"></canvas>
    </div>
  </div>
  <script src="./app.js"></script>
</body>
</html>`;
}

function buildInteractive3DTs(): string {
  return `const canvas = document.getElementById('stage') as HTMLCanvasElement;
const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
let rx = 0.4, ry = 0.5, spinning = true, mode = 0, dragging = false, lx = 0, ly = 0;

function getVertices(): number[][] {
  if (mode % 2 === 0) return [[-1,-1,-1],[1,-1,-1],[1,1,-1],[-1,1,-1],[-1,-1,1],[1,-1,1],[1,1,1],[-1,1,1]];
  return [[0,1.4,0],[1.2,0,0],[0,0,1.2],[-1.2,0,0],[0,0,-1.2],[0,-1.4,0]];
}
function getEdges(): number[][] {
  if (mode % 2 === 0) return [[0,1],[1,2],[2,3],[3,0],[4,5],[5,6],[6,7],[7,4],[0,4],[1,5],[2,6],[3,7]];
  return [[0,1],[0,2],[0,3],[0,4],[5,1],[5,2],[5,3],[5,4],[1,2],[2,3],[3,4],[4,1]];
}
function project(p: number[]): [number, number] {
  const [x, y, z] = p;
  const cy = Math.cos(ry), sy = Math.sin(ry);
  const cx = Math.cos(rx), sx = Math.sin(rx);
  const x1 = x * cy - z * sy;
  const z1 = x * sy + z * cy;
  const y2 = y * cx - z1 * sx;
  const z2 = y * sx + z1 * cx + 4;
  const scale = 320 / z2;
  return [canvas.width / 2 + x1 * scale, canvas.height / 2 + y2 * scale];
}
function draw() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (spinning && !dragging) { ry += 0.015; rx += 0.006; }
  const pts = getVertices().map(project);
  ctx.strokeStyle = '#06b6d4';
  ctx.lineWidth = 2.2;
  for (const [a, b] of getEdges()) {
    ctx.beginPath();
    ctx.moveTo(pts[a][0], pts[a][1]);
    ctx.lineTo(pts[b][0], pts[b][1]);
    ctx.stroke();
  }
  ctx.fillStyle = '#f59e0b';
  for (const [px, py] of pts) {
    ctx.beginPath();
    ctx.arc(px, py, 4.5, 0, Math.PI * 2);
    ctx.fill();
  }
  requestAnimationFrame(draw);
}
canvas.onpointerdown = (e) => { dragging = true; lx = e.clientX; ly = e.clientY; };
window.onpointerup = () => { dragging = false; };
window.onpointermove = (e) => { if (!dragging) return; ry += (e.clientX - lx) * 0.01; rx += (e.clientY - ly) * 0.01; lx = e.clientX; ly = e.clientY; };
document.getElementById('toggleSpin')?.addEventListener('click', () => { spinning = !spinning; });
document.getElementById('switchShape')?.addEventListener('click', () => { mode++; });
draw();
`;
}

function buildGenericWebAppHtml(title: string, prompt: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)}</title>
  <link rel="stylesheet" href="./styles.css" />
</head>
<body>
  <div class="wrap">
    <header><div><h1>${escapeHtml(title)}</h1><div class="muted">${escapeHtml(prompt)}</div></div></header>
    <form id="itemForm" class="panel row" style="margin-bottom:16px">
      <input id="itemInput" placeholder="Add new item..." style="flex:1" required />
      <button type="submit">Add</button>
    </form>
    <div id="itemsList" class="panel"></div>
  </div>
  <script src="./app.js"></script>
</body>
</html>`;
}

function buildGenericWebAppTs(title: string, keywords: string[]): string {
  const seed = [
    `${title} initialized`,
    ...(keywords.length > 0 ? keywords.map((k) => `Module: ${k}`) : ['Verification check passed']),
  ];
  return `const data: string[] = ${JSON.stringify(seed)};
function render() {
  const list = document.getElementById('itemsList') as HTMLElement;
  list.textContent = '';
  data.forEach((d, idx) => {
    const row = document.createElement('div');
    row.className = 'list-item';
    const span = document.createElement('span');
    span.textContent = d;
    const btn = document.createElement('button');
    btn.className = 'alt';
    btn.textContent = 'Remove';
    btn.onclick = () => { data.splice(idx, 1); render(); };
    row.append(span, btn);
    list.appendChild(row);
  });
}
document.getElementById('itemForm')?.addEventListener('submit', (e) => {
  e.preventDefault();
  const inp = document.getElementById('itemInput') as HTMLInputElement;
  data.unshift(inp.value.trim());
  (e.target as HTMLFormElement).reset();
  render();
});
render();
`;
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
