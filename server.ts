import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import dotenv from 'dotenv';
import { FunctionDeclaration, GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { ensureWorkspace, resolveSafePath, WorkspaceArea } from './server/services/WorkspaceService';
import {
  appendAuditLog,
  clearMemoryHistory,
  deleteMemoryItem,
  exportAllMemoryData,
  getIdempotencyResult,
  getMemoryPrivacySettings,
  getTaskExecutionSnapshot,
  listArtifacts,
  listAuditLogs,
  listMemoryItems,
  listResumableTasks,
  listTaskRuns,
  saveIdempotencyResult,
  saveMemoryItem,
  saveTaskExecutionSnapshot,
  saveTaskRun,
  setMemoryPrivacySettings,
} from './server/services/MemoryDB';
import { checkOllamaModelAvailable, detectLocalAIProvider, generateWithLocalOllama } from './server/services/OllamaService';
import { convertTextOrMarkdownToDocument, createDocumentFile } from './server/tools/DocumentTool';
import { createSpreadsheetFile } from './server/tools/SpreadsheetTool';
import { createPresentationFile } from './server/tools/PresentationTool';
import {
  copyWorkspacePath,
  createWorkspaceFolder,
  deleteWorkspacePath,
  extractZipArchive,
  listWorkspaceFiles,
  organizeWorkspaceFolder,
  readWorkspaceFile,
  renameOrMoveWorkspacePath,
  searchInWorkspaceFiles,
  writeWorkspaceFile,
} from './server/tools/FileTool';
import { runBrowserAction } from './server/tools/BrowserTool';
import { runAutonomousResearch } from './server/tools/ResearchTool';
import { probeDesktopCompanion, runComputerAction } from './server/tools/ComputerTool';
import { buildAutonomousApp } from './server/tools/AppBuilderTool';
import {
  getAuthBootstrapStatus,
  loginWithPassword,
  registerOperatorUser,
  revokeSessionToken,
  setupInitialAdmin,
  verifyDownloadTicket,
  verifySessionToken,
} from './server/services/AuthService';
import {
  issueStepApproval,
  revalidateAndConsumeStepApproval,
} from './server/services/PermissionService';
import {
  AuthenticatedRequest,
  createRateLimiter,
  enforceCsrfAndOrigin,
  extractBearerToken,
  requireAuth,
  verifySameOriginForPublicAuth,
} from './server/middleware/security';
import {
  cancelTaskExecution,
  clearTaskController,
  registerTaskController,
} from './server/services/ProcessRegistry';
import {
  serveIsolatedPreviewFile,
  startIsolatedPreviewServer,
} from './server/services/PreviewServer';

dotenv.config();
ensureWorkspace();

const PORT = Number(process.env.PORT || 3000);

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in the server environment.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const jarvisToolDeclarations: FunctionDeclaration[] = [
  {
    name: 'controlHomeDevice',
    description: 'Turn smart home devices on or off, or adjust brightness, temperature, volume, shades, or door locks.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        deviceQuery: { type: Type.STRING, description: 'Device name or room, e.g. living room lights, thermostat, front lock.' },
        isOn: { type: Type.BOOLEAN, description: 'Power state.' },
        level: { type: Type.NUMBER, description: 'Target brightness %, temperature °F, or blind open %.' },
        locked: { type: Type.BOOLEAN, description: 'Lock state for security locks.' },
        colorTemp: { type: Type.STRING, description: 'warm, neutral, or cool for lighting.' },
      },
      required: ['deviceQuery'],
    },
  },
  {
    name: 'addCalendarEvent',
    description: 'Schedule a new event or meeting on the user local encrypted calendar.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING },
        date: { type: Type.STRING, description: 'YYYY-MM-DD' },
        startTime: { type: Type.STRING, description: 'HH:mm 24-hour format' },
        endTime: { type: Type.STRING, description: 'HH:mm 24-hour format' },
        location: { type: Type.STRING },
        attendees: { type: Type.ARRAY, items: { type: Type.STRING } },
        notes: { type: Type.STRING },
      },
      required: ['title', 'date', 'startTime', 'endTime'],
    },
  },
  {
    name: 'launchApplication',
    description: 'Open an installed desktop or web application by name or trigger.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        appName: { type: Type.STRING, description: 'Name of app e.g. VS Code, Spotify, WhatsApp, Terminal, Mail.' },
      },
      required: ['appName'],
    },
  },
  {
    name: 'sendWhatsAppMessage',
    description: 'Send a WhatsApp message to a contact in the encrypted local directory.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        contactName: { type: Type.STRING },
        messageBody: { type: Type.STRING },
      },
      required: ['contactName', 'messageBody'],
    },
  },
  {
    name: 'placeCall',
    description: 'Initiate a phone or voice call to a contact in the local directory.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        contactName: { type: Type.STRING },
      },
      required: ['contactName'],
    },
  },
  {
    name: 'draftEmail',
    description: 'Draft or send an administrative email to a recipient.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        recipientName: { type: Type.STRING },
        subject: { type: Type.STRING },
        body: { type: Type.STRING },
        sendImmediately: { type: Type.BOOLEAN },
      },
      required: ['recipientName', 'subject', 'body'],
    },
  },
  {
    name: 'generateCodeApp',
    description: 'Generate a functional code snippet or micro-app from a descriptive prompt.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING },
        language: { type: Type.STRING, description: 'html, tsx, or python' },
        prompt: { type: Type.STRING },
      },
      required: ['title', 'language', 'prompt'],
    },
  },
  {
    name: 'setHologramMode',
    description: 'Switch the 3D spatial hologram visualization mode.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        mode: {
          type: Type.STRING,
          description: 'One of arc_core, neural_mesh, blueprint_cad, tactical_globe, audio_spectrum',
        },
      },
      required: ['mode'],
    },
  },
  {
    name: 'saveEncryptedNote',
    description: 'Save a private note or memo into the AES-256 encrypted local vault.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING },
        content: { type: Type.STRING },
        category: { type: Type.STRING },
      },
      required: ['title', 'content'],
    },
  },
];

function isAllowedLocalOllamaUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost')
    );
  } catch {
    return false;
  }
}

export async function createConfiguredApp(opts?: { enableViteMiddleware?: boolean; startPreviewPort?: boolean }) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '2mb' }));

  const authRateLimiter = createRateLimiter({ windowMs: 60_000, max: 30, keyPrefix: 'auth' });
  const apiRateLimiter = createRateLimiter({ windowMs: 60_000, max: 180, keyPrefix: 'api' });

  // Public health check (reveals no private user data)
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', geminiConfigured: Boolean(process.env.GEMINI_API_KEY) });
  });

  // =========================================================================
  // AUTHENTICATION & SESSION MANAGEMENT (SCRYPT + BEARER + CSRF)
  // =========================================================================
  app.get('/api/auth/status', authRateLimiter, (req, res) => {
    const bootstrap = getAuthBootstrapStatus();
    const token = extractBearerToken(req);
    const session = token ? verifySessionToken(token) : null;
    res.json({
      initialized: bootstrap.initialized,
      userCount: bootstrap.userCount,
      authenticated: Boolean(session),
      user: session?.user ?? null,
    });
  });

  app.post('/api/auth/setup', authRateLimiter, verifySameOriginForPublicAuth, (req, res) => {
    try {
      const email = String(req.body?.email || '');
      const displayName = typeof req.body?.displayName === 'string' ? req.body.displayName : undefined;
      const password = String(req.body?.password || '');
      const session = setupInitialAdmin({ email, displayName, password });
      res.status(201).json(session);
    } catch (err) {
      const statusCode = (err as Error & { statusCode?: number }).statusCode || 400;
      res.status(statusCode).json({ error: err instanceof Error ? err.message : 'Admin setup failed.' });
    }
  });

  app.post('/api/auth/register', authRateLimiter, verifySameOriginForPublicAuth, (req, res) => {
    try {
      const email = String(req.body?.email || '');
      const displayName = typeof req.body?.displayName === 'string' ? req.body.displayName : undefined;
      const password = String(req.body?.password || '');
      const session = registerOperatorUser({ email, displayName, password });
      res.status(201).json(session);
    } catch (err) {
      const statusCode = (err as Error & { statusCode?: number }).statusCode || 400;
      res.status(statusCode).json({ error: err instanceof Error ? err.message : 'Registration failed.' });
    }
  });

  app.post('/api/auth/login', authRateLimiter, verifySameOriginForPublicAuth, (req, res) => {
    try {
      const email = String(req.body?.email || '');
      const password = String(req.body?.password || '');
      const session = loginWithPassword(email, password);
      res.json(session);
    } catch (err) {
      const statusCode = (err as Error & { statusCode?: number }).statusCode || 401;
      res.status(statusCode).json({ error: err instanceof Error ? err.message : 'Authentication failed.' });
    }
  });

  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ user: req.authUser });
  });

  app.post('/api/auth/logout', requireAuth, enforceCsrfAndOrigin, (req, res) => {
    const token = extractBearerToken(req);
    if (token) revokeSessionToken(token);
    res.json({ ok: true });
  });

  // =========================================================================
  // SANDBOXED ISOLATED GENERATED APP PREVIEW (OPAQUE NULL-ORIGIN CSP)
  // =========================================================================
  app.get('/sandbox-preview/:token/:slug/*', (req, res) => {
    serveIsolatedPreviewFile(req, res, true);
  });

  app.get('/sandbox-preview/:token/:slug', (req, res) => {
    if (!req.path.endsWith('/')) {
      res.redirect(`/sandbox-preview/${encodeURIComponent(req.params.token)}/${encodeURIComponent(req.params.slug)}/`);
      return;
    }
    serveIsolatedPreviewFile(req, res, true);
  });

  // =========================================================================
  // SIGNED OR AUTHENTICATED PER-USER FILE DOWNLOADS
  // =========================================================================
  app.get('/api/workspace/download', (req, res) => {
    try {
      const areaRaw = String(req.query.area || 'docs');
      if (!['files', 'docs', 'apps', 'browser'].includes(areaRaw)) {
        res.status(400).json({ error: 'Invalid workspace area.' });
        return;
      }
      const relPath = String(req.query.path || '');
      const ticket = typeof req.query.ticket === 'string' ? req.query.ticket : '';

      let authorizedUserId: string | null = null;
      if (ticket) {
        const verified = verifyDownloadTicket(ticket, areaRaw, relPath);
        if (verified.valid && verified.userId) {
          authorizedUserId = verified.userId;
        }
      }
      if (!authorizedUserId) {
        const bearer = extractBearerToken(req);
        const session = bearer ? verifySessionToken(bearer) : null;
        if (session) {
          authorizedUserId = session.user.id;
        }
      }

      if (!authorizedUserId) {
        res.status(401).json({ error: 'Authentication or signed user ticket required to access workspace artifacts.' });
        return;
      }

      const absPath = resolveSafePath(areaRaw as WorkspaceArea, relPath, authorizedUserId);
      if (!fs.existsSync(absPath) || fs.statSync(absPath).isDirectory()) {
        res.status(404).json({ error: 'File not found.' });
        return;
      }
      res.setHeader('X-Content-Type-Options', 'nosniff');
      if (req.query.inline === '1') {
        res.sendFile(absPath);
      } else {
        res.download(absPath);
      }
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid file path.' });
    }
  });

  // All API routes below require valid authentication, CSRF/Origin checks, and rate limiting
  const protectedChain = [requireAuth, enforceCsrfAndOrigin, apiRateLimiter];

  // =========================================================================
  // SERVER-SIDE PERMISSIONS, APPROVALS, RESUMABLE EXECUTION & CANCELLATION
  // =========================================================================
  app.post('/api/permissions/approve', ...protectedChain, (req: AuthenticatedRequest, res) => {
    try {
      const userId = req.authUser!.id;
      const decision = req.body?.decision === 'approved' ? 'approved' : 'rejected';
      const result = issueStepApproval({
        userId,
        taskId: String(req.body?.taskId || 'manual'),
        stepId: String(req.body?.stepId || 'step-1'),
        toolName: String(req.body?.toolName || ''),
        args: req.body?.args ?? {},
        decision,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Approval issuance failed.' });
    }
  });

  app.post('/api/execution/snapshot', ...protectedChain, (req: AuthenticatedRequest, res) => {
    const userId = req.authUser!.id;
    saveTaskExecutionSnapshot({
      taskId: String(req.body?.taskId || ''),
      userId,
      prompt: String(req.body?.prompt || ''),
      stateJson: typeof req.body?.stateJson === 'string' ? req.body.stateJson : '{}',
      status: String(req.body?.status || 'running'),
      currentStepIndex: Number(req.body?.currentStepIndex || 0),
      updatedAt: new Date().toISOString(),
    });
    res.json({ ok: true });
  });

  app.get('/api/execution/resumable', ...protectedChain, (req: AuthenticatedRequest, res) => {
    const tasks = listResumableTasks(req.authUser!.id);
    res.json({ tasks });
  });

  app.get('/api/execution/snapshot/:taskId', ...protectedChain, (req: AuthenticatedRequest, res) => {
    const snap = getTaskExecutionSnapshot(String(req.params.taskId), req.authUser!.id);
    if (!snap) {
      res.status(404).json({ error: 'Task execution snapshot not found.' });
      return;
    }
    res.json(snap);
  });

  app.post('/api/execution/cancel', ...protectedChain, (req: AuthenticatedRequest, res) => {
    const taskId = String(req.body?.taskId || '');
    const outcome = cancelTaskExecution(taskId, req.authUser!.id);
    res.json({ ok: true, ...outcome });
  });

  // =========================================================================
  // LOCAL OLLAMA & OPTIONAL HYBRID GEMINI ROUTES
  // =========================================================================
  app.post('/api/ollama/tags', ...protectedChain, async (req, res) => {
    const endpoint = typeof req.body?.endpoint === 'string' ? req.body.endpoint : 'http://127.0.0.1:11434';
    if (!isAllowedLocalOllamaUrl(endpoint)) {
      res.status(400).json({ error: 'Only local Ollama endpoints (localhost or 127.0.0.1) are permitted.' });
      return;
    }
    try {
      const target = `${endpoint.replace(/\/$/, '')}/api/tags`;
      const upstream = await fetch(target, { signal: AbortSignal.timeout(4000) });
      if (!upstream.ok) {
        res.status(upstream.status).json({ error: `Ollama returned ${upstream.status}` });
        return;
      }
      const json = await upstream.json();
      res.json(json);
    } catch (err) {
      res.status(503).json({
        error: 'Local Ollama service not reachable on this host. Ensure Ollama is running locally.',
        details: err instanceof Error ? err.message : 'Unknown error',
      });
    }
  });

  app.post('/api/ollama/chat', ...protectedChain, async (req, res) => {
    const endpoint = typeof req.body?.endpoint === 'string' ? req.body.endpoint : 'http://127.0.0.1:11434';
    const model = typeof req.body?.model === 'string' ? req.body.model : 'llama3.2';
    const messages = Array.isArray(req.body?.messages) ? req.body.messages : [];
    if (!isAllowedLocalOllamaUrl(endpoint)) {
      res.status(400).json({ error: 'Only local Ollama endpoints (localhost or 127.0.0.1) are permitted.' });
      return;
    }
    try {
      const target = `${endpoint.replace(/\/$/, '')}/api/chat`;
      const upstream = await fetch(target, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, messages, stream: false }),
        signal: AbortSignal.timeout(30000),
      });
      if (!upstream.ok) {
        const text = await upstream.text();
        res.status(upstream.status).json({ error: text || `Ollama returned ${upstream.status}` });
        return;
      }
      const json = await upstream.json();
      res.json(json);
    } catch (err) {
      res.status(503).json({
        error: 'Could not reach local Ollama server.',
        details: err instanceof Error ? err.message : 'Unknown error',
      });
    }
  });

  app.post('/api/jarvis/reason', ...protectedChain, async (req, res) => {
    try {
      const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt : '';
      const contextSummary = typeof req.body?.contextSummary === 'string' ? req.body.contextSummary : '';
      if (!prompt.trim()) {
        res.status(400).json({ error: 'Prompt is required.' });
        return;
      }

      const ai = getGeminiClient();
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Current local context:\n${contextSummary}\n\nUser directive:\n${prompt}`,
        config: {
          systemInstruction:
            'You are SENORITA, a crisp, polite, highly capable spatial personal assistant. Interpret user directives accurately, invoke the relevant tool functions when an action is requested (home devices, calendar, apps, WhatsApp, calls, emails, or app code generation), and reply concisely in 1-2 sentences.',
          tools: [{ functionDeclarations: jarvisToolDeclarations }],
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });

      res.json({
        reply: response.text ?? '',
        functionCalls: response.functionCalls ?? [],
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to process hybrid command.',
      });
    }
  });

  app.post('/api/jarvis/code', ...protectedChain, async (req, res) => {
    try {
      const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt : '';
      const language = req.body?.language === 'tsx' || req.body?.language === 'python' ? req.body.language : 'html';
      if (!prompt.trim()) {
        res.status(400).json({ error: 'Code prompt is required.' });
        return;
      }

      const ai = getGeminiClient();
      const formatInstruction =
        language === 'html'
          ? 'Return a complete, self-contained single-file HTML5 document with inline <style> and <script> that works immediately inside an iframe with dark slate styling (#070B14 background, #E2E8F0 text, #06B6D4 accent).'
          : language === 'tsx'
            ? 'Return a complete, production-ready React TypeScript functional component using Tailwind CSS.'
            : 'Return clean, well-structured, runnable Python 3 code with standard library or clear comments.';

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Build the following functional application or snippet:\n${prompt}\n\nRequirement: ${formatInstruction}`,
        config: {
          systemInstruction:
            'You are a senior software engineer inside SENORITA. Output ONLY valid JSON matching the schema with title and code.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              code: { type: Type.STRING },
            },
            required: ['title', 'code'],
          },
          thinkingConfig: { thinkingLevel: ThinkingLevel.HIGH },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim());
      res.json({
        title: parsed.title || 'Generated Module',
        code: parsed.code || '',
        language,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Code generation failed.',
      });
    }
  });

  // =========================================================================
  // LOCAL-FIRST AI PROVIDER MANAGER
  // =========================================================================
  app.get('/api/ai/provider/status', ...protectedChain, async (req, res) => {
    const endpoint = typeof req.query.endpoint === 'string' ? req.query.endpoint : 'http://127.0.0.1:11434';
    const status = await detectLocalAIProvider(endpoint);
    res.json(status);
  });

  app.post('/api/ai/provider/check-model', ...protectedChain, async (req, res) => {
    const endpoint = typeof req.body?.endpoint === 'string' ? req.body.endpoint : 'http://127.0.0.1:11434';
    const model = typeof req.body?.model === 'string' ? req.body.model : '';
    if (!model) {
      res.status(400).json({ available: false, error: 'Model name is required.' });
      return;
    }
    const available = await checkOllamaModelAvailable(endpoint, model);
    res.json({ available, model, endpoint });
  });

  app.post('/api/agent/plan-with-ollama', ...protectedChain, async (req, res) => {
    try {
      const endpoint = typeof req.body?.endpoint === 'string' ? req.body.endpoint : 'http://127.0.0.1:11434';
      const model = typeof req.body?.model === 'string' ? req.body.model : 'llama3.2';
      const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt : '';
      const toolsDesc = typeof req.body?.toolsDesc === 'string' ? req.body.toolsDesc : '';
      if (!prompt.trim()) {
        res.status(400).json({ error: 'Prompt is required.' });
        return;
      }
      const available = await checkOllamaModelAvailable(endpoint, model);
      if (!available) {
        res.status(503).json({ error: `Ollama model "${model}" is not available locally.` });
        return;
      }
      const raw = await generateWithLocalOllama(endpoint, model, [
        {
          role: 'system',
          content: `You are Senorita Autonomous Planner. Output ONLY valid JSON: {"intentSummary":"...","steps":[{"title":"...","toolName":"...","args":{}}]}\nAvailable tools:\n${toolsDesc}`,
        },
        { role: 'user', content: prompt },
      ]);
      res.json({ raw });
    } catch (err) {
      res.status(503).json({ error: err instanceof Error ? err.message : 'Ollama planning failed' });
    }
  });

  // =========================================================================
  // AUTONOMOUS TOOLS (PER-USER ISOLATED + SERVER PERMISSION REVALIDATION)
  // =========================================================================
  app.post('/api/tools/document/create', ...protectedChain, async (req: AuthenticatedRequest, res) => {
    try {
      const userId = req.authUser!.id;
      const format = req.body?.format;
      if (!['pdf', 'docx', 'txt', 'md'].includes(format)) {
        res.status(400).json({ error: 'Invalid document format. Expected pdf, docx, txt, or md.' });
        return;
      }
      const result = await createDocumentFile({
        taskId: String(req.body?.taskId || `task-${Date.now()}`),
        userId,
        title: String(req.body?.title || 'Senorita Document'),
        topic: String(req.body?.topic || req.body?.title || 'General Briefing'),
        format,
        pageCount: typeof req.body?.pageCount === 'number' ? req.body.pageCount : undefined,
        author: typeof req.body?.author === 'string' ? req.body.author : undefined,
        sections: Array.isArray(req.body?.sections) ? req.body.sections : undefined,
        ollamaEndpoint: typeof req.body?.ollamaEndpoint === 'string' ? req.body.ollamaEndpoint : undefined,
        ollamaModel: typeof req.body?.ollamaModel === 'string' ? req.body.ollamaModel : undefined,
        useOllama: Boolean(req.body?.useOllama),
      });
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Document generation failed.' });
    }
  });

  app.post('/api/tools/document/convert', ...protectedChain, async (req: AuthenticatedRequest, res) => {
    try {
      const userId = req.authUser!.id;
      const sourceArea = req.body?.sourceArea === 'docs' ? 'docs' : 'files';
      const sourcePath = String(req.body?.sourcePath || '');
      const targetFormat = req.body?.targetFormat === 'docx' ? 'docx' : 'pdf';
      const result = await convertTextOrMarkdownToDocument(
        String(req.body?.taskId || `task-${Date.now()}`),
        sourceArea,
        sourcePath,
        targetFormat,
        userId
      );
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Conversion failed.' });
    }
  });

  app.post('/api/tools/spreadsheet/create', ...protectedChain, async (req: AuthenticatedRequest, res) => {
    try {
      const userId = req.authUser!.id;
      const format = req.body?.format === 'csv' ? 'csv' : 'xlsx';
      const result = await createSpreadsheetFile({
        taskId: String(req.body?.taskId || `task-${Date.now()}`),
        userId,
        title: String(req.body?.title || 'Spreadsheet Workbook'),
        topic: String(req.body?.topic || req.body?.title || 'Monthly Expense Calculator'),
        format,
        headers: Array.isArray(req.body?.headers) ? req.body.headers : undefined,
        rows: Array.isArray(req.body?.rows) ? req.body.rows : undefined,
      });
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Spreadsheet creation failed.' });
    }
  });

  app.post('/api/tools/presentation/create', ...protectedChain, async (req: AuthenticatedRequest, res) => {
    try {
      const userId = req.authUser!.id;
      const result = await createPresentationFile({
        taskId: String(req.body?.taskId || `task-${Date.now()}`),
        userId,
        title: String(req.body?.title || 'Senorita Presentation'),
        topic: String(req.body?.topic || req.body?.title || 'Space Exploration'),
        slideCount: typeof req.body?.slideCount === 'number' ? req.body.slideCount : 10,
        slides: Array.isArray(req.body?.slides) ? req.body.slides : undefined,
        ollamaEndpoint: typeof req.body?.ollamaEndpoint === 'string' ? req.body.ollamaEndpoint : undefined,
        ollamaModel: typeof req.body?.ollamaModel === 'string' ? req.body.ollamaModel : undefined,
        useOllama: Boolean(req.body?.useOllama),
      });
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Presentation creation failed.' });
    }
  });

  app.post('/api/tools/browser/action', ...protectedChain, async (req: AuthenticatedRequest, res) => {
    try {
      const userId = req.authUser!.id;
      const action = req.body?.action || 'navigate';
      const taskId = String(req.body?.taskId || `task-${Date.now()}`);

      // Idempotency guard for external interactions
      const idemKey = typeof req.body?.idempotencyKey === 'string' ? req.body.idempotencyKey : '';
      if (idemKey) {
        const cached = getIdempotencyResult(idemKey, userId);
        if (cached) {
          res.json(cached);
          return;
        }
      }

      if (action === 'click' || action === 'fill') {
        revalidateAndConsumeStepApproval({
          userId,
          approvalId: typeof req.body?.approvalId === 'string' ? req.body.approvalId : undefined,
          toolName: action === 'click' ? 'browser_click' : 'browser_fill',
          args: {
            action,
            selector: req.body?.selector,
            text: req.body?.text,
          },
        });
      }

      registerTaskController(taskId, userId);
      try {
        const result = await runBrowserAction({
          taskId,
          userId,
          action,
          url: typeof req.body?.url === 'string' ? req.body.url : undefined,
          query: typeof req.body?.query === 'string' ? req.body.query : undefined,
          selector: typeof req.body?.selector === 'string' ? req.body.selector : undefined,
          text: typeof req.body?.text === 'string' ? req.body.text : undefined,
          direction: req.body?.direction === 'up' ? 'up' : 'down',
          tabIndex: typeof req.body?.tabIndex === 'number' ? req.body.tabIndex : undefined,
        });
        if (idemKey && result.ok) {
          saveIdempotencyResult(idemKey, userId, `browser_${action}`, result);
        }
        if (
          !result.ok &&
          result.error &&
          /blocked|private|loopback|unsupported|reserved|credentials|invalid url|dns/i.test(result.error)
        ) {
          res.status(400).json(result);
          return;
        }
        res.json(result);
      } finally {
        clearTaskController(taskId);
      }
    } catch (err) {
      const statusCode = (err as Error & { statusCode?: number }).statusCode || 400;
      res.status(statusCode).json({ ok: false, error: err instanceof Error ? err.message : 'Browser action failed.' });
    }
  });

  app.post('/api/tools/research/run', ...protectedChain, async (req: AuthenticatedRequest, res) => {
    const userId = req.authUser!.id;
    const taskId = String(req.body?.taskId || `task-${Date.now()}`);
    registerTaskController(taskId, userId);
    try {
      const topic = String(req.body?.topic || '').trim();
      if (!topic) {
        res.status(400).json({ error: 'Research topic is required.' });
        return;
      }
      const result = await runAutonomousResearch({
        taskId,
        userId,
        topic,
        urls: Array.isArray(req.body?.urls) ? req.body.urls.map(String) : undefined,
        exportFormat:
          req.body?.exportFormat === 'pdf' || req.body?.exportFormat === 'docx'
            ? req.body.exportFormat
            : 'md',
        maxSources: typeof req.body?.maxSources === 'number' ? req.body.maxSources : 5,
      });
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Research execution failed.' });
    } finally {
      clearTaskController(taskId);
    }
  });

  app.post('/api/tools/app/build', ...protectedChain, async (req: AuthenticatedRequest, res) => {
    const userId = req.authUser!.id;
    const taskId = String(req.body?.taskId || `task-${Date.now()}`);
    registerTaskController(taskId, userId);
    try {
      const prompt = String(req.body?.prompt || '').trim();
      if (!prompt) {
        res.status(400).json({ error: 'Application prompt is required.' });
        return;
      }
      const result = await buildAutonomousApp({
        taskId,
        userId,
        prompt,
        projectName: typeof req.body?.projectName === 'string' ? req.body.projectName : undefined,
        stack: req.body?.stack,
        installDependencies: Boolean(req.body?.installDependencies),
        depsApprovalId: typeof req.body?.depsApprovalId === 'string' ? req.body.depsApprovalId : undefined,
        ollamaEndpoint: typeof req.body?.ollamaEndpoint === 'string' ? req.body.ollamaEndpoint : undefined,
        ollamaModel: typeof req.body?.ollamaModel === 'string' ? req.body.ollamaModel : undefined,
        useOllama: Boolean(req.body?.useOllama),
      });
      res.json(result);
    } catch (err) {
      const statusCode = (err as Error & { statusCode?: number }).statusCode || 500;
      res.status(statusCode).json({ error: err instanceof Error ? err.message : 'App build failed.' });
    } finally {
      clearTaskController(taskId);
    }
  });

  app.get('/api/companion/status', ...protectedChain, async (_req, res) => {
    const status = await probeDesktopCompanion();
    res.json(status);
  });

  app.post('/api/tools/computer/action', ...protectedChain, async (req: AuthenticatedRequest, res) => {
    try {
      const userId = req.authUser!.id;
      const action = req.body?.action || 'inspect_env';

      const gatedActions = new Set([
        'mouse_click',
        'keyboard_type',
        'window_focus',
        'launch_app',
        'capture_screenshot',
        'desktop_gui_action',
      ]);

      if (gatedActions.has(action)) {
        const toolMap: Record<string, string> = {
          mouse_click: 'computer_mouse_click',
          keyboard_type: 'computer_keyboard_type',
          window_focus: 'computer_window_focus',
          launch_app: 'computer_launch_app',
          capture_screenshot: 'computer_screenshot',
          desktop_gui_action: 'computer_desktop_gui',
        };
        revalidateAndConsumeStepApproval({
          userId,
          approvalId: typeof req.body?.approvalId === 'string' ? req.body.approvalId : undefined,
          toolName: toolMap[action] || 'computer_desktop_gui',
          args: { action, appName: req.body?.appName, x: req.body?.x, y: req.body?.y, text: req.body?.text, title: req.body?.title },
        });
      }

      const result = await runComputerAction({
        action,
        userId,
        taskId: typeof req.body?.taskId === 'string' ? req.body.taskId : undefined,
        appName: typeof req.body?.appName === 'string' ? req.body.appName : undefined,
        detail: typeof req.body?.detail === 'string' ? req.body.detail : undefined,
        x: typeof req.body?.x === 'number' ? req.body.x : undefined,
        y: typeof req.body?.y === 'number' ? req.body.y : undefined,
        text: typeof req.body?.text === 'string' ? req.body.text : undefined,
        title: typeof req.body?.title === 'string' ? req.body.title : undefined,
      });
      res.json(result);
    } catch (err) {
      const statusCode = (err as Error & { statusCode?: number }).statusCode || 400;
      res.status(statusCode).json({ ok: false, error: err instanceof Error ? err.message : 'Computer action failed.' });
    }
  });

  // =========================================================================
  // SANDBOXED PER-USER WORKSPACE FILE MANAGEMENT
  // =========================================================================
  app.get('/api/workspace/files', ...protectedChain, (req: AuthenticatedRequest, res) => {
    try {
      const userId = req.authUser!.id;
      const area = (['files', 'docs', 'apps', 'browser'].includes(String(req.query.area))
        ? String(req.query.area)
        : 'files') as WorkspaceArea;
      const subPath = typeof req.query.path === 'string' ? req.query.path : '';
      res.json({ area, path: subPath, entries: listWorkspaceFiles(area, subPath, userId) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to list workspace files.' });
    }
  });

  app.post('/api/workspace/folder', ...protectedChain, (req: AuthenticatedRequest, res) => {
    try {
      const userId = req.authUser!.id;
      const relPath = String(req.body?.path || '').trim();
      if (!relPath) {
        res.status(400).json({ error: 'Folder path is required.' });
        return;
      }
      const created = createWorkspaceFolder(relPath, 'files', userId);
      res.json({ ok: true, path: created });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to create folder.' });
    }
  });

  app.post('/api/workspace/file/write', ...protectedChain, (req: AuthenticatedRequest, res) => {
    try {
      const userId = req.authUser!.id;
      const relPath = String(req.body?.path || '').trim();
      const content = String(req.body?.content ?? '');
      const allowOverwrite = Boolean(req.body?.allowOverwrite);
      if (!relPath) {
        res.status(400).json({ error: 'File path is required.' });
        return;
      }
      const out = writeWorkspaceFile(relPath, content, {
        area: 'files',
        allowOverwrite,
        taskId: typeof req.body?.taskId === 'string' ? req.body.taskId : undefined,
        userId,
      });
      res.json({ ok: true, ...out });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to write file.' });
    }
  });

  app.post('/api/workspace/file/read', ...protectedChain, (req: AuthenticatedRequest, res) => {
    try {
      const userId = req.authUser!.id;
      const area = (req.body?.area === 'docs' ? 'docs' : 'files') as WorkspaceArea;
      const relPath = String(req.body?.path || '').trim();
      res.json(readWorkspaceFile(relPath, area, userId));
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to read file.' });
    }
  });

  app.post('/api/workspace/file/rename', ...protectedChain, (req: AuthenticatedRequest, res) => {
    try {
      const userId = req.authUser!.id;
      const from = String(req.body?.from || '').trim();
      const to = String(req.body?.to || '').trim();
      res.json({ ok: true, ...renameOrMoveWorkspacePath(from, to, 'files', userId) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Rename/move failed.' });
    }
  });

  app.post('/api/workspace/file/copy', ...protectedChain, (req: AuthenticatedRequest, res) => {
    try {
      const userId = req.authUser!.id;
      const from = String(req.body?.from || '').trim();
      const to = String(req.body?.to || '').trim();
      res.json({ ok: true, ...copyWorkspacePath(from, to, 'files', userId) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Copy failed.' });
    }
  });

  app.post('/api/workspace/file/delete', ...protectedChain, (req: AuthenticatedRequest, res) => {
    try {
      const userId = req.authUser!.id;
      const relPath = String(req.body?.path || '').trim();
      revalidateAndConsumeStepApproval({
        userId,
        approvalId: typeof req.body?.approvalId === 'string' ? req.body.approvalId : undefined,
        toolName: 'file_delete',
        args: { path: relPath },
      });
      res.json({ ok: true, ...deleteWorkspacePath(relPath, 'files', userId) });
    } catch (err) {
      const statusCode = (err as Error & { statusCode?: number }).statusCode || 400;
      res.status(statusCode).json({ error: err instanceof Error ? err.message : 'Delete failed.' });
    }
  });

  app.post('/api/workspace/organize', ...protectedChain, (req: AuthenticatedRequest, res) => {
    try {
      const userId = req.authUser!.id;
      const folder = typeof req.body?.path === 'string' ? req.body.path : '';
      res.json({ ok: true, ...organizeWorkspaceFolder(folder, 'files', userId) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Organize failed.' });
    }
  });

  app.post('/api/workspace/extract-zip', ...protectedChain, async (req: AuthenticatedRequest, res) => {
    try {
      const userId = req.authUser!.id;
      const zipPath = String(req.body?.zipPath || '').trim();
      const destFolder = String(req.body?.destFolder || '').trim();
      res.json({ ok: true, ...(await extractZipArchive(zipPath, destFolder, 'files', userId)) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'ZIP extraction failed.' });
    }
  });

  app.get('/api/workspace/search', ...protectedChain, (req: AuthenticatedRequest, res) => {
    try {
      const userId = req.authUser!.id;
      const q = typeof req.query.q === 'string' ? req.query.q : '';
      const area = (req.query.area === 'docs' ? 'docs' : 'files') as WorkspaceArea;
      res.json({ query: q, results: searchInWorkspaceFiles(q, area, userId) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Search failed.' });
    }
  });

  // =========================================================================
  // PERSISTENT PER-USER SQLITE MEMORY, HISTORY, ARTIFACTS & AUDIT LOGS
  // =========================================================================
  app.get('/api/memory/state', ...protectedChain, (req: AuthenticatedRequest, res) => {
    const userId = req.authUser!.id;
    res.json({
      privacy: getMemoryPrivacySettings(userId),
      memories: listMemoryItems(50, userId),
      taskRuns: listTaskRuns(30, userId),
      artifacts: listArtifacts(60, userId),
      auditLogs: listAuditLogs(100, userId),
    });
  });

  app.post('/api/memory/privacy', ...protectedChain, (req: AuthenticatedRequest, res) => {
    const userId = req.authUser!.id;
    const next = setMemoryPrivacySettings(
      {
        memoryConsentEnabled: Boolean(req.body?.memoryConsentEnabled),
        storeTaskHistory: Boolean(req.body?.storeTaskHistory),
        storeProjectContext: Boolean(req.body?.storeProjectContext),
      },
      userId
    );
    res.json(next);
  });

  app.post('/api/memory/item', ...protectedChain, (req: AuthenticatedRequest, res) => {
    try {
      const userId = req.authUser!.id;
      const item = saveMemoryItem(
        {
          id: typeof req.body?.id === 'string' ? req.body.id : undefined,
          kind: req.body?.kind || 'fact',
          title: String(req.body?.title || ''),
          content: String(req.body?.content || ''),
          tags: Array.isArray(req.body?.tags) ? req.body.tags.map(String) : [],
          projectPath: typeof req.body?.projectPath === 'string' ? req.body.projectPath : undefined,
        },
        userId
      );
      res.json({ saved: Boolean(item), item });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to save memory.' });
    }
  });

  app.delete('/api/memory/item/:id', ...protectedChain, (req: AuthenticatedRequest, res) => {
    const deleted = deleteMemoryItem(String(req.params.id), req.authUser!.id);
    if (!deleted) {
      res.status(404).json({ error: 'Memory item not found.' });
      return;
    }
    res.json({ ok: true });
  });

  app.post('/api/memory/clear', ...protectedChain, (req: AuthenticatedRequest, res) => {
    const scope = req.body?.scope === 'tasks' || req.body?.scope === 'memories' ? req.body.scope : 'all';
    clearMemoryHistory(scope, req.authUser!.id);
    res.json({ ok: true, scope });
  });

  app.get('/api/memory/export', ...protectedChain, (req: AuthenticatedRequest, res) => {
    const dump = exportAllMemoryData(req.authUser!.id);
    res.setHeader('Content-Disposition', 'attachment; filename="senorita-memory-export.json"');
    res.json(dump);
  });

  app.post('/api/memory/task-run', ...protectedChain, (req: AuthenticatedRequest, res) => {
    const userId = req.authUser!.id;
    saveTaskRun(
      {
        id: String(req.body?.id || `task-${Date.now()}`),
        userId,
        prompt: String(req.body?.prompt || ''),
        intent: String(req.body?.intent || 'general'),
        status: req.body?.status || 'completed',
        stepsJson: typeof req.body?.stepsJson === 'string' ? req.body.stepsJson : '[]',
        summary: String(req.body?.summary || ''),
        durationMs: Number(req.body?.durationMs || 0),
        createdAt: String(req.body?.createdAt || new Date().toISOString()),
      },
      userId
    );
    res.json({ ok: true });
  });

  app.post('/api/memory/audit', ...protectedChain, (req: AuthenticatedRequest, res) => {
    const userId = req.authUser!.id;
    appendAuditLog(
      {
        id: String(req.body?.id || `aud-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`),
        userId,
        taskId: String(req.body?.taskId || 'manual'),
        toolName: String(req.body?.toolName || 'unknown'),
        permissionLevel: ([1, 2, 3, 4].includes(Number(req.body?.permissionLevel))
          ? Number(req.body?.permissionLevel)
          : 1) as 1 | 2 | 3 | 4,
        decision: req.body?.decision || 'auto_approved',
        summary: String(req.body?.summary || ''),
        timestamp: new Date().toISOString(),
      },
      userId
    );
    res.json({ ok: true });
  });

  if (opts?.startPreviewPort !== false) {
    await startIsolatedPreviewServer();
  }

  if (opts?.enableViteMiddleware !== false) {
    if (process.env.NODE_ENV !== 'production') {
      const vite = await createViteServer({
        server: { middlewareMode: true },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    } else {
      const distDir = path.resolve(process.cwd(), 'dist');
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  return app;
}

const runningUnderTest =
  process.env.SENORITA_NO_LISTEN === '1' ||
  process.argv.some((arg) => arg === '--test' || arg.endsWith('.test.ts')) ||
  process.execArgv.some((arg) => arg === '--test');

if (!runningUnderTest) {
  createConfiguredApp().then((app) => {
    app.listen(PORT, '0.0.0.0', () => {
      console.log(`Senorita Spatial OS listening on http://0.0.0.0:${PORT}`);
    });
  });
}
