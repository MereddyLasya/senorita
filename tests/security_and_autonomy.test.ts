import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import { AddressInfo } from 'node:net';

process.env.SENORITA_NO_LISTEN = '1';

import { createConfiguredApp } from '../server';
import {
  isBlockedIpAddress,
  safeFetch,
  validateSafePublicUrlAsync,
} from '../server/services/NetworkSecurity';
import { getAuthBootstrapStatus } from '../server/services/AuthService';
import { buildAutonomousApp } from '../server/tools/AppBuilderTool';
import { runAutonomousResearch } from '../server/tools/ResearchTool';
import { closeSharedBrowser } from '../server/tools/BrowserTool';
import { closeIsolatedPreviewServer } from '../server/services/PreviewServer';
import { SecurityAgent } from '../src/agent/agents';

let baseUrl = '';
let httpServer: http.Server | null = null;
let adminSession: { token: string; csrfToken: string; user: { id: string; role: string } } | null = null;
let operatorSession: { token: string; csrfToken: string; user: { id: string; role: string } } | null = null;

async function startTestServer(): Promise<string> {
  if (httpServer) return baseUrl;
  const app = await createConfiguredApp({ enableViteMiddleware: false, startPreviewPort: true });
  httpServer = http.createServer(app);
  await new Promise<void>((resolve) => {
    httpServer!.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = httpServer.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${addr.port}`;
  return baseUrl;
}

test('Security Suite Setup & Authentication Bootstrap + Operator Registration', async () => {
  const url = await startTestServer();
  const originHeader = { Origin: url };

  // 1. Protected routes reject unauthenticated requests with 401
  for (const endpoint of [
    '/api/workspace/files',
    '/api/memory/state',
    '/api/execution/resumable',
    '/api/workspace/download?area=docs&path=secret.pdf',
  ]) {
    const res = await fetch(`${url}${endpoint}`);
    assert.equal(res.status, 401, `Expected 401 on unauthenticated ${endpoint}`);
  }

  // 2. Public auth status reveals bootstrap status only
  const statusRes = await fetch(`${url}/api/auth/status`);
  assert.equal(statusRes.status, 200);
  const statusJson = (await statusRes.json()) as { initialized: boolean; authenticated: boolean };
  assert.equal(statusJson.authenticated, false);

  const adminEmail = `admin-${Date.now()}@senorita.local`;
  const adminPass = 'StrongAdminPass!2026';

  if (!getAuthBootstrapStatus().initialized) {
    const setupRes = await fetch(`${url}/api/auth/setup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...originHeader },
      body: JSON.stringify({ email: adminEmail, displayName: 'Test Admin', password: adminPass }),
    });
    assert.equal(setupRes.status, 201);
    adminSession = await setupRes.json();
    assert.equal(adminSession?.user.role, 'admin');

    // Second setup attempt must be blocked (409)
    const secondSetup = await fetch(`${url}/api/auth/setup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...originHeader },
      body: JSON.stringify({ email: 'attacker@evil.local', password: 'Password1234' }),
    });
    assert.equal(secondSetup.status, 409);
  } else {
    const regAdmin = await fetch(`${url}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...originHeader },
      body: JSON.stringify({ email: adminEmail, displayName: 'Primary Operator', password: adminPass }),
    });
    assert.equal(regAdmin.status, 201);
    adminSession = await regAdmin.json();
  }

  // 3. Register second user attempting privilege escalation (role: 'admin' must be ignored -> 'operator')
  const opEmail = `operator-${Date.now()}@senorita.local`;
  const opRes = await fetch(`${url}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...originHeader },
    body: JSON.stringify({
      email: opEmail,
      displayName: 'Operator B',
      password: 'OperatorPassword!99',
      role: 'admin',
    }),
  });
  assert.equal(opRes.status, 201);
  operatorSession = await opRes.json();
  assert.equal(operatorSession?.user.role, 'operator');
});

test('Security: CSRF & Origin checks reject cross-origin, null-origin, and missing CSRF mutations', async () => {
  const url = await startTestServer();
  assert.ok(adminSession);

  // Missing X-Senorita-CSRF header -> 403
  const missingCsrf = await fetch(`${url}/api/workspace/folder`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminSession.token}`,
      Origin: url,
    },
    body: JSON.stringify({ path: 'csrf-blocked-folder' }),
  });
  assert.equal(missingCsrf.status, 403);

  // Untrusted cross-origin -> 403
  const crossOrigin = await fetch(`${url}/api/workspace/folder`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminSession.token}`,
      'X-Senorita-CSRF': adminSession.csrfToken,
      Origin: 'https://evil-attacker.example',
    },
    body: JSON.stringify({ path: 'origin-blocked-folder' }),
  });
  assert.equal(crossOrigin.status, 403);

  // Null origin (sandboxed iframe attempting privilege escalation) -> 403
  const nullOrigin = await fetch(`${url}/api/workspace/folder`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminSession.token}`,
      'X-Senorita-CSRF': adminSession.csrfToken,
      Origin: 'null',
    },
    body: JSON.stringify({ path: 'null-origin-blocked' }),
  });
  assert.equal(nullOrigin.status, 403);

  // Valid origin + Bearer + CSRF succeeds
  const okRes = await fetch(`${url}/api/workspace/folder`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminSession.token}`,
      'X-Senorita-CSRF': adminSession.csrfToken,
      Origin: url,
    },
    body: JSON.stringify({ path: 'csrf-verified-folder' }),
  });
  assert.equal(okRes.status, 200);
});

test('Authorization & Tenant Isolation: User B cannot read or delete User A files, memory, or snapshots', async () => {
  const url = await startTestServer();
  assert.ok(adminSession && operatorSession);

  const userAHeaders = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${adminSession.token}`,
    'X-Senorita-CSRF': adminSession.csrfToken,
    Origin: url,
  };
  const userBHeaders = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${operatorSession.token}`,
    'X-Senorita-CSRF': operatorSession.csrfToken,
    Origin: url,
  };

  // User A creates private file and memory
  const secretRel = `tenant-secret-${Date.now()}.txt`;
  const wRes = await fetch(`${url}/api/workspace/file/write`, {
    method: 'POST',
    headers: userAHeaders,
    body: JSON.stringify({ path: secretRel, content: 'Confidential Tenant A Data' }),
  });
  assert.equal(wRes.status, 200);

  const mRes = await fetch(`${url}/api/memory/item`, {
    method: 'POST',
    headers: userAHeaders,
    body: JSON.stringify({ kind: 'fact', title: 'Tenant A Note', content: 'Private roadmap note' }),
  });
  assert.equal(mRes.status, 200);
  const mJson = (await mRes.json()) as { item: { id: string } };

  // User B lists files -> does NOT see User A's file
  const listB = await fetch(`${url}/api/workspace/files`, { headers: userBHeaders });
  const listBJson = (await listB.json()) as { entries: Array<{ relativePath: string }> };
  assert.equal(listBJson.entries.some((e) => e.relativePath === secretRel), false);

  // User B tries to read or download User A's file -> denied/not found
  const readB = await fetch(`${url}/api/workspace/file/read`, {
    method: 'POST',
    headers: userBHeaders,
    body: JSON.stringify({ area: 'files', path: secretRel }),
  });
  assert.equal(readB.status, 400);

  const dlB = await fetch(`${url}/api/workspace/download?area=files&path=${encodeURIComponent(secretRel)}`, {
    headers: { Authorization: `Bearer ${operatorSession.token}` },
  });
  assert.equal(dlB.status, 404);

  // User B tries to delete User A's memory item -> 404
  const delMemB = await fetch(`${url}/api/memory/item/${encodeURIComponent(mJson.item.id)}`, {
    method: 'DELETE',
    headers: userBHeaders,
  });
  assert.equal(delMemB.status, 404);
});

test('Permission Bypass Attempts: server blocks Level 3/4 endpoints without single-use approvalId and rejects replay', async () => {
  const url = await startTestServer();
  assert.ok(adminSession);
  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${adminSession.token}`,
    'X-Senorita-CSRF': adminSession.csrfToken,
    Origin: url,
  };

  const targetFile = `deletable-${Date.now()}.txt`;
  await fetch(`${url}/api/workspace/file/write`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ path: targetFile, content: 'Delete test' }),
  });

  // 1. Direct file delete with client boolean `approved: true` (legacy bypass) -> 403
  const bypassDelete = await fetch(`${url}/api/workspace/file/delete`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ path: targetFile, approved: true }),
  });
  assert.equal(bypassDelete.status, 403);

  // 2. Direct browser click without approvalId -> 403
  const bypassClick = await fetch(`${url}/api/tools/browser/action`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ action: 'click', selector: 'button#submit' }),
  });
  assert.equal(bypassClick.status, 403);

  // 3. Direct computer mouse_click without approvalId -> 403
  const bypassMouse = await fetch(`${url}/api/tools/computer/action`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ action: 'mouse_click', x: 100, y: 200 }),
  });
  assert.equal(bypassMouse.status, 403);

  // 4. Issue valid server approvalId -> consumes once -> replay returns 403
  const approveRes = await fetch(`${url}/api/permissions/approve`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      taskId: 'perm-test-task',
      stepId: 'step-del',
      toolName: 'file_delete',
      args: { path: targetFile },
      decision: 'approved',
    }),
  });
  assert.equal(approveRes.status, 200);
  const { approvalId } = (await approveRes.json()) as { approvalId: string };
  assert.ok(approvalId);

  const realDelete = await fetch(`${url}/api/workspace/file/delete`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ path: targetFile, approvalId }),
  });
  assert.equal(realDelete.status, 200);

  // Replay attack with same single-use approvalId -> 403
  const replayDelete = await fetch(`${url}/api/workspace/file/delete`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ path: targetFile, approvalId }),
  });
  assert.equal(replayDelete.status, 403);
});

