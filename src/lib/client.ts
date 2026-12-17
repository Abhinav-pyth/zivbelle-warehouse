'use client';

export class ClientApiError extends Error {
  status: number;
  code: string;
  details?: unknown;
  constructor(status: number, message: string, code = 'ERROR', details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/** JSON fetch helper for client components. Throws ClientApiError with the server message. */
export async function apiFetch<T = unknown>(url: string, options: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, ...init } = options;
  const headers = new Headers(init.headers);
  let body = init.body;
  if (json !== undefined) {
    headers.set('Content-Type', 'application/json');
    body = JSON.stringify(json);
  }
  const res = await fetch(url, { ...init, headers, body, credentials: 'same-origin' });
  const contentType = res.headers.get('content-type') ?? '';
  const data = contentType.includes('application/json') ? await res.json().catch(() => null) : await res.text().catch(() => '');
  if (!res.ok) {
    const obj = (data && typeof data === 'object' ? data : {}) as { error?: string; code?: string; details?: unknown };
    throw new ClientApiError(res.status, obj.error || (typeof data === 'string' && data ? data : `Request failed (${res.status}).`), obj.code || 'ERROR', obj.details);
  }
  return data as T;
}

export async function apiUpload<T = unknown>(url: string, file: File, field = 'file'): Promise<T> {
  const form = new FormData();
  form.append(field, file);
  return apiFetch<T>(url, { method: 'POST', body: form });
}

export async function downloadFrom(url: string, options: RequestInit & { json?: unknown } = {}, fallbackName = 'download') {
  const { json, ...init } = options;
  const headers = new Headers(init.headers);
  let body = init.body;
  if (json !== undefined) {
    headers.set('Content-Type', 'application/json');
    body = JSON.stringify(json);
  }
  const res = await fetch(url, { ...init, headers, body, credentials: 'same-origin' });
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw new ClientApiError(res.status, data?.error || `Download failed (${res.status}).`, data?.code || 'ERROR');
  }
  const blob = await res.blob();
  const disposition = res.headers.get('content-disposition') ?? '';
  const match = /filename="?([^";]+)"?/i.exec(disposition);
  const name = match?.[1] || fallbackName;
  const href = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = href;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(href);
}
