import fs from 'node:fs';
import path from 'node:path';
import { BrowserContext, chromium, Page } from 'playwright';
import { registerArtifact } from '../services/MemoryDB';
import { createDownloadTicket } from '../services/AuthService';
import { isTaskCancelled } from '../services/ProcessRegistry';
import {
  getAreaRoot,
  resolveSafePath,
  safeFetch,
  sanitizeSlug,
  toWorkspaceRelative,
  validateSafePublicUrlAsync,
} from '../services/WorkspaceService';

export interface BrowserActionResult {
  ok: boolean;
  url: string;
  title: string;
  textExcerpt: string;
  links: Array<{ text: string; href: string }>;
  interactiveElements: Array<{ tag: string; role: string; label: string; selectorHint: string }>;
  screenshotUrl?: string;
  screenshotPath?: string;
  tabs: Array<{ index: number; title: string; url: string; active: boolean }>;
  blockedByGate?: boolean;
  gateReason?: string;
  downloadedFile?: string;
  downloadedUrl?: string;
  error?: string;
}

const userContexts = new Map<string, { ctx: BrowserContext; activePageIndex: number }>();

async function getBrowserContextForUser(userId: string): Promise<{ ctx: BrowserContext; state: { ctx: BrowserContext; activePageIndex: number } }> {
  const existing = userContexts.get(userId);
  if (existing) {
    return { ctx: existing.ctx, state: existing };
  }

  const browserRoot = getAreaRoot('browser', userId);
  const profileDir = path.join(browserRoot, 'profile');
  const downloadsDir = path.join(browserRoot, 'downloads');

  const ctx = await chromium.launchPersistentContext(profileDir, {
    headless: true,
    acceptDownloads: true,
    downloadsPath: downloadsDir,
    viewport: { width: 1280, height: 800 },
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
    userAgent:
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
  });

  // DNS-aware SSRF & Redirect Defense at the Playwright network boundary
  await ctx.route('**/*', async (route) => {
    const reqUrl = route.request().url();
    if (reqUrl.startsWith('data:') || reqUrl.startsWith('blob:') || reqUrl === 'about:blank') {
      await route.continue();
      return;
    }
    try {
      await validateSafePublicUrlAsync(reqUrl);
      await route.continue();
    } catch {
      await route.abort('blockedbyclient');
    }
  });

  const entry = { ctx, activePageIndex: 0 };
  ctx.on('close', () => {
    userContexts.delete(userId);
  });
  userContexts.set(userId, entry);
  return { ctx, state: entry };
}

async function getActivePage(state: { ctx: BrowserContext; activePageIndex: number }): Promise<Page> {
  const pages = state.ctx.pages();
  if (pages.length === 0) {
    state.activePageIndex = 0;
    return state.ctx.newPage();
  }
  if (state.activePageIndex >= pages.length || state.activePageIndex < 0) {
    state.activePageIndex = 0;
  }
  return pages[state.activePageIndex];
}

async function detectSecurityOrLoginGate(page: Page): Promise<{ blocked: boolean; reason?: string }> {
  try {
    const info = await page.evaluate(() => {
      const bodyText = (document.body?.innerText || '').slice(0, 3000).toLowerCase();
      const hasPasswordField = Boolean(document.querySelector('input[type="password"]'));
      const hasCaptchaFrame = Boolean(
        document.querySelector('iframe[src*="recaptcha"], iframe[src*="hcaptcha"], iframe[src*="turnstile"]')
      );
      return { bodyText, hasPasswordField, hasCaptchaFrame };
    });

    if (info.hasCaptchaFrame || /verify you are human|unusual traffic|complete the captcha/i.test(info.bodyText)) {
      return {
        blocked: true,
        reason: 'CAPTCHA or anti-bot verification detected. Senorita will not bypass security controls.',
      };
    }
    if (info.hasPasswordField && /sign in|log in|password/i.test(info.bodyText)) {
      return {
        blocked: true,
        reason: 'Authentication / sign-in wall detected. User intervention is required.',
      };
    }
  } catch {
    // ignore DOM check errors on transient navigation
  }
  return { blocked: false };
}