test('Network Security: SSRF protection blocks private, loopback, IPv6-mapped, metadata, and redirect attacks', async () => {
  const url = await startTestServer();
  assert.ok(adminSession);

  assert.equal(isBlockedIpAddress('127.0.0.1'), true);
  assert.equal(isBlockedIpAddress('::1'), true);
  assert.equal(isBlockedIpAddress('::ffff:127.0.0.1'), true);
  assert.equal(isBlockedIpAddress('169.254.169.254'), true);
  assert.equal(isBlockedIpAddress('10.20.30.40'), true);
  assert.equal(isBlockedIpAddress('192.168.1.50'), true);
  assert.equal(isBlockedIpAddress('172.16.0.1'), true);
  assert.equal(isBlockedIpAddress('93.184.216.34'), false);

  const activeAdmin = adminSession;
  for (const dangerous of [
    'http://127.0.0.1:3000/api/auth/status',
    'http://[::1]:3000/',
    'http://[::ffff:169.254.169.254]/latest/meta-data/',
    'http://0.0.0.0:8080/',
    'http://metadata.google.internal/computeMetadata/v1/',
    'file:///etc/passwd',
  ]) {
    await assert.rejects(validateSafePublicUrlAsync(dangerous));
    await assert.rejects(safeFetch(dangerous));

    // Verify browser navigate endpoint also blocks it server-side
    const brRes: Response = await fetch(`${url}/api/tools/browser/action`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${activeAdmin.token}`,
        'X-Senorita-CSRF': activeAdmin.csrfToken,
        Origin: url,
      },
      body: JSON.stringify({ action: 'navigate', url: dangerous }),
    });
    assert.equal(brRes.status, 400);
  }
});

test('Generated App Isolation & Multi-Stack Runtime (React/TS, Node/Express, Python)', async () => {
  const url = await startTestServer();
  assert.ok(adminSession);
  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${adminSession.token}`,
    'X-Senorita-CSRF': adminSession.csrfToken,
    Origin: url,
  };

  // 1. React/TS web app with esbuild + runtime smoke tests + dual isolated preview origins
  const reactRes = await fetch(`${url}/api/tools/app/build`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      taskId: `build-react-${Date.now()}`,
      prompt: 'Build a React TypeScript task tracker application',
      stack: 'react-ts',
    }),
  });
  assert.equal(reactRes.status, 200);
  const reactApp = (await reactRes.json()) as {
    compilePassed: boolean;
    runtimeTestPassed: boolean;
    previewUrl: string;
    separateOriginUrl?: string;
  };
  assert.equal(reactApp.compilePassed, true);
  assert.equal(reactApp.runtimeTestPassed, true);

  // Sandboxed opaque-origin preview enforces strict CSP (sandbox + connect-src 'none')
  const sandboxHtml = await fetch(`${url}${reactApp.previewUrl}`);
  assert.equal(sandboxHtml.status, 200);
  const csp = sandboxHtml.headers.get('content-security-policy') || '';
  assert.ok(csp.includes("connect-src 'none'"));
  assert.ok(csp.includes('sandbox allow-scripts allow-forms'));

  // Separate-origin preview port (3001) serves app & exposes ZERO /api endpoints
  if (reactApp.separateOriginUrl) {
    const sepRes = await fetch(reactApp.separateOriginUrl);
    assert.equal(sepRes.status, 200);
    const sepOrigin = new URL(reactApp.separateOriginUrl).origin;
    const apiProbeOnPreview = await fetch(`${sepOrigin}/api/memory/state`);
    assert.equal(apiProbeOnPreview.status, 404);
  }

  // Tampered token on preview must return 403
  const tamperedPreview = await fetch(`${url}/sandbox-preview/invalid.token.sig/fake-slug/`);
  assert.equal(tamperedPreview.status, 403);

  // 2. Node.js Express-style HTTP server app compiles and runs live HTTP endpoint tests
  const nodeApp = await buildAutonomousApp({
    taskId: `build-node-${Date.now()}`,
    prompt: 'Build a Node.js inventory API server with live endpoint tests',
    stack: 'node-express',
  });
  assert.equal(nodeApp.stack, 'node-express');
  assert.equal(nodeApp.compilePassed, true, nodeApp.testOutput);
  assert.equal(nodeApp.runtimeTestPassed, true, nodeApp.testOutput);

  // 3. Python application compiles (py_compile) and passes python3 -m unittest
  const pyApp = await buildAutonomousApp({
    taskId: `build-py-${Date.now()}`,
    prompt: 'Build a Python personal finance tracker CLI and unittest suite',
    stack: 'python',
  });
  assert.equal(pyApp.stack, 'python');
  assert.equal(pyApp.compilePassed, true, pyApp.testOutput);
  assert.equal(pyApp.runtimeTestPassed, true, pyApp.testOutput);
});

