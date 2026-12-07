import { JarvisVaultData } from '../types/jarvis';

const DB_NAME = 'jarvis_spatial_vault_db';
const DB_VERSION = 1;
const STORE_NAME = 'encrypted_vault';
const VAULT_RECORD_ID = 'primary_vault';
const KEY_MODE_STORAGE = 'jarvis_vault_key_mode';
const DEVICE_KEY_STORAGE = 'jarvis_device_wrapped_key';

interface EncryptedPayload {
  id: string;
  iv: string;
  salt: string;
  ciphertext: string;
  updatedAt: string;
  algorithm: 'AES-GCM-256';
  kdf: 'PBKDF2-SHA256';
}

function getTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getTomorrowIso(): string {
  const now = new Date(Date.now() + 86400000);
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function createInitialVaultData(): JarvisVaultData {
  const today = getTodayIso();
  const tomorrow = getTomorrowIso();

  return {
    devices: [
      {
        id: 'dev-living-lights',
        name: 'Main Overhead Array',
        room: 'Living Room',
        category: 'lighting',
        isOn: true,
        level: 72,
        unit: '%',
        colorTemp: 'neutral',
      },
      {
        id: 'dev-lab-lights',
        name: 'Workshop Task Lighting',
        room: 'Lab',
        category: 'lighting',
        isOn: true,
        level: 90,
        unit: '%',
        colorTemp: 'cool',
      },
      {
        id: 'dev-thermostat',
        name: 'Climate Control Core',
        room: 'Whole Home',
        category: 'climate',
        isOn: true,
        level: 70,
        unit: '°F',
      },
      {
        id: 'dev-front-lock',
        name: 'Front Perimeter Lock',
        room: 'Entryway',
        category: 'security',
        isOn: true,
        locked: true,
      },
      {
        id: 'dev-lab-shades',
        name: 'Acoustic Glass Blinds',
        room: 'Lab',
        category: 'shades',
        isOn: true,
        level: 45,
        unit: '%',
      },
      {
        id: 'dev-studio-audio',
        name: 'Spatial Sound Array',
        room: 'Living Room',
        category: 'media',
        isOn: false,
        level: 38,
        unit: '%',
      },
    ],
    events: [
      {
        id: 'evt-1',
        title: 'Product Architecture Review',
        date: today,
        startTime: '10:30',
        endTime: '11:30',
        location: 'Lab Holo-Deck',
        attendees: ['Pepper Potts', 'Bruce Banner'],
        notes: 'Finalize Q4 hardware telemetry specification and edge inference benchmarks.',
        category: 'meeting',
      },
      {
        id: 'evt-2',
        title: 'Deep Focus: Local Model Quantization',
        date: today,
        startTime: '13:30',
        endTime: '15:00',
        location: 'Private Workshop',
        attendees: [],
        notes: 'Benchmark 4-bit GGUF inference latency on local GPU node.',
        category: 'focus',
      },
      {
        id: 'evt-3',
        title: 'Supply Chain Sync with Rhodey',
        date: today,
        startTime: '16:30',
        endTime: '17:15',
        location: 'Encrypted Audio Link',
        attendees: ['James Rhodes'],
        notes: 'Confirm delivery schedule for titanium chassis components.',
        category: 'meeting',
      },
      {
        id: 'evt-4',
        title: 'Quarterly Security Audit',
        date: tomorrow,
        startTime: '09:30',
        endTime: '10:30',
        location: 'Boardroom A',
        attendees: ['Happy Hogan', 'Pepper Potts'],
        notes: 'Review zero-cloud vault encryption rotation and access logs.',
        category: 'deadline',
      },
    ],
    tasks: [
      {
        id: 'task-1',
        title: 'Prepare telemetry slide deck before Architecture Review',
        reason: 'Suggested from today’s 10:30 meeting with Pepper Potts & Bruce Banner',
        priority: 'high',
        dueTime: '10:00',
        completed: false,
        linkedEventId: 'evt-1',
      },
      {
        id: 'task-2',
        title: 'Confirm titanium shipment ETA with James Rhodes',
        reason: 'Agenda item detected in 16:30 Supply Chain Sync',
        priority: 'medium',
        dueTime: '16:00',
        completed: false,
        linkedEventId: 'evt-3',
      },
      {
        id: 'task-3',
        title: 'Rotate local AES-256 vault backup key',
        reason: 'Prep work for tomorrow’s 09:30 Quarterly Security Audit',
        priority: 'medium',
        dueTime: '18:00',
        completed: false,
        linkedEventId: 'evt-4',
      },
    ],
    apps: [
      {
        id: 'app-vscode',
        name: 'VS Code',
        category: 'Development',
        triggers: ['vs code', 'vscode', 'code editor', 'editor'],
        protocolUrl: 'vscode://',
        description: 'Open local workspace in Visual Studio Code',
        launchCount: 14,
      },
      {
        id: 'app-whatsapp',
        name: 'WhatsApp',
        category: 'Communication',
        triggers: ['whatsapp', 'whats app', 'messenger'],
        protocolUrl: 'https://web.whatsapp.com/',
        description: 'Open WhatsApp desktop or web relay',
        launchCount: 9,
      },
      {
        id: 'app-spotify',
        name: 'Spotify',
        category: 'Media',
        triggers: ['spotify', 'music', 'player'],
        protocolUrl: 'spotify:',
        description: 'Launch desktop audio streaming client',
        launchCount: 22,
      },
      {
        id: 'app-mail',
        name: 'Mail Client',
        category: 'Communication',
        triggers: ['mail', 'email', 'inbox'],
        protocolUrl: 'mailto:',
        description: 'Open default system email application',
        launchCount: 7,
      },
      {
        id: 'app-terminal',
        name: 'Terminal',
        category: 'Development',
        triggers: ['terminal', 'shell', 'console', 'bash'],
        protocolUrl: 'ssh://localhost',
        description: 'Trigger local command shell session',
        launchCount: 18,
      },
      {
        id: 'app-notes',
        name: 'Apple Notes / Obsidian',
        category: 'Productivity',
        triggers: ['notes', 'obsidian', 'notebook'],
        protocolUrl: 'obsidian://',
        description: 'Open encrypted local markdown knowledge base',
        launchCount: 11,
      },
    ],
    contacts: [
      {
        id: 'cnt-pepper',
        name: 'Pepper Potts',
        role: 'Chief Executive Officer',
        phone: '+14155550101',
        whatsapp: '14155550101',
        email: 'pepper@starkindustries.local',
        favorite: true,
        notes: 'Primary executive contact for board & operational approvals.',
      },
      {
        id: 'cnt-rhodey',
        name: 'James Rhodes',
        role: 'Operations & Logistics',
        phone: '+14155550142',
        whatsapp: '14155550142',
        email: 'rhodey@airforce.local',
        favorite: true,
        notes: 'Direct line for hardware procurement and perimeter security.',
      },
      {
        id: 'cnt-bruce',
        name: 'Bruce Banner',
        role: 'Lead Research Scientist',
        phone: '+14155550188',
        whatsapp: '14155550188',
        email: 'bruce@lab.local',
        favorite: false,
        notes: 'Collaborating on local inference & computational modeling.',
      },
      {
        id: 'cnt-happy',
        name: 'Happy Hogan',
        role: 'Head of Security',
        phone: '+14155550199',
        whatsapp: '14155550199',
        email: 'happy@security.local',
        favorite: false,
        notes: 'Facility access, dispatch, and travel logistics.',
      },
    ],
    messages: [
      {
        id: 'msg-1',
        contactId: 'cnt-pepper',
        contactName: 'Pepper Potts',
        channel: 'whatsapp',
        direction: 'inbound',
        body: 'Are we still on for the 10:30 architecture review in the lab?',
        timestamp: new Date(Date.now() - 3600000).toISOString(),
        status: 'delivered',
      },
      {
        id: 'msg-2',
        contactId: 'cnt-pepper',
        contactName: 'Pepper Potts',
        channel: 'whatsapp',
        direction: 'outbound',
        body: 'Confirmed. Telemetry deck is queued and local diagnostics are green.',
        timestamp: new Date(Date.now() - 3300000).toISOString(),
        status: 'sent',
        autonomous: true,
      },
    ],
    calls: [
      {
        id: 'call-1',
        contactId: 'cnt-rhodey',
        contactName: 'James Rhodes',
        phone: '+14155550142',
        timestamp: new Date(Date.now() - 7200000).toISOString(),
        durationSec: 284,
        status: 'completed',
      },
    ],
    emails: [
      {
        id: 'eml-1',
        to: 'pepper@starkindustries.local',
        toName: 'Pepper Potts',
        subject: 'Q4 Edge Compute & Privacy Architecture Brief',
        body: 'Hi Pepper,\n\nSharing the updated architecture summary ahead of our 10:30 review. All personal calendars, contacts, and home telemetry remain encrypted inside the local AES-256 vault with zero external cloud dependency.\n\nBest regards,\nTony',
        status: 'draft',
        updatedAt: new Date(Date.now() - 1800000).toISOString(),
      },
    ],
    snippets: [
      {
        id: 'snip-1',
        title: 'Pomodoro Focus HUD Widget',
        prompt: 'Create a minimalist dark focus timer with start, pause, and reset controls.',
        language: 'html',
        createdAt: new Date(Date.now() - 5400000).toISOString(),
        engine: 'Local Blueprint Engine',
        code: `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<style>
  body { margin: 0; background: #070B14; color: #E2E8F0; font-family: system-ui, sans-serif; display: grid; place-items: center; height: 100vh; }
  .panel { border: 1px solid rgba(6,182,212,0.35); background: #0D1526; border-radius: 14px; padding: 28px 36px; text-align: center; width: 280px; }
  .label { font-size: 12px; letter-spacing: 0.1em; color: #38BDF8; margin-bottom: 8px; }
  .timer { font-size: 48px; font-weight: 700; font-variant-numeric: tabular-nums; margin: 12px 0 20px; color: #F8FAFC; }
  .actions { display: flex; gap: 10px; justify-content: center; }
  button { background: #0891B2; color: white; border: none; border-radius: 8px; padding: 10px 16px; font-weight: 600; cursor: pointer; }
  button.secondary { background: #1E293B; color: #CBD5E1; }
</style>
</head>
<body>
  <div class="panel">
    <div class="label">DEEP WORK INTERVAL</div>
    <div id="clock" class="timer">25:00</div>
    <div class="actions">
      <button onclick="toggle()" id="btn">Start</button>
      <button class="secondary" onclick="reset()">Reset</button>
    </div>
  </div>
  <script>
    let seconds = 1500, timer = null;
    const render = () => {
      const m = String(Math.floor(seconds / 60)).padStart(2, '0');
      const s = String(seconds % 60).padStart(2, '0');
      document.getElementById('clock').textContent = m + ':' + s;
    };
    function toggle() {
      if (timer) { clearInterval(timer); timer = null; document.getElementById('btn').textContent = 'Start'; return; }
      document.getElementById('btn').textContent = 'Pause';
      timer = setInterval(() => { if (seconds > 0) { seconds--; render(); } }, 1000);
    }
    function reset() { clearInterval(timer); timer = null; seconds = 1500; document.getElementById('btn').textContent = 'Start'; render(); }
  </script>
</body>
</html>`,
      },
    ],
    commands: [
      {
        id: 'cmd-welcome',
        role: 'jarvis',
        text: 'Good evening. Holographic spatial workspace and AES-256 local vault are online. Use voice commands, hand gestures, or type a directive below.',
        timestamp: new Date().toISOString(),
        source: 'text',
        engineUsed: 'Local Encrypted Core',
      },
    ],
    routines: [
      {
        id: 'rtn-morning',
        name: 'Morning Briefing Protocol',
        triggerPhrase: 'good morning',
        description: 'Sets warm living room lighting, checks climate, opens Mail, and reads schedule summary.',
        runCount: 6,
        steps: [
          {
            id: 'rs-1',
            actionType: 'home_scene',
            label: 'Set Warm Morning Lighting',
            payload: { scene: 'evening' },
          },
          {
            id: 'rs-2',
            actionType: 'hologram_mode',
            label: 'Switch Hologram to Tactical Globe',
            payload: { mode: 'tactical_globe' },
          },
          {
            id: 'rs-3',
            actionType: 'speak',
            label: 'Read Daily Briefing',
            payload: { text: 'Good morning. Warm lighting active and schedule telemetry loaded.' },
          },
        ],
      },
      {
        id: 'rtn-deepwork',
        name: 'Deep Work Lockdown',
        triggerPhrase: 'deep work',
        description: 'Sets cool focus lighting, locks front perimeter, switches hologram to CAD Blueprint, and launches VS Code.',
        runCount: 11,
        steps: [
          {
            id: 'rs-4',
            actionType: 'home_scene',
            label: 'Apply Focus Lighting',
            payload: { scene: 'focus' },
          },
          {
            id: 'rs-5',
            actionType: 'home_scene',
            label: 'Lock Perimeter Doors',
            payload: { scene: 'lockdown' },
          },
          {
            id: 'rs-6',
            actionType: 'hologram_mode',
            label: 'Switch Hologram to CAD Blueprint',
            payload: { mode: 'blueprint_cad' },
          },
        ],
      },
      {
        id: 'rtn-depart',
        name: 'Departure Sequence',
        triggerPhrase: 'leaving home',
        description: 'Powers down interior lights & media, locks entryway perimeter, and dispatches ETA update.',
        runCount: 4,
        steps: [
          {
            id: 'rs-7',
            actionType: 'home_scene',
            label: 'Power Off Lighting & Audio',
            payload: { scene: 'all_off' },
          },
          {
            id: 'rs-8',
            actionType: 'home_scene',
            label: 'Secure Entryway Lock',
            payload: { scene: 'lockdown' },
          },
          {
            id: 'rs-9',
            actionType: 'whatsapp',
            label: 'Notify Pepper on WhatsApp',
            payload: { contactName: 'Pepper Potts', message: 'Heading out now. On my way to the lab.' },
          },
        ],
      },
    ],
    notes: [
      {
        id: 'note-1',
        title: 'Local Quantization Benchmark Notes',
        content: 'Llama 3.2 3B Q4_K_M achieved 48 tok/s locally with zero network egress. Keep temperature at 0.2 for deterministic tool JSON.',
        category: 'Engineering',
        pinned: true,
        updatedAt: new Date(Date.now() - 4200000).toISOString(),
      },
      {
        id: 'note-2',
        title: 'Mark Chassis Acoustic Calibration',
        content: 'Set workshop lighting to cool neutral before CAD inspection. Verify titanium delivery ETA with Rhodey during 16:30 sync.',
        category: 'Workshop',
        pinned: false,
        updatedAt: new Date(Date.now() - 9000000).toISOString(),
      },
    ],
    settings: {
      inferenceMode: 'local_browser',
      ollamaEndpoint: 'http://127.0.0.1:11434',
      ollamaModel: 'llama3.2',
      voiceEnabled: true,
      wakeWordEnabled: false,
      autonomousExecution: true,
      wakeWord: 'senorita',
      ownerName: 'Sir',
      hologramMode: 'arc_core',
      hologramPalette: 'cyan',
    },
  };
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function openVaultDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function readEncryptedRecord(): Promise<EncryptedPayload | null> {
  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.get(VAULT_RECORD_ID);
    req.onsuccess = () => resolve((req.result as EncryptedPayload) || null);
    req.onerror = () => reject(req.error);
  });
}

