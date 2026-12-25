'use client';
import { useAuth } from './auth-store';

export class ApiError extends Error {
  constructor(public status: number, message: string, public code?: string, public details?: unknown) { super(message); }
}

export interface Meta { page: number; limit: number; total: number; pages: number; unread?: number }
export interface ApiResult<T> { data: T; meta?: Meta }

export type Query = Record<string, string | number | boolean | undefined | null>;
interface Options { method?: string; body?: unknown; query?: Query; signal?: AbortSignal; form?: FormData }

let refreshing: Promise<string | null> | null = null;

/** Exchanges the httpOnly refresh cookie for a new access token. Concurrent callers share one request. */
export function refreshToken(): Promise<string | null> {
  refreshing ??= fetch('/api/auth/refresh', { method: 'POST', credentials: 'include' })
    .then(async (r) => (r.ok ? ((await r.json()).data.accessToken as string) : null))
    .catch(() => null)
    .then((t) => { useAuth.getState().setToken(t); return t; })
    .finally(() => { setTimeout(() => { refreshing = null; }, 0); });
  return refreshing;
}

export function buildUrl(path: string, query?: Query) {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(query ?? {})) if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
  const s = qs.toString();
  return `/api${path}${s ? `?${s}` : ''}`;
}

async function request<T>(path: string, o: Options, retry = true): Promise<ApiResult<T>> {
  const { token, branchId } = useAuth.getState();
  const headers: Record<string, string> = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (branchId) headers['x-branch-id'] = branchId;
  if (o.body !== undefined) headers['content-type'] = 'application/json';
  const res = await fetch(buildUrl(path, o.query), {
    method: o.method ?? 'GET', headers, credentials: 'include', signal: o.signal,
    body: o.form ?? (o.body !== undefined ? JSON.stringify(o.body) : undefined),
  });
  if (res.status === 401 && retry && !path.startsWith('/auth/login')) {
    const t = await refreshToken();
    if (t) return request<T>(path, o, false);
    useAuth.getState().clear();
    if (typeof window !== 'undefined' && !location.pathname.startsWith('/login')) location.href = `/login?next=${encodeURIComponent(location.pathname)}`;
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.success === false) {
    throw new ApiError(res.status, json.error?.message ?? res.statusText ?? 'Request failed', json.error?.code, json.error?.details);
  }
  return json as ApiResult<T>;
}

export const api = {
  get: <T,>(path: string, query?: Query, signal?: AbortSignal) => request<T>(path, { query, signal }),
  post: <T,>(path: string, body?: unknown) => request<T>(path, { method: 'POST', body: body ?? {} }),
  patch: <T,>(path: string, body?: unknown) => request<T>(path, { method: 'PATCH', body }),
  put: <T,>(path: string, body?: unknown) => request<T>(path, { method: 'PUT', body }),
  del: <T,>(path: string) => request<T>(path, { method: 'DELETE' }),
  upload: <T,>(file: File) => { const f = new FormData(); f.append('file', file); return request<T>('/uploads', { method: 'POST', form: f }); },
};

/** Downloads a binary endpoint (PDF/XLSX/CSV) with auth headers. */
export async function download(path: string, query?: Query, open = false) {
  const { token, branchId } = useAuth.getState();
  const res = await fetch(buildUrl(path, query), { headers: { authorization: `Bearer ${token}`, ...(branchId ? { 'x-branch-id': branchId } : {}) }, credentials: 'include' });
  if (!res.ok) { const j = await res.json().catch(() => ({})); throw new ApiError(res.status, j.error?.message ?? 'Download failed'); }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  if (open) { window.open(url, '_blank'); return; }
  const name = res.headers.get('content-disposition')?.match(/filename="(.+)"/)?.[1] ?? 'download';
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export const errorMessage = (e: unknown) => (e instanceof ApiError ? e.message : e instanceof Error ? e.message : 'Something went wrong');