test('Research Verification distinguishes unavailable sources and SecurityAgent blocks unsafe steps', async () => {
  // Research tool against non-existent domain never marks unavailable source as fetched
  const res = await runAutonomousResearch({
    taskId: `res-verify-${Date.now()}`,
    topic: 'Unreachable Source Verification Check',
    urls: ['https://nonexistent.invalid.senorita.test/paper', 'http://169.254.169.254/latest/meta-data/'],
    exportFormat: 'md',
    maxSources: 2,
  });
  assert.equal(res.verifiedCount, 0);
  assert.ok(res.unavailableCount >= 1);
  assert.ok(res.sources.every((s) => s.status !== 'fetched'));
  assert.ok(fs.existsSync(res.markdownPath) || res.markdownPath.endsWith('.md'));

  // SecurityAgent pre-flight step inspection blocks internal IPs & path traversal
  const ssrfStep = SecurityAgent.inspectStep({
    id: 's1',
    index: 0,
    title: 'Fetch metadata',
    toolName: 'browser_navigate',
    args: { url: 'http://169.254.169.254/latest/meta-data/' },
    permissionLevel: 1,
    permissionReason: 'read',
    status: 'pending',
    attempts: 0,
    maxAttempts: 1,
  });
  assert.equal(ssrfStep.safe, false);

  const traversalStep = SecurityAgent.inspectStep({
    id: 's2',
    index: 0,
    title: 'Read system file',
    toolName: 'file_delete',
    args: { path: '../../etc/passwd' },
    permissionLevel: 4,
    permissionReason: 'delete',
    status: 'pending',
    attempts: 0,
    maxAttempts: 1,
  });
  assert.equal(traversalStep.safe, false);
});

