import { LocalAIProviderState } from '../types/agent';
import { authFetch } from './AuthClient';

export async function fetchLocalAIProviderStatus(
  endpoint = 'http://127.0.0.1:11434'
): Promise<LocalAIProviderState> {
  const res = await authFetch(`/api/ai/provider/status?endpoint=${encodeURIComponent(endpoint)}`);
  if (!res.ok) {
    throw new Error(`Provider probe failed (${res.status})`);
  }
  return (await res.json()) as LocalAIProviderState;
}

export async function verifyOllamaModelAvailable(
  endpoint: string,
  model: string
): Promise<boolean> {
  const res = await authFetch('/api/ai/provider/check-model', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ endpoint, model }),
  });
  if (!res.ok) return false;
  const data = (await res.json()) as { available?: boolean };
  return Boolean(data.available);
}
