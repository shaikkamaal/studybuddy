// Thin typed wrapper around fetch. Two auth transports are supported:
//   1. Authorization: Bearer <supabase access token>  (when Supabase is configured)
//   2. First-party sb_token httpOnly cookie           (legacy fallback)
// The Supabase access token is attached automatically — it is read from the
// client's stored session, never from localStorage directly in our code.
import { supabase } from './supabase';

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) {
    super(message);
    this.name = 'ApiError';
  }
}

async function authHeaders(): Promise<Record<string, string>> {
  if (!supabase) return {};
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function api<T>(path: string, options: { method?: string; body?: unknown; formData?: FormData } = {}): Promise<T> {
  const { method = 'GET', body, formData } = options;
  const headers: Record<string, string> = { ...(await authHeaders()) };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`/api${path}`, {
    method,
    credentials: 'same-origin',
    headers: Object.keys(headers).length ? headers : undefined,
    body: formData ?? (body !== undefined ? JSON.stringify(body) : undefined),
  });
  let data: unknown = null;
  try { data = await res.json(); } catch { /* non-JSON (shouldn't happen) */ }
  if (!res.ok) {
    const err = (data as { error?: { code?: string; message?: string } })?.error;
    throw new ApiError(res.status, err?.code || 'ERROR', err?.message || `Request failed (${res.status})`, data);
  }
  return data as T;
}

export default api;
