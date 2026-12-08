import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { verifyPreviewToken } from './AuthService';
import { resolveSafePath } from './WorkspaceService';

export const PREVIEW_PORT = Number(process.env.PREVIEW_PORT || 3001);

let previewServerStarted = false;
let activePreviewPort: number | null = null;
let previewHttpServer: http.Server | null = null;

export function applyStrictSandboxHeaders(res: express.Response, forceOpaqueSandbox: boolean): void {
  const cspParts = [
    "default-src 'self' 'unsafe-inline' data: blob:",
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "connect-src 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
  ];
  if (forceOpaqueSandbox) {
    // Omitting allow-same-origin forces an opaque null origin so generated JS cannot access Senorita's APIs/DOM/vault
    cspParts.push('sandbox allow-scripts allow-forms');
  }
  res.setHeader('Content-Security-Policy', cspParts.join('; '));
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
}

export function serveIsolatedPreviewFile(
  req: express.Request,
  res: express.Response,
  forceOpaqueSandbox: boolean
): void {
  try {
    const token = String(req.params.token || '');
    const slug = String(req.params.slug || '');
    const verified = verifyPreviewToken(token, slug);
    if (!verified.valid || !verified.userId) {
      res.status(403).send('Invalid or expired preview token.');
      return;
    }

    const wildcard = (req.params as Record<string, string>)[0] || 'index.html';
    const rel = path.join(slug, wildcard || 'index.html');
    const absPath = resolveSafePath('apps', rel, verified.userId);
    if (!fs.existsSync(absPath) || fs.statSync(absPath).isDirectory()) {
      res.status(404).send('Preview file not found.');
      return;
    }

    applyStrictSandboxHeaders(res, forceOpaqueSandbox);
    res.sendFile(absPath);
  } catch {
    res.status(400).send('Invalid preview path.');
  }
}

export function startIsolatedPreviewServer(): Promise<number | null> {
  if (previewServerStarted) {
    return Promise.resolve(activePreviewPort);
  }
  previewServerStarted = true;

  return new Promise((resolve) => {
    const previewApp = express();
    previewApp.disable('x-powered-by');

    // Separate origin preview server: zero /api routes, zero auth endpoints, zero shared cookies/storage
    previewApp.get('/p/:token/:slug/*', (req, res) => {
      serveIsolatedPreviewFile(req, res, false);
    });

    previewApp.get('/p/:token/:slug', (req, res) => {
      if (!req.path.endsWith('/')) {
        res.redirect(`/p/${encodeURIComponent(req.params.token)}/${encodeURIComponent(req.params.slug)}/`);
        return;
      }
      serveIsolatedPreviewFile(req, res, false);
    });

    previewApp.use((_req, res) => {
      res.status(404).send('Senorita Isolated Preview Origin: resource not found.');
    });

    const server = http.createServer(previewApp);
    previewHttpServer = server;
    let triedFallback = false;

    server.on('error', () => {
      if (!triedFallback) {
        triedFallback = true;
        server.listen(0, '127.0.0.1', () => {
          const addr = server.address();
          activePreviewPort = addr && typeof addr === 'object' ? addr.port : null;
          resolve(activePreviewPort);
        });
        return;
      }
      activePreviewPort = null;
      resolve(null);
    });

    server.listen(PREVIEW_PORT, '0.0.0.0', () => {
      const addr = server.address();
      activePreviewPort = addr && typeof addr === 'object' ? addr.port : PREVIEW_PORT;
      resolve(activePreviewPort);
    });
  });
}

export function getActivePreviewPort(): number | null {
  return activePreviewPort;
}

export async function closeIsolatedPreviewServer(): Promise<void> {
  if (!previewHttpServer) return;
  const srv = previewHttpServer;
  await new Promise<void>((resolve) => {
    srv.close(() => resolve());
    srv.closeAllConnections?.();
  });
  previewHttpServer = null;
  previewServerStarted = false;
  activePreviewPort = null;
}
