import { spawnSync } from 'node:child_process';

export interface OllamaModelInfo {
  name: string;
  sizeBytes: number;
  parameterSize?: string;
  quantization?: string;
  modifiedAt?: string;
}

export interface LocalAIProviderStatus {
  ollamaInstalled: boolean;
  ollamaRunning: boolean;
  endpoint: string;
  models: OllamaModelInfo[];
  recommendedModel: string | null;
  hardwareNote: string;
  installInstructions: string[];
  activeFallback: string;
}

export function isAllowedLocalOllamaUrl(rawUrl: string): boolean {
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

export async function detectLocalAIProvider(endpoint = 'http://127.0.0.1:11434'): Promise<LocalAIProviderStatus> {
  const safeEndpoint = isAllowedLocalOllamaUrl(endpoint) ? endpoint.replace(/\/$/, '') : 'http://127.0.0.1:11434';

  const whichRes = spawnSync('which', ['ollama'], { encoding: 'utf8', timeout: 2000, shell: false });
  const ollamaInstalled = whichRes.status === 0 && Boolean(whichRes.stdout?.trim());

  let ollamaRunning = false;
  let models: OllamaModelInfo[] = [];

  try {
    const upstream = await fetch(`${safeEndpoint}/api/tags`, {
      signal: AbortSignal.timeout(2500),
    });
    if (upstream.ok) {
      ollamaRunning = true;
      const json = (await upstream.json()) as {
        models?: Array<{
          name: string;
          size?: number;
          modified_at?: string;
          details?: { parameter_size?: string; quantization_level?: string };
        }>;
      };
      models = (json.models || []).map((m) => ({
        name: m.name,
        sizeBytes: m.size || 0,
        parameterSize: m.details?.parameter_size,
        quantization: m.details?.quantization_level,
        modifiedAt: m.modified_at,
      }));
    }
  } catch {
    ollamaRunning = false;
  }

  const recommendedModel =
    models.find((m) => /qwen2\.5|llama3\.2|llama3\.1|mistral/i.test(m.name))?.name ||
    models[0]?.name ||
    null;

  return {
    ollamaInstalled,
    ollamaRunning,
    endpoint: safeEndpoint,
    models,
    recommendedModel,
    hardwareNote: ollamaRunning
      ? 'Local Ollama daemon detected. Reasoning quality depends on local RAM/VRAM and quantization (4-bit 3B–8B models run fastest).'
      : 'No local Ollama daemon is currently listening on localhost:11434. Senorita will execute using its deterministic Local Autonomous Engine & open-source tool runners (zero paid API keys required).',
    installInstructions: [
      'Install Ollama locally: curl -fsSL https://ollama.com/install.sh | sh',
      'Start local daemon: ollama serve',
      'Pull a lightweight open-source model: ollama pull llama3.2 (or ollama pull qwen2.5-coder:7b)',
      'Click "Refresh Provider" in Senorita to verify connection and select your model.',
    ],
    activeFallback: 'Deterministic Local Agent Core + Direct Open-Source Tool Runners',
  };
}

export async function checkOllamaModelAvailable(endpoint: string, model: string): Promise<boolean> {
  const status = await detectLocalAIProvider(endpoint);
  if (!status.ollamaRunning) return false;
  return status.models.some((m) => m.name === model || m.name.startsWith(`${model}:`));
}

export async function generateWithLocalOllama(
  endpoint: string,
  model: string,
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
  options?: { temperature?: number; timeoutMs?: number }
): Promise<string> {
  if (!isAllowedLocalOllamaUrl(endpoint)) {
    throw new Error('Only local Ollama endpoints (localhost or 127.0.0.1) are permitted.');
  }
  const target = `${endpoint.replace(/\/$/, '')}/api/chat`;
  const upstream = await fetch(target, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      messages,
      stream: false,
      options: { temperature: options?.temperature ?? 0.2 },
    }),
    signal: AbortSignal.timeout(options?.timeoutMs ?? 25000),
  });
  if (!upstream.ok) {
    const errText = await upstream.text();
    throw new Error(`Ollama error (${upstream.status}): ${errText.slice(0, 200)}`);
  }
  const json = (await upstream.json()) as { message?: { content?: string } };
  return json.message?.content || '';
}
