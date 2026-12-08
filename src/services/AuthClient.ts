export interface AuthUserProfile {
  id: string;
  email: string;
  displayName: string;
  role: 'admin' | 'operator';
  createdAt: string;
}

export interface AuthBootstrapStatus {
  initialized: boolean;
  userCount: number;
  authenticated: boolean;
  user: AuthUserProfile | null;
}

interface SessionMemoryState {
  token: string | null;
  csrfToken: string | null;
  user: AuthUserProfile | null;
}

// Held strictly in JS memory (never localStorage or sessionStorage)
const memorySession: SessionMemoryState = {
  token: null,
  csrfToken: null,
  user: null,
};

const listeners = new Set<() => void>();

function notifyListeners() {
  for (const cb of listeners) cb();
}

export function subscribeAuthState(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getAuthSnapshot(): SessionMemoryState {
  return { ...memorySession };
}

export function setAuthSession(payload: {
  token: string;
  csrfToken: string;
  user: AuthUserProfile;
}): void {
  memorySession.token = payload.token;
  memorySession.csrfToken = payload.csrfToken;
  memorySession.user = payload.user;
  notifyListeners();
}

export function clearAuthSession(): void {
  memorySession.token = null;
  memorySession.csrfToken = null;
  memorySession.user = null;
  notifyListeners();
}

export async function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers || {});
  if (memorySession.token) {
    headers.set('Authorization', `Bearer ${memorySession.token}`);
  }
  const method = (init.method || 'GET').toUpperCase();
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) && memorySession.csrfToken) {
    headers.set('X-Senorita-CSRF', memorySession.csrfToken);
  }
  const res = await fetch(input, { ...init, headers });
  if (res.status === 401 && memorySession.token) {
    clearAuthSession();
  }
  return res;
}

export async function fetchAuthStatus(): Promise<AuthBootstrapStatus> {
  const res = await authFetch('/api/auth/status');
  if (!res.ok) {
    throw new Error('Unable to query authentication status');
  }
  return (await res.json()) as AuthBootstrapStatus;
}

export async function submitInitialAdminSetup(params: {
  email: string;
  displayName?: string;
  password: string;
}): Promise<AuthUserProfile> {
  const res = await fetch('/api/auth/setup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Admin setup failed.');
  }
  setAuthSession(data);
  return data.user as AuthUserProfile;
}

export async function submitRegisterOperator(params: {
  email: string;
  displayName?: string;
  password: string;
}): Promise<AuthUserProfile> {
  const res = await fetch('/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Registration failed.');
  }
  setAuthSession(data);
  return data.user as AuthUserProfile;
}

export async function submitLogin(params: {
  email: string;
  password: string;
}): Promise<AuthUserProfile> {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Login failed.');
  }
  setAuthSession(data);
  return data.user as AuthUserProfile;
}

export async function performLogout(): Promise<void> {
  if (memorySession.token) {
    await authFetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
  }
  clearAuthSession();
}
