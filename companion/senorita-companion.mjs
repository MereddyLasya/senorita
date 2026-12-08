#!/usr/bin/env node
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const PORT = Number(process.env.SENORITA_COMPANION_PORT || 47291);
const TOKEN = process.env.SENORITA_COMPANION_TOKEN || '';

if (!TOKEN) {
  console.error(
    'ERROR: Set SENORITA_COMPANION_TOKEN before starting senorita-companion.\n' +
      'Example: SENORITA_COMPANION_TOKEN="your-paired-secret" node senorita-companion.mjs'
  );
  process.exit(1);
}

function timingSafeTokenMatch(headerVal) {
  if (!headerVal || typeof headerVal !== 'string') return false;
  const expected = Buffer.from(TOKEN, 'utf8');
  const actual = Buffer.from(headerVal.trim(), 'utf8');
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

function hasBin(bin) {
  const cmd = os.platform() === 'win32' ? 'where' : 'which';
  const res = spawnSync(cmd, [bin], { encoding: 'utf8', timeout: 1500, shell: false });
  return res.status === 0 && Boolean(res.stdout?.trim());
}

function getCapabilities() {
  const platform = os.platform();
  const display = process.env.DISPLAY || process.env.WAYLAND_DISPLAY || null;
  const guiAvailable = platform === 'darwin' || platform === 'win32' || Boolean(display);
  return {
    platform,
    arch: os.arch(),
    guiAvailable,
    display,
    tools: {
      xdotool: hasBin('xdotool'),
      wmctrl: hasBin('wmctrl'),
      scrot: hasBin('scrot'),
      osascript: hasBin('osascript'),
      screencapture: hasBin('screencapture'),
      powershell: hasBin('powershell'),
    },
  };
}

function runDesktopCommand(action, payload) {
  const platform = os.platform();
  const caps = getCapabilities();
  if (!caps.guiAvailable) {
    return { ok: false, error: 'No graphical desktop session detected on this host.' };
  }

  if (action === 'capture_screenshot') {
    const tmpFile = path.join(os.tmpdir(), `senorita-screen-${Date.now()}.png`);
    let res;
    if (platform === 'linux' && caps.tools.scrot) {
      res = spawnSync('scrot', [tmpFile], { timeout: 5000, shell: false });
    } else if (platform === 'darwin' && caps.tools.screencapture) {
      res = spawnSync('screencapture', ['-x', tmpFile], { timeout: 5000, shell: false });
    } else {
      return { ok: false, error: 'Screenshot tool (scrot / screencapture) not installed on desktop host.' };
    }
    if (res.status !== 0 || !fs.existsSync(tmpFile)) {
      return { ok: false, error: res.stderr?.toString() || 'Screenshot capture failed.' };
    }
    const base64 = fs.readFileSync(tmpFile).toString('base64');
    fs.unlinkSync(tmpFile);
    return { ok: true, imageBase64: base64, mimeType: 'image/png' };
  }

  if (action === 'list_windows') {
    if (platform === 'linux' && caps.tools.wmctrl) {
      const res = spawnSync('wmctrl', ['-l'], { encoding: 'utf8', timeout: 3000, shell: false });
      return { ok: res.status === 0, windows: (res.stdout || '').trim().split('\n').filter(Boolean) };
    }
    if (platform === 'darwin' && caps.tools.osascript) {
      const res = spawnSync(
        'osascript',
        ['-e', 'tell application "System Events" to get name of every process whose visible is true'],
        { encoding: 'utf8', timeout: 3000, shell: false }
      );
      return { ok: res.status === 0, windows: (res.stdout || '').split(',').map((s) => s.trim()).filter(Boolean) };
    }
    return { ok: false, error: 'Window listing requires wmctrl (Linux) or osascript (macOS).' };
  }

  if (action === 'mouse_click') {
    const x = Math.round(Number(payload.x || 0));
    const y = Math.round(Number(payload.y || 0));
    if (platform === 'linux' && caps.tools.xdotool) {
      const res = spawnSync('xdotool', ['mousemove', String(x), String(y), 'click', '1'], {
        encoding: 'utf8',
        timeout: 3000,
        shell: false,
      });
      return { ok: res.status === 0, message: `Clicked (${x}, ${y})` };
    }
    return { ok: false, error: 'Mouse control requires xdotool on Linux X11.' };
  }

  if (action === 'keyboard_type') {
    const text = String(payload.text || '');
    if (!text) return { ok: false, error: 'text is required' };
    if (platform === 'linux' && caps.tools.xdotool) {
      const res = spawnSync('xdotool', ['type', '--delay', '15', '--', text], {
        encoding: 'utf8',
        timeout: 5000,
        shell: false,
      });
      return { ok: res.status === 0, message: `Typed ${text.length} characters` };
    }
    if (platform === 'darwin' && caps.tools.osascript) {
      const safe = text.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
      const res = spawnSync('osascript', ['-e', `tell application "System Events" to keystroke "${safe}"`], {
        encoding: 'utf8',
        timeout: 5000,
        shell: false,
      });
      return { ok: res.status === 0, message: `Typed ${text.length} characters` };
    }
    return { ok: false, error: 'Keyboard control requires xdotool (Linux) or osascript (macOS).' };
  }

  if (action === 'window_focus') {
    const title = String(payload.title || '').trim();
    if (!title) return { ok: false, error: 'window title is required' };
    if (platform === 'linux' && caps.tools.wmctrl) {
      const res = spawnSync('wmctrl', ['-a', title], { encoding: 'utf8', timeout: 3000, shell: false });
      return { ok: res.status === 0, message: `Focused window matching "${title}"` };
    }
    return { ok: false, error: 'Window focus requires wmctrl on Linux.' };
  }

  if (action === 'launch_app') {
    const appName = String(payload.appName || '').replace(/[^a-zA-Z0-9._ -]/g, '').trim();
    if (!appName) return { ok: false, error: 'Valid appName is required' };
    if (platform === 'darwin') {
      const res = spawnSync('open', ['-a', appName], { encoding: 'utf8', timeout: 4000, shell: false });
      return { ok: res.status === 0, message: `Launched ${appName}` };
    }
    if (platform === 'linux' && hasBin(appName)) {
      const res = spawnSync(appName, [], { detached: true, stdio: 'ignore', shell: false });
      return { ok: !res.error, message: `Launched ${appName}` };
    }
    return { ok: false, error: `Application "${appName}" could not be launched directly.` };
  }

  return { ok: false, error: `Unsupported companion action: ${action}` };
}

const server = http.createServer((req, res) => {
  res.setHeader('Content-Type', 'application/json');
  if (req.url === '/health' && req.method === 'GET') {
    res.writeHead(200);
    res.end(JSON.stringify({ ok: true, service: 'senorita-desktop-companion', capabilities: getCapabilities() }));
    return;
  }

  if (!timingSafeTokenMatch(req.headers['x-senorita-companion-token'])) {
    res.writeHead(401);
    res.end(JSON.stringify({ ok: false, error: 'Unauthorized companion token.' }));
    return;
  }

  if (req.url === '/action' && req.method === 'POST') {
    let raw = '';
    req.on('data', (c) => {
      raw += c;
    });
    req.on('end', () => {
      try {
        const body = JSON.parse(raw || '{}');
        const out = runDesktopCommand(String(body.action || ''), body);
        res.writeHead(out.ok ? 200 : 400);
        res.end(JSON.stringify(out));
      } catch (err) {
        res.writeHead(400);
        res.end(JSON.stringify({ ok: false, error: err instanceof Error ? err.message : 'Invalid request' }));
      }
    });
    return;
  }

  res.writeHead(404);
  res.end(JSON.stringify({ ok: false, error: 'Not found' }));
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Senorita Desktop Companion listening on http://127.0.0.1:${PORT}`);
});