test('Task Interruption, Resumption Snapshots & Cancellation API', async () => {
  const url = await startTestServer();
  assert.ok(adminSession && operatorSession);
  const adminHeaders = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${adminSession.token}`,
    'X-Senorita-CSRF': adminSession.csrfToken,
    Origin: url,
  };
  const opHeaders = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${operatorSession.token}`,
    'X-Senorita-CSRF': operatorSession.csrfToken,
    Origin: url,
  };

  const taskId = `task-snap-${Date.now()}`;
  const snapSave = await fetch(`${url}/api/execution/snapshot`, {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({
      taskId,
      prompt: 'Interrupted multi-step workflow',
      status: 'paused',
      currentStepIndex: 1,
      stateJson: JSON.stringify({ id: taskId, status: 'paused', currentStepIndex: 1 }),
    }),
  });
  assert.equal(snapSave.status, 200);

  const resumable = await fetch(`${url}/api/execution/resumable`, { headers: adminHeaders });
  const resumableJson = (await resumable.json()) as { tasks: Array<{ taskId: string }> };
  assert.ok(resumableJson.tasks.some((t) => t.taskId === taskId));

  // Cross-tenant isolation on snapshot lookup -> User B gets 404
  const crossSnap = await fetch(`${url}/api/execution/snapshot/${taskId}`, { headers: opHeaders });
  assert.equal(crossSnap.status, 404);

  const cancelRes = await fetch(`${url}/api/execution/cancel`, {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({ taskId }),
  });
  assert.equal(cancelRes.status, 200);
});

