/**
 * PDF 工具箱前后端隔离网关（Anti-Corruption Layer）。
 * 统一调用门户原生 /api/pdf-native/* 接口并携带双提交 CSRF 令牌，彻底摆脱重型外部 Stirling 容器。
 */

function readCsrfToken(): string {
  const hit = document.cookie.split('; ').find((c) => c.startsWith('labspace_csrf='));
  return hit ? decodeURIComponent(hit.split('=')[1] ?? '') : '';
}

export async function fetchIncomingPdfFile(id: string, name: string): Promise<File> {
  const res = await fetch(`/api/files/${encodeURIComponent(id)}/download`, {
    credentials: 'include',
  });
  if (!res.ok) throw new Error('取回文件失败');
  const blob = await res.blob();
  return new File([blob], name || 'document.pdf', {
    type: blob.type || 'application/pdf',
  });
}

export async function runNativePdfOp(
  endpointPath: string,
  files: File[],
  fields: Record<string, string>,
): Promise<{ url: string; zip: boolean }> {
  const form = new FormData();
  for (const f of files) {
    form.append('fileInput', f);
  }
  for (const [k, v] of Object.entries(fields)) {
    form.append(k, v);
  }

  const res = await fetch(`/api/pdf-native${endpointPath}`, {
    method: 'POST',
    body: form,
    credentials: 'include',
    headers: { 'X-CSRF-Token': readCsrfToken() },
  });
  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const body = await res.json();
      detail = body?.detail ?? body?.message ?? body?.title ?? detail;
    } catch {
      /* 非 JSON 错误体 */
    }
    throw new Error(detail);
  }
  const blob = await res.blob();
  return { url: URL.createObjectURL(blob), zip: blob.type.includes('zip') };
}