async function writeEncryptedRecord(payload: EncryptedPayload): Promise<void> {
  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const req = store.put(payload);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

export async function clearVaultStorage(): Promise<void> {
  const db = await openVaultDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const req = store.clear();
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
  localStorage.removeItem(KEY_MODE_STORAGE);
  localStorage.removeItem(DEVICE_KEY_STORAGE);
}

async function deriveAesKey(passphrase: string, salt: Uint8Array): Promise<CryptoKey> {
  const encoder = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(passphrase),
    { name: 'PBKDF2' },
    false,
    ['deriveKey']
  );

  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as unknown as BufferSource,
      iterations: 100000,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export function getOrCreateDevicePassphrase(): string {
  let secret = localStorage.getItem(DEVICE_KEY_STORAGE);
  if (!secret) {
    const random = new Uint8Array(32);
    crypto.getRandomValues(random);
    secret = bytesToBase64(random);
    localStorage.setItem(DEVICE_KEY_STORAGE, secret);
  }
  return secret;
}

export function isCustomPassphraseEnabled(): boolean {
  return localStorage.getItem(KEY_MODE_STORAGE) === 'custom';
}

export async function encryptAndSaveVault(
  data: JarvisVaultData,
  passphrase: string
): Promise<EncryptedPayload> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(passphrase, salt);
  const encoded = new TextEncoder().encode(JSON.stringify(data));
  const cipherBuffer = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as unknown as BufferSource },
    key,
    encoded
  );

  const payload: EncryptedPayload = {
    id: VAULT_RECORD_ID,
    iv: bytesToBase64(iv),
    salt: bytesToBase64(salt),
    ciphertext: bytesToBase64(new Uint8Array(cipherBuffer)),
    updatedAt: new Date().toISOString(),
    algorithm: 'AES-GCM-256',
    kdf: 'PBKDF2-SHA256',
  };

  await writeEncryptedRecord(payload);
  return payload;
}

