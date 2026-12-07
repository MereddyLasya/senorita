import express from 'express';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import dotenv from 'dotenv';
import { FunctionDeclaration, GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

dotenv.config();

const PORT = 3000;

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

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  // Health check
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', geminiConfigured: Boolean(process.env.GEMINI_API_KEY) });
  });

  // Optional Local Open-Source LLM (Ollama) proxy — strictly restricted to localhost / 127.0.0.1
  app.post('/api/ollama/tags', async (req, res) => {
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

  app.post('/api/ollama/chat', async (req, res) => {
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

  // Optional Hybrid Cloud Assist using Gemini 4 Hydrogen with structured tool calling
  app.post('/api/jarvis/reason', async (req, res) => {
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
      console.error('Gemini reason error:', err);
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to process hybrid command.',
      });
    }
  });

  // Dedicated Functional App & Code Generator endpoint
  app.post('/api/jarvis/code', async (req, res) => {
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
      console.error('Gemini code error:', err);
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Code generation failed.',
      });
    }
  });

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

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Senorita Spatial OS listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
