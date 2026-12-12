import supabase from './supabase';

export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

type Options = {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  params?: Record<string, string | number | boolean | undefined | null>;
  auth?: boolean;
  signal?: AbortSignal;
  timeoutMs?: number;
};

/* getSession() hits storage/locks on every call; cache the token for its
 * lifetime (with a safety margin) and refresh once instead of per-request. */
let tokenCache: { token: string; expiresAt: number } | null = null;
let tokenInflight: Promise<string | null> | null = null;

async function getToken(): Promise<string | null> {
  const now = Math.floor(Date.now() / 1000);
  if (tokenCache && tokenCache.expiresAt > now + 30) return tokenCache.token;
  if (!tokenInflight) {
    tokenInflight = (async () => {
      const { data } = await supabase.auth.getSession();
      const session = data.session;
      tokenCache = session
        ? { token: session.access_token, expiresAt: session.expires_at ?? now + 3600 }
        : null;
      return tokenCache?.token ?? null;
    })().finally(() => {
      tokenInflight = null;
    });
  }
  return tokenInflight;
}

export function invalidateTokenCache() {
  tokenCache = null;
}

export async function api<T = unknown>(path: string, options: Options = {}): Promise<T> {
  const { method = 'GET', body, params, auth = true, signal, timeoutMs = 30000 } = options;
  const url = new URL(path, window.location.origin);
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
    }
  }

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (auth) {
    const token = await getToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }

  const ctl = new AbortController();
  const onAbort = () => ctl.abort(signal?.reason);
  if (signal) {
    if (signal.aborted) ctl.abort(signal.reason);
    else signal.addEventListener('abort', onAbort, { once: true });
  }
  const timer = timeoutMs > 0 ? setTimeout(() => ctl.abort(new Error('Request timed out')), timeoutMs) : undefined;

  let res: Response;
  try {
    res = await fetch(url.toString(), {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: ctl.signal,
    });
  } finally {
    if (timer) clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onAbort);
  }

  if (res.status === 401) invalidateTokenCache();

  let payload: any = null;
  if (res.status !== 204) {
    try {
      payload = await res.json();
    } catch {
      payload = null;
    }
    if (payload === null && !res.ok) {
      payload = { error: `Request failed with status ${res.status}` };
    }
  }

  if (!res.ok) {
    const message =
      (payload && (payload.error || payload.message)) || `Request failed with status ${res.status}`;
    throw new ApiError(message, res.status, payload?.code);
  }
  return payload as T;
}

export const apiGet = <T,>(path: string, params?: Options['params']) => api<T>(path, { params });
export const apiPost = <T,>(path: string, body: unknown) => api<T>(path, { method: 'POST', body });
export const apiPut = <T,>(path: string, body: unknown) => api<T>(path, { method: 'PUT', body });
export const apiDelete = <T,>(path: string, body: unknown) => api<T>(path, { method: 'DELETE', body });
