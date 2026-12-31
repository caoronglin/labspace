import { readCookie } from './api-http';
import type { SshAuditEntry, SshConnection, SshConnectionInput, SshFileEntry, SshSession } from './ssh-types';

/** 从任意后端错误形状里提取可读文案，绝不把对象 String() 成 [object Object]。 */
function readableError(value: unknown, depth = 0): string {
  if (depth > 3 || value == null) return '';
  if (typeof value === 'string') return value.trim();
  if (value instanceof Error) return value.message.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) {
    for (const item of value) {
      const text = readableError(item, depth + 1);
      if (text) return text;
    }
    return '';
  }
  if (typeof value === 'object') {
    const rec = value as Record<string, unknown>;
    for (const key of ['message', 'detail', 'error', 'reason', 'msg', 'title']) {
      const text = readableError(rec[key], depth + 1);
      if (text) return text;
    }
    if (typeof rec.code === 'string' && rec.code.trim()) return rec.code.trim();
    try {
      const json = JSON.stringify(value);
      return json && json !== '{}' ? json : '';
    } catch {
      return '';
    }
  }
  return '';
}

export class SshApiError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly payload: Record<string, unknown>;

  constructor(status: number, payload: Record<string, unknown>) {
    const detail = payload.detail;
    const detailRecord = typeof detail === 'object' && detail !== null
      ? detail as Record<string, unknown>
      : undefined;
    const extracted =
      readableError(detail) ||
      readableError(payload.message) ||
      readableError(payload.error) ||
      readableError(payload);
    super(extracted || `SSH 网关错误 ${status}`);
    this.name = 'SshApiError';
    this.status = status;
    const payloadCode = typeof payload.code === 'string' ? payload.code : undefined;
    const detailCode = typeof detailRecord?.code === 'string' ? detailRecord.code : undefined;
    this.code = payloadCode ?? detailCode;
    this.payload = payload;
  }
}

async function sshRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const csrf = readCookie('labspace_csrf');
  const isForm = typeof FormData !== 'undefined' && init.body instanceof FormData;
  const headers = {
    ...(init.body && !isForm ? { 'Content-Type': 'application/json' } : {}),
    ...(init.headers as Record<string, string> | undefined),
    ...(csrf && init.method && init.method !== 'GET' ? { 'X-CSRF-Token': csrf } : {}),
  };
  let response: Response;
  try {
    response = await fetch(path, { credentials: 'include', ...init, headers });
  } catch (err) {
    throw new SshApiError(0, { detail: err instanceof Error ? `网络异常：${err.message}` : '网络异常，请稍后重试' });
  }
  if (!response.ok) {
    let payload: Record<string, unknown> = {};
    try { payload = await response.json() as Record<string, unknown>; } catch { /* ignore */ }
    if (response.status === 401 && !window.location.pathname.startsWith('/login')) {
      window.location.assign(`/login?back=${encodeURIComponent(window.location.pathname)}`);
    }
    throw new SshApiError(response.status, payload);
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

async function sshBlob(path: string): Promise<Blob> {
  const response = await fetch(path, { credentials: 'include' });
  if (!response.ok) throw new SshApiError(response.status, { detail: `下载失败 ${response.status}` });
  return response.blob();
}

export const sshApi = {
  slurm:(sessionId:string)=>sshRequest<import("./ssh-types").SlurmSnapshot>(`/ssh-api/api/sessions/${encodeURIComponent(sessionId)}/slurm`),
  connections: () => sshRequest<{ connections: SshConnection[] }>('/ssh-api/api/connections'),
  saveConnection: (body: SshConnectionInput) => sshRequest<{ connection: SshConnection }>('/ssh-api/api/connections', { method: 'POST', body: JSON.stringify(body) }),
  deleteConnection: (id: string) => sshRequest<{ ok: boolean }>(`/ssh-api/api/connections/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  sessions: () => sshRequest<{ sessions: SshSession[]; limits: { perUser: number; global: number } }>('/ssh-api/api/sessions'),
  createSession: (connectionId: string, cols = 120, rows = 30) => sshRequest<{ session: SshSession }>('/ssh-api/api/sessions', { method: 'POST', body: JSON.stringify({ connection_id: connectionId, cols, rows }) }),
  stopSession: (id: string) => sshRequest<{ ok: boolean }>(`/ssh-api/api/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  confirmHostKey: (host: string, port: number, keyType: string, fingerprint: string) => sshRequest<{ ok: boolean }>('/ssh-api/api/host-keys/confirm', { method: 'POST', body: JSON.stringify({ host, port, key_type: keyType, fingerprint }) }),
  listFiles: (sessionId: string, path: string) => sshRequest<{ path: string; entries: SshFileEntry[] }>(`/ssh-api/api/sessions/${encodeURIComponent(sessionId)}/files?path=${encodeURIComponent(path)}`),
  previewFile: (sessionId: string, path: string) => sshRequest<{ path: string; text: string; truncated: boolean }>(`/ssh-api/api/sessions/${encodeURIComponent(sessionId)}/files/content?path=${encodeURIComponent(path)}`),
  downloadFile: (sessionId: string, path: string) => sshBlob(`/ssh-api/api/sessions/${encodeURIComponent(sessionId)}/files/download?path=${encodeURIComponent(path)}`),
  uploadFile: (sessionId: string, path: string, file: File) => {
    const form = new FormData();
    form.append('file', file);
    return sshRequest<{ ok: boolean; path: string; size: number }>(`/ssh-api/api/sessions/${encodeURIComponent(sessionId)}/files/upload?path=${encodeURIComponent(path)}`, { method: 'POST', body: form });
  },
  mkdir: (sessionId: string, path: string) => sshRequest<{ ok: boolean }>(`/ssh-api/api/sessions/${encodeURIComponent(sessionId)}/files/mkdir`, { method: 'POST', body: JSON.stringify({ path }) }),
  rename: (sessionId: string, path: string, newPath: string) => sshRequest<{ ok: boolean }>(`/ssh-api/api/sessions/${encodeURIComponent(sessionId)}/files/rename`, { method: 'POST', body: JSON.stringify({ path, new_path: newPath }) }),
  deleteFile: (sessionId: string, path: string) => sshRequest<{ ok: boolean }>(`/ssh-api/api/sessions/${encodeURIComponent(sessionId)}/files?path=${encodeURIComponent(path)}`, { method: 'DELETE' }),
  audit: () => sshRequest<{ entries: SshAuditEntry[] }>('/ssh-api/api/audit'),
};