export async function loadAndDecryptVault(
  passphrase: string
): Promise<{ data: JarvisVaultData; record: EncryptedPayload; isNew: boolean }> {
  const existing = await readEncryptedRecord();
  if (!existing) {
    const seed = createInitialVaultData();
    const record = await encryptAndSaveVault(seed, passphrase);
    return { data: seed, record, isNew: true };
  }

  const salt = base64ToBytes(existing.salt);
  const iv = base64ToBytes(existing.iv);
  const ciphertext = base64ToBytes(existing.ciphertext);
  const key = await deriveAesKey(passphrase, salt);

  const decryptedBuffer = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: iv as unknown as BufferSource },
    key,
    ciphertext as unknown as BufferSource
  );
  const decoded = new TextDecoder().decode(decryptedBuffer);
  const parsed = JSON.parse(decoded) as Partial<JarvisVaultData>;
  const defaults = createInitialVaultData();
  const hydrated: JarvisVaultData = {
    ...defaults,
    ...parsed,
    routines: parsed.routines ?? defaults.routines,
    notes: parsed.notes ?? defaults.notes,
    settings: {
      ...defaults.settings,
      ...(parsed.settings || {}),
      wakeWord:
        !parsed.settings?.wakeWord || parsed.settings.wakeWord === 'jarvis'
          ? 'senorita'
          : parsed.settings.wakeWord,
    },
  };
  return { data: hydrated, record: existing, isNew: false };
}

export async function setCustomVaultPassphrase(
  data: JarvisVaultData,
  newPassphrase: string
): Promise<EncryptedPayload> {
  localStorage.setItem(KEY_MODE_STORAGE, 'custom');
  localStorage.removeItem(DEVICE_KEY_STORAGE);
  return encryptAndSaveVault(data, newPassphrase);
}

export async function getVaultRecordMeta(): Promise<EncryptedPayload | null> {
  return readEncryptedRecord();
}
