// Thin typed wrapper around fetch. Cookies are first-party (same origin), so no
// tokens are ever stored in localStorage.
export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) {
    super(message);
    this.name = 'ApiError';
  }
}

async function api<T>(path: string, options: { method?: string; body?: unknown; formData?: FormData } = {}): Promise<T> {
  const { method = 'GET', body, formData } = options;
  const res = await fetch(`/api${path}`, {
    method,
    credentials: 'same-origin',
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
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