async function collectPageSnapshot(
  state: { ctx: BrowserContext; activePageIndex: number },
  page: Page,
  userId: string,
  taskId: string,
  captureScreenshot = true,
  label = 'page'
): Promise<BrowserActionResult> {
  const url = page.url();
  const title = await page.title().catch(() => url);
  const gate = await detectSecurityOrLoginGate(page);

  const domData = await page
    .evaluate(() => {
      const text = (document.body?.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 3500);
      const links = Array.from(document.querySelectorAll('a[href]'))
        .map((a) => ({
          text: (a.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 120),
          href: (a as HTMLAnchorElement).href,
        }))
        .filter((l) => l.text && /^https?:\/\//i.test(l.href))
        .slice(0, 25);

      const interactiveElements = Array.from(
        document.querySelectorAll('button, input, select, textarea, a[role="button"]')
      )
        .map((el) => {
          const tag = el.tagName.toLowerCase();
          const id = el.getAttribute('id');
          const name = el.getAttribute('name');
          const aria = el.getAttribute('aria-label');
          const placeholder = el.getAttribute('placeholder');
          const txt = (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 60);
          const labelText = aria || placeholder || txt || name || id || tag;
          const selectorHint = id
            ? `#${id}`
            : name
              ? `${tag}[name="${name}"]`
              : aria
                ? `${tag}[aria-label="${aria}"]`
                : tag;
          return {
            tag,
            role: el.getAttribute('role') || el.getAttribute('type') || tag,
            label: labelText,
            selectorHint,
          };
        })
        .filter((e) => e.label)
        .slice(0, 20);

      return { text, links, interactiveElements };
    })
    .catch(() => ({ text: '', links: [], interactiveElements: [] }));

  let screenshotUrl: string | undefined;
  let screenshotPath: string | undefined;

  if (captureScreenshot) {
    const fname = `${sanitizeSlug(label, 'browser')}-${Date.now().toString().slice(-5)}.png`;
    const shotAbs = resolveSafePath('browser', path.join('screenshots', fname), userId);
    await page.screenshot({ path: shotAbs, fullPage: false }).catch(() => {});
    if (fs.existsSync(shotAbs)) {
      const rel = toWorkspaceRelative('browser', shotAbs, userId);
      const stat = fs.statSync(shotAbs);
      const ticket = createDownloadTicket({ userId, area: 'browser', relativePath: rel });
      screenshotPath = rel;
      screenshotUrl = `/api/workspace/download?area=browser&path=${encodeURIComponent(rel)}&inline=1&ticket=${encodeURIComponent(ticket)}`;
      registerArtifact(
        {
          id: `art-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          userId,
          taskId,
          name: fname,
          format: 'PNG',
          area: 'browser',
          relativePath: rel,
          sizeBytes: stat.size,
          validated: true,
          validationNote: `Browser screenshot (${url})`,
          previewUrl: screenshotUrl,
          createdAt: new Date().toISOString(),
        },
        userId
      );
    }
  }

  const pages = state.ctx.pages();
  const tabs = await Promise.all(
    pages.map(async (p, idx) => ({
      index: idx,
      title: (await p.title().catch(() => p.url())) || 'Tab',
      url: p.url(),
      active: idx === state.activePageIndex,
    }))
  );

  return {
    ok: !gate.blocked,
    url,
    title,
    textExcerpt: domData.text,
    links: domData.links,
    interactiveElements: domData.interactiveElements,
    screenshotUrl,
    screenshotPath,
    tabs,
    blockedByGate: gate.blocked,
    gateReason: gate.reason,
  };
}

export async function runBrowserAction(params: {
  taskId: string;
  userId?: string;
  action:
    | 'navigate'
    | 'search'
    | 'youtube_search'
    | 'click'
    | 'fill'
    | 'scroll'
    | 'extract'
    | 'screenshot'
    | 'new_tab'
    | 'switch_tab'
    | 'close_tab'
    | 'download';
  url?: string;
  query?: string;
  selector?: string;
  text?: string;
  direction?: 'up' | 'down';
  tabIndex?: number;
}): Promise<BrowserActionResult> {
  if (isTaskCancelled(params.taskId)) {
    return {
      ok: false,
      url: '',
      title: 'Cancelled',
      textExcerpt: '',
      links: [],
      interactiveElements: [],
      tabs: [],
      error: 'Task cancelled before browser execution.',
    };
  }

  const userId = params.userId || 'default';
  const { ctx, state } = await getBrowserContextForUser(userId);

  try {
    if (params.action === 'new_tab') {
      const page = await ctx.newPage();
      state.activePageIndex = ctx.pages().length - 1;
      if (params.url) {
        const safe = await validateSafePublicUrlAsync(params.url);
        await page.goto(safe.url.toString(), { waitUntil: 'domcontentloaded', timeout: 20000 });
      }
      return collectPageSnapshot(state, page, userId, params.taskId, true, 'tab');
    }

    if (params.action === 'switch_tab') {
      const pages = ctx.pages();
      const idx = Math.max(0, Math.min(pages.length - 1, params.tabIndex ?? 0));
      state.activePageIndex = idx;
      const page = pages[idx];
      await page.bringToFront();
      return collectPageSnapshot(state, page, userId, params.taskId, true, 'switch-tab');
    }

    if (params.action === 'close_tab') {
      const pages = ctx.pages();
      if (pages.length > 1) {
        const idx = Math.max(0, Math.min(pages.length - 1, params.tabIndex ?? state.activePageIndex));
        await pages[idx].close();
        state.activePageIndex = Math.max(0, Math.min(ctx.pages().length - 1, state.activePageIndex));
      }
      const current = await getActivePage(state);
      return collectPageSnapshot(state, current, userId, params.taskId, false, 'close-tab');
    }

    const page = await getActivePage(state);

    if (params.action === 'navigate') {
      if (!params.url) throw new Error('URL is required for navigate.');
      const safe = await validateSafePublicUrlAsync(params.url);
      await page.goto(safe.url.toString(), { waitUntil: 'domcontentloaded', timeout: 22000 });
      await page.waitForTimeout(800);
      // Re-validate final URL after any JS/HTTP redirects
      if (page.url() && page.url() !== 'about:blank') {
        await validateSafePublicUrlAsync(page.url());
      }
      return collectPageSnapshot(state, page, userId, params.taskId, true, safe.url.hostname);
    }

    if (params.action === 'youtube_search') {
      const q = (params.query || '').trim();
      if (!q) throw new Error('Query is required for YouTube search.');
      const target = `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`;
      await validateSafePublicUrlAsync(target);
      await page.goto(target, { waitUntil: 'domcontentloaded', timeout: 22000 });
      await page.waitForTimeout(1600);
      const snap = await collectPageSnapshot(state, page, userId, params.taskId, true, `youtube-${q}`);

      const videos = await page
        .evaluate(() => {
          const anchors = Array.from(document.querySelectorAll('a#video-title'));
          return anchors
            .map((a) => ({
              text: (a.getAttribute('title') || a.textContent || '').trim(),
              href: (a as HTMLAnchorElement).href,
            }))
            .filter((v) => v.text && v.href)
            .slice(0, 10);
        })
        .catch(() => []);

      if (videos.length > 0) {
        snap.links = videos;
        snap.textExcerpt = `YouTube results for "${q}": ${videos.map((v, i) => `${i + 1}. ${v.text}`).join(' | ')}`;
      }
      return snap;
    }

    if (params.action === 'search') {
      const q = (params.query || '').trim();
      if (!q) throw new Error('Search query is required.');
      const ddgUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}`;
      await validateSafePublicUrlAsync(ddgUrl);
      await page.goto(ddgUrl, { waitUntil: 'domcontentloaded', timeout: 20000 });
      await page.waitForTimeout(600);
      return collectPageSnapshot(state, page, userId, params.taskId, true, `search-${q}`);
    }

    if (params.action === 'click') {
      if (!params.selector) throw new Error('Selector or text target is required for click.');
      const loc = page.locator(params.selector).first();
      await loc.click({ timeout: 8000 });
      await page.waitForTimeout(700);
      return collectPageSnapshot(state, page, userId, params.taskId, true, 'click');
    }

    if (params.action === 'fill') {
      if (!params.selector || params.text === undefined) {
        throw new Error('Selector and text are required for fill.');
      }
      await page.locator(params.selector).first().fill(params.text, { timeout: 8000 });
      return collectPageSnapshot(state, page, userId, params.taskId, true, 'fill');
    }

    if (params.action === 'scroll') {
      const delta = params.direction === 'up' ? -700 : 700;
      await page.evaluate((y) => window.scrollBy(0, y), delta);
      await page.waitForTimeout(400);
      return collectPageSnapshot(state, page, userId, params.taskId, true, 'scroll');
    }

    if (params.action === 'download') {
      if (!params.url) throw new Error('URL is required for download.');
      const { response, finalUrl } = await safeFetch(params.url, { timeoutMs: 20000 });
      if (!response.ok) throw new Error(`Download failed with HTTP ${response.status}`);
      const arrayBuf = await response.arrayBuffer();
      const parsedFinal = new URL(finalUrl);
      const rawName = path.basename(parsedFinal.pathname) || `download-${Date.now()}.bin`;
      const safeName = rawName.replace(/[^a-zA-Z0-9._-]/g, '_');
      const outAbs = resolveSafePath('browser', path.join('downloads', safeName), userId);
      fs.writeFileSync(outAbs, Buffer.from(arrayBuf));
      const rel = toWorkspaceRelative('browser', outAbs, userId);
      const ticket = createDownloadTicket({ userId, area: 'browser', relativePath: rel });
      const downloadedUrl = `/api/workspace/download?area=browser&path=${encodeURIComponent(rel)}&ticket=${encodeURIComponent(ticket)}`;
      registerArtifact(
        {
          id: `art-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          userId,
          taskId: params.taskId,
          name: safeName,
          format: path.extname(safeName).replace('.', '').toUpperCase() || 'BIN',
          area: 'browser',
          relativePath: rel,
          sizeBytes: arrayBuf.byteLength,
          validated: arrayBuf.byteLength > 0,
          validationNote: `Downloaded from ${parsedFinal.hostname}`,
          createdAt: new Date().toISOString(),
        },
        userId
      );
      const snap = await collectPageSnapshot(state, page, userId, params.taskId, false, 'download');
      snap.downloadedFile = rel;
      snap.downloadedUrl = downloadedUrl;
      return snap;
    }

    return collectPageSnapshot(state, page, userId, params.taskId, params.action === 'screenshot', params.action);
  } catch (err) {
    return {
      ok: false,
      url: '',
      title: 'Browser Action Failed',
      textExcerpt: '',
      links: [],
      interactiveElements: [],
      tabs: [],
      error: err instanceof Error ? err.message : 'Browser execution failed',
    };
  }
}

export async function closeSharedBrowser(userId?: string): Promise<void> {
  if (userId) {
    const entry = userContexts.get(userId);
    if (entry) {
      await entry.ctx.close().catch(() => {});
      userContexts.delete(userId);
    }
    return;
  }
  for (const [uid, entry] of userContexts.entries()) {
    await entry.ctx.close().catch(() => {});
    userContexts.delete(uid);
  }
}
