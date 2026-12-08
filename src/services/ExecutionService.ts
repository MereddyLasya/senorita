import { authFetch } from './AuthClient';

export async function postToolJson<T>(url: string, body: Record<string, unknown>): Promise<T> {
  const res = await authFetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(typeof data?.error === 'string' ? data.error : `Tool request failed (${res.status})`);
  }
  return data as T;
}
