/**
 * 生信工具、性能队列与跨模块联动网关（前后端隔离层 / Anti-Corruption Layer）。
 *
 * View 与 Update 层严禁直接调用 fetch、document.cookie、sessionStorage 或 localStorage；
 * 所有后端 HTTP 通信、CSRF 双提交、引擎与性能队列接口、偏好持久化与跨页面 handoff 均收敛于此模块。
 */

export interface BioToolsRequestSpec {
  path: string;
  method: 'GET' | 'POST';
  body: Record<string, unknown>;
  uploadField?: string;
  file?: File | null;
  expectBlob?: boolean;
}

export type BioToolsResponse =
  | { kind: 'json'; data: unknown; engine?: string }
  | { kind: 'image'; objectUrl: string; engine?: string };

export type BioQueuePriority = 'high' | 'normal' | 'low';
export type BioJobStatus = 'queued' | 'running' | 'completed' | 'failed' | 'canceled';

export interface BioQueueMetrics {
  workers: number;
  max_queue_size: number;
  queued: number;
  running: number;
  submitted: number;
  completed: number;
  failed: number;
  canceled: number;
  rejected: number;
  avg_elapsed_ms: number;
  p95_elapsed_ms: number;
}

export interface BioJobSnapshot {
  id: string;
  module: string;
  owner_id: string;
  priority: BioQueuePriority;
  status: BioJobStatus;
  created_at: string;
  started_at?: string;
  finished_at?: string;
  elapsed_ms?: number;
  error?: string;
  result?: unknown;
}

export interface BioToolsEngineStatus {
  engine: string;
  golang_online: boolean;
  native_modules: string[];
  info?: {
    engine?: string;
    go_version?: string;
    cpus?: number;
    max_workers?: number;
    zero_jvm?: boolean;
    capabilities?: string[];
  } | null;
  queue?: BioQueueMetrics | null;
}

export interface PlotHandoffPayload {
  title: string;
  chart: string;
  csv: string;
  newick: string;
}

const PLOT_HANDOFF_KEY = 'd509_plot_handoff';
const BIO_FAVORITES_KEY = 'd509_biotools_favorites';
const BIO_RECENT_KEY = 'd509_biotools_recent';

function readCsrfToken(): string {
  const hit = document.cookie.split('; ').find((c) => c.startsWith('labspace_csrf='));
  return hit ? decodeURIComponent(hit.split('=')[1] ?? '') : '';
}

function resolveEndpoint(path: string): string {
  const norm = path.startsWith('/') ? path : `/${path}`;
  return norm.startsWith('/api/biotools') ? norm : `/api/biotools${norm}`;
}

export async function fetchBioToolsEngineStatus(): Promise<BioToolsEngineStatus | null> {
  try {
    const res = await fetch('/api/biotools/engine', {
      method: 'GET',
      credentials: 'include',
    });
    if (!res.ok) return null;
    return (await res.json()) as BioToolsEngineStatus;
  } catch {
    return null;
  }
}

