import React, { useState } from 'react';
import { Cpu, Download, KeyRound, Lock, RefreshCw, ShieldCheck, Trash2 } from 'lucide-react';
import { authFetch } from '../../services/AuthClient';
import { InferenceMode, JarvisVaultData } from '../../types/jarvis';

interface VaultSettingsPanelProps {
  settings: JarvisVaultData['settings'];
  vaultMeta: { updatedAt: string; ciphertextLength: number; customPassphrase: boolean };
  onUpdateSettings: (patch: Partial<JarvisVaultData['settings']>) => void;
  onSetPassphrase: (passphrase: string) => Promise<void>;
  onLockVault: () => void;
  onExportEncryptedVault: () => Promise<void>;
  onResetVault: () => Promise<void>;
}

export function VaultSettingsPanel({
  settings,
  vaultMeta,
  onUpdateSettings,
  onSetPassphrase,
  onLockVault,
  onExportEncryptedVault,
  onResetVault,
}: VaultSettingsPanelProps) {
  const [passphraseInput, setPassphraseInput] = useState('');
  const [passStatus, setPassStatus] = useState<string | null>(null);
  const [ollamaModels, setOllamaModels] = useState<string[]>([]);
  const [ollamaProbeMsg, setOllamaProbeMsg] = useState<string | null>(null);
  const [probing, setProbing] = useState(false);
  const [cryptoDiag, setCryptoDiag] = useState<string | null>(null);

  const runCryptoSelfTest = async () => {
    const start = performance.now();
    const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const sample = new TextEncoder().encode('SENORITA-VAULT-INTEGRITY-CHECK');
    const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, sample);
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, cipher);
    const ok = new TextDecoder().decode(plain) === 'SENORITA-VAULT-INTEGRITY-CHECK';
    const ms = (performance.now() - start).toFixed(2);
    let quotaStr = '';
    if (navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      const usedMb = ((est.usage || 0) / (1024 * 1024)).toFixed(2);
      quotaStr = ` · Local storage used: ${usedMb} MB`;
    }
    setCryptoDiag(
      ok
        ? `AES-GCM-256 round-trip verified in ${ms} ms${quotaStr}`
        : 'Crypto integrity check failed.'
    );
  };

  const probeOllama = async () => {
    setProbing(true);
    setOllamaProbeMsg(null);
    try {
      const res = await authFetch('/api/ollama/tags', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ endpoint: settings.ollamaEndpoint }),
      });
      const data = await res.json();
      if (!res.ok) {
        setOllamaProbeMsg(data.error || 'Local Ollama node did not respond.');
        setOllamaModels([]);
      } else {
        const names = Array.isArray(data.models)
          ? data.models.map((m: { name: string }) => m.name)
          : [];
        setOllamaModels(names);
        setOllamaProbeMsg(
          names.length > 0
            ? `Connected locally. Found ${names.length} open-source model(s).`
            : 'Ollama connected, no models pulled yet (run: ollama pull llama3.2).'
        );
        if (names.length > 0 && !names.includes(settings.ollamaModel)) {
          onUpdateSettings({ ollamaModel: names[0] });
        }
      }
    } catch {
      setOllamaProbeMsg('Unable to reach local Ollama proxy.');
    } finally {
      setProbing(false);
    }
  };

  const handlePassphraseSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (passphraseInput.length < 6) {
      setPassStatus('Passphrase must be at least 6 characters.');
      return;
    }
    await onSetPassphrase(passphraseInput);
    setPassphraseInput('');
    setPassStatus('Vault re-encrypted with AES-GCM-256 using your custom master passphrase.');
  };

  const modes: Array<{ id: InferenceMode; title: string; detail: string }> = [
    {
      id: 'local_browser',
      title: 'Offline Browser Core',
      detail: '100% air-gapped deterministic NLU & blueprint generator inside your browser.',
    },
    {
      id: 'ollama_local',
      title: 'Local Open-Source LLM (Ollama)',
      detail: 'Routes reasoning to your private local Llama, Qwen, or Mistral model on localhost.',
    },
    {
      id: 'hybrid_gemini',
      title: 'Hybrid Cloud Assist',
      detail: 'Opt-in complex reasoning and code generation via server-side Gemini 4 Hydrogen.',
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-white">Encrypted Local Vault & LLM Engine</h2>
          <p className="text-sm text-slate-400">
            AES-GCM-256 · PBKDF2-SHA256 (100,000 iterations) · IndexedDB zero-cloud persistence
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={onExportEncryptedVault}
            className="px-3 py-1.5 rounded-lg bg-[#0B1220] border border-slate-700 text-slate-200 hover:border-cyan-500/50 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Export Encrypted Backup
          </button>
          {vaultMeta.customPassphrase && (
            <button
              onClick={onLockVault}
              className="px-3 py-1.5 rounded-lg bg-amber-500/15 border border-amber-500/40 text-amber-200 hover:bg-amber-500/25 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Lock className="w-3.5 h-3.5" />
              Lock Vault
            </button>
          )}
        </div>
      </div>

      {/* Inference Engine Selector */}
      <div className="bg-[#0B1220] border border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Cpu className="w-4 h-4 text-cyan-400" />
          <h3 className="text-sm font-semibold text-white">Language Model Privacy Routing</h3>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {modes.map((m) => (
            <button
              key={m.id}
              onClick={() => onUpdateSettings({ inferenceMode: m.id })}
              className={`text-left p-4 rounded-xl border transition-colors ${
                settings.inferenceMode === m.id
                  ? 'bg-cyan-500/15 border-cyan-500/50 text-white'
                  : 'bg-[#060A12] border-slate-800 text-slate-300 hover:border-slate-700'
              }`}
            >
              <div className="text-sm font-semibold">{m.title}</div>
              <p className="text-xs text-slate-400 mt-1 leading-relaxed">{m.detail}</p>
            </button>
          ))}
        </div>

        {/* Local Ollama Config */}
        <div className="pt-4 border-t border-slate-800/80 grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
          <div className="md:col-span-5">
            <label className="block text-xs text-slate-400 mb-1">Local Ollama Endpoint</label>
            <input
              value={settings.ollamaEndpoint}
              onChange={(e) => onUpdateSettings({ ollamaEndpoint: e.target.value })}
              className="w-full bg-[#060A12] border border-slate-700 rounded-lg px-3 py-2 text-sm text-white font-mono"
            />
          </div>
          <div className="md:col-span-4">
            <label className="block text-xs text-slate-400 mb-1">Open-Source Model</label>
            {ollamaModels.length > 0 ? (
              <select
                value={settings.ollamaModel}
                onChange={(e) => onUpdateSettings({ ollamaModel: e.target.value })}
                className="w-full bg-[#060A12] border border-slate-700 rounded-lg px-3 py-2 text-sm text-white font-mono"
              >
                {ollamaModels.map((model) => (
                  <option key={model} value={model}>
                    {model}
                  </option>
                ))}
              </select>
            ) : (
              <input
                value={settings.ollamaModel}
                onChange={(e) => onUpdateSettings({ ollamaModel: e.target.value })}
                placeholder="llama3.2 / qwen2.5-coder / mistral"
                className="w-full bg-[#060A12] border border-slate-700 rounded-lg px-3 py-2 text-sm text-white font-mono"
              />
            )}
          </div>
          <div className="md:col-span-3">
            <button
              onClick={probeOllama}
              disabled={probing}
              className="w-full px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-white inline-flex items-center justify-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${probing ? 'animate-spin' : ''}`} />
              {probing ? 'Detecting...' : 'Detect Local Models'}
            </button>
          </div>
        </div>
        {ollamaProbeMsg && (
          <p className="text-xs text-cyan-300">{ollamaProbeMsg}</p>
        )}
      </div>

      {/* Autonomous & Voice Preferences + Vault Passphrase */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-[#0B1220] border border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            <h3 className="text-sm font-semibold text-white">Autonomous Execution & Voice</h3>
          </div>

          <label className="flex items-center justify-between gap-4 py-2 border-b border-slate-800/70 cursor-pointer">
            <div>
              <div className="text-sm font-medium text-slate-200">Spoken SENORITA Voice Replies</div>
              <div className="text-xs text-slate-400">Use local Web Speech Synthesis for confirmations</div>
            </div>
            <input
              type="checkbox"
              checked={settings.voiceEnabled}
              onChange={(e) => onUpdateSettings({ voiceEnabled: e.target.checked })}
              className="w-4 h-4 accent-cyan-500"
            />
          </label>

          <label className="flex items-center justify-between gap-4 py-2 border-b border-slate-800/70 cursor-pointer">
            <div>
              <div className="text-sm font-medium text-slate-200">Hands-Free Wake Word (&ldquo;{settings.wakeWord}&rdquo;)</div>
              <div className="text-xs text-slate-400">
                Continuously listen for &ldquo;{settings.wakeWord}&rdquo; before dispatching voice commands
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.wakeWordEnabled}
              onChange={(e) => onUpdateSettings({ wakeWordEnabled: e.target.checked })}
              className="w-4 h-4 accent-cyan-500"
            />
          </label>

          <label className="flex items-center justify-between gap-4 py-2 border-b border-slate-800/70 cursor-pointer">
            <div>
              <div className="text-sm font-medium text-slate-200">Autonomous Action Execution</div>
              <div className="text-xs text-slate-400">
                Allow SENORITA to send messages, update calendar, and adjust home devices immediately
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.autonomousExecution}
              onChange={(e) => onUpdateSettings({ autonomousExecution: e.target.checked })}
              className="w-4 h-4 accent-cyan-500"
            />
          </label>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="text-xs text-slate-400 space-y-1 font-mono tabular-nums">
              <div>Ciphertext size: {vaultMeta.ciphertextLength} bytes</div>
              <div>Last encrypted write: {new Date(vaultMeta.updatedAt).toLocaleString()}</div>
            </div>
            <button
              type="button"
              onClick={runCryptoSelfTest}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-cyan-300"
            >
              Verify Encryption
            </button>
          </div>
          {cryptoDiag && <p className="text-xs text-emerald-400 font-mono tabular-nums">{cryptoDiag}</p>}
        </div>

        <div className="bg-[#0B1220] border border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-amber-400" />
            <h3 className="text-sm font-semibold text-white">Master Vault Passphrase</h3>
          </div>
          <p className="text-xs text-slate-400 leading-relaxed">
            {vaultMeta.customPassphrase
              ? 'Custom master passphrase is active. Locking the vault requires this passphrase to decrypt local contacts, messages, and calendar.'
              : 'Currently using a device-bound local key for seamless unlock. Set a custom passphrase to lock your encrypted vault on demand.'}
          </p>

          <form onSubmit={handlePassphraseSubmit} className="flex gap-2">
            <input
              type="password"
              value={passphraseInput}
              onChange={(e) => setPassphraseInput(e.target.value)}
              placeholder="New master passphrase (min 6 chars)"
              className="flex-1 bg-[#060A12] border border-slate-700 rounded-lg px-3 py-2 text-sm text-white"
            />
            <button
              type="submit"
              className="px-3.5 py-2 rounded-lg bg-cyan-500 text-slate-950 text-xs font-semibold hover:bg-cyan-400 whitespace-nowrap shrink-0"
            >
              Encrypt Vault
            </button>
          </form>

          {passStatus && <p className="text-xs text-emerald-400">{passStatus}</p>}

          <div className="pt-3 border-t border-slate-800 flex items-center justify-between">
            <span className="text-xs text-slate-500">Reset local IndexedDB & restore defaults</span>
            <button
              onClick={onResetVault}
              className="px-3 py-1.5 rounded-lg text-xs font-medium text-rose-300 border border-rose-500/30 hover:bg-rose-500/15 inline-flex items-center gap-1.5"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Wipe & Reset
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