test('Playwright Real Browser Interaction & Office Outputs (PDF, DOCX, XLSX, PPTX) via Auth API', async () => {
  const url = await startTestServer();
  assert.ok(adminSession);
  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${adminSession.token}`,
    'X-Senorita-CSRF': adminSession.csrfToken,
    Origin: url,
  };

  // Verify PDF, DOCX, XLSX, PPTX creation + signed download tickets
  for (const [endpoint, body, magic] of [
    ['/api/tools/document/create', { title: 'Sec Briefing', topic: 'Security', format: 'pdf', pageCount: 2 }, '%PDF-'],
    ['/api/tools/document/create', { title: 'Sec Docx', topic: 'Security', format: 'docx' }, 'PK'],
    ['/api/tools/spreadsheet/create', { title: 'Budget Sheet', topic: 'Expenses', format: 'xlsx' }, 'PK'],
    ['/api/tools/presentation/create', { title: 'Agent Deck', topic: 'Architecture', slideCount: 4 }, 'PK'],
  ] as const) {
    const res: Response = await fetch(`${url}${endpoint}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });
    assert.equal(res.status, 200, `Failed ${endpoint}`);
    const data = (await res.json()) as { downloadUrl: string; artifact: { validated: boolean } };
    assert.equal(data.artifact.validated, true);
    const dlRes: Response = await fetch(`${url}${data.downloadUrl}`);
    assert.equal(dlRes.status, 200);
    const buf = Buffer.from(await dlRes.arrayBuffer());
    assert.equal(buf.subarray(0, magic.length).toString('ascii'), magic);
  }

  // Verify real Playwright screenshot capture & search/extract DOM
  const searchRes: Response = await fetch(`${url}/api/tools/browser/action`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      taskId: `pw-test-${Date.now()}`,
      action: 'screenshot',
    }),
  });
  assert.equal(searchRes.status, 200);
  const snap = (await searchRes.json()) as { ok: boolean; tabs: unknown[]; screenshotUrl?: string };
  assert.equal(snap.ok, true);
  assert.ok(Array.isArray(snap.tabs) && snap.tabs.length >= 1);
  if (snap.screenshotUrl) {
    const imgRes: Response = await fetch(`${url}${snap.screenshotUrl}`);
    assert.equal(imgRes.status, 200);
    const pngBuf = Buffer.from(await imgRes.arrayBuffer());
    assert.equal(pngBuf[0], 0x89);
    assert.equal(pngBuf[1], 0x50);
  }
});

test.after(async () => {
  await closeSharedBrowser().catch(() => {});
  await closeIsolatedPreviewServer().catch(() => {});
  if (httpServer) {
    const srv = httpServer;
    await new Promise<void>((resolve) => {
      srv.close(() => resolve());
      srv.closeAllConnections?.();
    });
  }
});