export async function invokeBioTool(spec: BioToolsRequestSpec): Promise<BioToolsResponse> {
  const target = resolveEndpoint(spec.path);

  if (spec.uploadField) {
    if (!spec.file) {
      throw new Error('请先选择文件');
    }
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(spec.body)) qs.set(k, String(v));
    const form = new FormData();
    form.append(spec.uploadField, spec.file);
    const res = await fetch(qs.toString() ? `${target}?${qs}` : target, {
      method: 'POST',
      credentials: 'include',
      headers: { 'X-CSRF-Token': readCsrfToken() },
      body: form,
    });
    const payload = await res.json().catch(() => ({ detail: `HTTP ${res.status}` }));
    if (!res.ok) throw new Error(payload?.detail || payload?.error || `请求失败（${res.status}）`);
    return { kind: 'json', data: payload, engine: res.headers.get('X-BioTools-Engine') ?? undefined };
  }

  if (spec.expectBlob) {
    const res = await fetch(`${target}?format=png`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': readCsrfToken() },
      body: JSON.stringify(spec.body),
    });
    if (!res.ok) {
      const payload = await res.json().catch(() => ({ detail: `HTTP ${res.status}` }));
      throw new Error(payload?.detail || payload?.error || `请求失败（${res.status}）`);
    }
    const blob = await res.blob();
    return {
      kind: 'image',
      objectUrl: URL.createObjectURL(blob),
      engine: res.headers.get('X-BioTools-Engine') ?? undefined,
    };
  }

  const query =
    spec.method === 'GET'
      ? new URLSearchParams(Object.entries(spec.body).map(([k, v]) => [k, String(v)])).toString()
      : '';
  const res = await fetch(query ? `${target}?${query}` : target, {
    method: spec.method,
    credentials: 'include',
    headers:
      spec.method === 'POST'
        ? { 'Content-Type': 'application/json', 'X-CSRF-Token': readCsrfToken() }
        : undefined,
    body: spec.method === 'POST' ? JSON.stringify(spec.body) : undefined,
  });
  const payload = await res.json().catch(() => ({ detail: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(payload?.detail || payload?.error || `请求失败（${res.status}）`);
  return { kind: 'json', data: payload, engine: res.headers.get('X-BioTools-Engine') ?? undefined };
}

export async function enqueueBioJob(
  modulePath: string,
  payload: Record<string, unknown>,
  priority: BioQueuePriority = 'normal',
): Promise<{ job: BioJobSnapshot; metrics: BioQueueMetrics }> {
  const res = await fetch('/api/biotools/jobs', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': readCsrfToken() },
    body: JSON.stringify({ module: modulePath, payload, priority }),
  });
  const data = await res.json().catch(() => ({ detail: `HTTP ${res.status}` }));
  if (!res.ok) {
    throw new Error(data?.detail || data?.error || `提交队列失败（${res.status}）`);
  }
  return {
    job: data.job as BioJobSnapshot,
    metrics: data.metrics as BioQueueMetrics,
  };
}

export async function fetchBioQueue(
  limit = 30,
): Promise<{ jobs: BioJobSnapshot[]; metrics: BioQueueMetrics | null }> {
  const res = await fetch(`/api/biotools/jobs?limit=${limit}`, {
    method: 'GET',
    credentials: 'include',
  });
  if (!res.ok) {
    return { jobs: [], metrics: null };
  }
  const data = await res.json().catch(() => ({}));
  return {
    jobs: Array.isArray(data?.jobs) ? (data.jobs as BioJobSnapshot[]) : [],
    metrics: (data?.metrics as BioQueueMetrics) ?? null,
  };
}

export async function fetchBioJob(jobId: string): Promise<BioJobSnapshot> {
  const res = await fetch(`/api/biotools/jobs/${encodeURIComponent(jobId)}`, {
    method: 'GET',
    credentials: 'include',
  });
  const data = await res.json().catch(() => ({ detail: `HTTP ${res.status}` }));
  if (!res.ok || !data?.job) {
    throw new Error(data?.detail || data?.error || `读取任务失败（${res.status}）`);
  }
  return data.job as BioJobSnapshot;
}

export async function cancelBioJob(
  jobId: string,
): Promise<{ job: BioJobSnapshot; metrics: BioQueueMetrics | null }> {
  const res = await fetch(`/api/biotools/jobs/${encodeURIComponent(jobId)}/cancel`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'X-CSRF-Token': readCsrfToken() },
  });
  const data = await res.json().catch(() => ({ detail: `HTTP ${res.status}` }));
  if (!res.ok || !data?.job) {
    throw new Error(data?.detail || data?.error || `取消任务失败（${res.status}）`);
  }
  return {
    job: data.job as BioJobSnapshot,
    metrics: (data.metrics as BioQueueMetrics) ?? null,
  };
}

export function loadBioFavorites(account=''): string[] {
  try {
    const raw = account?localStorage.getItem(BIO_FAVORITES_KEY+':'+encodeURIComponent(account)):null;
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr.filter((x): x is string => typeof x === 'string').slice(0, 12) : [];
  } catch {
    return [];
  }
}

export function saveBioFavorites(ids: string[],account=''): void {
  try {
    if(account)localStorage.setItem(BIO_FAVORITES_KEY+':'+encodeURIComponent(account), JSON.stringify(ids.slice(0, 12)));
  } catch {
    /* ignore storage error */
  }
}

export function loadBioRecent(account=''): string[] {
  try {
    const raw = account?localStorage.getItem(BIO_RECENT_KEY+':'+encodeURIComponent(account)):null;
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr.filter((x): x is string => typeof x === 'string').slice(0, 8) : [];
  } catch {
    return [];
  }
}

export function saveBioRecent(ids: string[],account=''): void {
  try {
    if(account)localStorage.setItem(BIO_RECENT_KEY+':'+encodeURIComponent(account), JSON.stringify(ids.slice(0, 8)));
  } catch {
    /* ignore storage error */
  }
}

export function triggerTextDownload(filename: string, content: string, mime = 'text/plain;charset=utf-8'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function savePlotHandoff(payload: PlotHandoffPayload): void {
  try {
    sessionStorage.setItem(PLOT_HANDOFF_KEY, JSON.stringify(payload));
  } catch {
    /* ignore storage quota error */
  }
}

export function consumePlotHandoff(): PlotHandoffPayload | null {
  try {
    const raw = sessionStorage.getItem(PLOT_HANDOFF_KEY);
    if (!raw) return null;
    sessionStorage.removeItem(PLOT_HANDOFF_KEY);
    const parsed = JSON.parse(raw) as Partial<PlotHandoffPayload>;
    const csv = typeof parsed.csv === 'string' ? parsed.csv : '';
    const newick = typeof parsed.newick === 'string' ? parsed.newick : '';
    if (!csv.trim() && !newick.trim()) return null;
    return {
      title: typeof parsed.title === 'string' ? parsed.title : '',
      chart: typeof parsed.chart === 'string' && parsed.chart ? parsed.chart : newick ? 'tree' : 'bar',
      csv,
      newick,
    };
  } catch {
    return null;
  }
}

export interface BioToolsHandoffPayload {
  fasta: string;
  sequence: string;
  label: string;
  toolId?: string;
}

export function consumeBioToolsHandoff(): BioToolsHandoffPayload | null {
  try {
    const raw = sessionStorage.getItem('d509_biotools_handoff');
    if (!raw) return null;
    sessionStorage.removeItem('d509_biotools_handoff');
    return JSON.parse(raw) as BioToolsHandoffPayload;
  } catch {
    return null;
  }
}
