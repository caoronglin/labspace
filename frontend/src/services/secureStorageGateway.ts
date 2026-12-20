/**
 * 安全内容寻址存储（SHA-256 哈希去重 + AES-256-GCM 加密上传/下载 + GC）前端统一网关。
 * 所有 HTTP / CSRF / Blob 解密下载交互均收敛于本模块，保持页面层与组件层纯粹。
 */

export interface SecureFileRecord {
  id: string;
  owner: string;
  filename: string;
  content_type: string;
  sha256: string;
  blob_key: string;
  size_bytes: number;
  stored_bytes: number;
  encrypted: boolean;
  deduplicated: boolean;
  shared_with?: string[];
  created_at: string;
}

export interface SecureStorageStats {
  live_files: number;
  live_blobs: number;
  logical_bytes: number;
  physical_bytes: number;
  saved_bytes: number;
  dedup_ratio: number;
  swept_blobs?: number;
  swept_temp_files?: number;
  reclaimed_bytes?: number;
}

function readCsrfToken(): string {
  const m = document.cookie.match(/(?:^|;\s*)labspace_csrf=([^;]+)/);
  return m ? decodeURIComponent(m[1]) : '';
}

async function parseJsonOrThrow<T>(res: Response): Promise<T> {
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { detail: text };
  }
  if (!res.ok) {
    const detail =
      typeof data === 'object' && data !== null && 'detail' in data
        ? String((data as { detail: unknown }).detail)
        : `请求失败 (${res.status})`;
    throw new Error(detail);
  }
  return data as T;
}

/** 计算浏览器端文件的 SHA-256 十六进制摘要（WebCrypto 不可用时返回空字符串跳过预检）。 */
export async function computeFileSha256(file: File): Promise<string> {
  if (!globalThis.crypto?.subtle) return '';
  try {
    const buf = await file.arrayBuffer();
    const digest = await globalThis.crypto.subtle.digest('SHA-256', buf);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  } catch {
    return '';
  }
}

export async function listSecureFiles(): Promise<SecureFileRecord[]> {
  const res = await fetch('/api/storage/files', { credentials: 'include' });
  const data = await parseJsonOrThrow<{ items?: SecureFileRecord[] }>(res);
  return data.items ?? [];
}

export async function checkSecureDedup(
  sha256: string,
  encrypted = true,
): Promise<{ exists: boolean; ref_count?: number; stored_bytes?: number }> {
  const res = await fetch('/api/storage/dedup/check', {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      'X-CSRF-Token': readCsrfToken(),
    },
    body: JSON.stringify({ sha256, encrypted }),
  });
  return parseJsonOrThrow(res);
}

export async function uploadSecureFile(
  file: File,
  opts: { encrypted?: boolean; passphrase?: string; sharedWith?: string } = {},
): Promise<SecureFileRecord> {
  const form = new FormData();
  form.append('file', file);
  form.append('encrypted', String(opts.encrypted ?? true));
  if (opts.sharedWith?.trim()) {
    form.append('shared_with', opts.sharedWith.trim());
  }
  const headers: Record<string, string> = {
    'X-CSRF-Token': readCsrfToken(),
  };
  if (opts.passphrase) {
    headers['X-Encryption-Passphrase'] = opts.passphrase;
  }
  const res = await fetch('/api/storage/upload', {
    method: 'POST',
    credentials: 'include',
    headers,
    body: form,
  });
  return parseJsonOrThrow<SecureFileRecord>(res);
}

export async function downloadSecureFile(
  record: SecureFileRecord,
  passphrase = '',
): Promise<{ file: File; text: string | null; sha256: string }> {
  const headers: Record<string, string> = {};
  if (passphrase) {
    headers['X-Encryption-Passphrase'] = passphrase;
  }
  const res = await fetch(`/api/storage/download/${encodeURIComponent(record.id)}`, {
    method: 'GET',
    credentials: 'include',
    headers,
  });
  if (!res.ok) {
    const errText = await res.text();
    let detail = `解密下载失败 (${res.status})`;
    try {
      const parsed = JSON.parse(errText) as { detail?: string };
      if (parsed.detail) detail = parsed.detail;
    } catch {
      if (errText) detail = errText;
    }
    throw new Error(detail);
  }
  const blob = await res.blob();
  const file = new File([blob], record.filename, {
    type: record.content_type || 'application/octet-stream',
  });
  const isTextLike =
    record.content_type.startsWith('text/') ||
    /\.(fa|fasta|fna|faa|fq|fastq|gff|gff3|gtf|bed|vcf|csv|tsv|txt|tex|json|gb|gbk|nwk|newick)$/i.test(
      record.filename,
    );
  const text = isTextLike && blob.size <= 4 * 1024 * 1024 ? await blob.text() : null;
  return {
    file,
    text,
    sha256: res.headers.get('X-Content-SHA256') || record.sha256,
  };
}

export async function deleteSecureFile(fileId: string): Promise<void> {
  const res = await fetch(`/api/storage/files/${encodeURIComponent(fileId)}`, {
    method: 'DELETE',
    credentials: 'include',
    headers: { 'X-CSRF-Token': readCsrfToken() },
  });
  await parseJsonOrThrow(res);
}

export async function getSecureStorageStats(): Promise<SecureStorageStats> {
  const res = await fetch('/api/storage/stats', { credentials: 'include' });
  return parseJsonOrThrow<SecureStorageStats>(res);
}

export async function runSecureStorageGC(): Promise<SecureStorageStats> {
  const res = await fetch('/api/storage/gc', {
    method: 'POST',
    credentials: 'include',
    headers: { 'X-CSRF-Token': readCsrfToken() },
  });
  return parseJsonOrThrow<SecureStorageStats>(res);
}

export function triggerBlobDownload(file: File): void {
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
