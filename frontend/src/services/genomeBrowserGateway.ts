import { request } from './api-http';
import { openGlobalAgentCopilot } from '../utils/agentPageContext';
/**
 * 基因组与 SNP-index 浏览器前端网关（MVU 隔离层）
 * 所有 HTTP / CSRF / 浏览器下载与跨模块跳转副作用均收拢于此。
 */

function getCsrfToken(): string {
  const m = document.cookie.match(/(?:^|;\s*)labspace_csrf=([^;]+)/);
  return m ? decodeURIComponent(m[1]) : '';
}

export interface DemoSummary {
  id: string;
  name: string;
  tool: string;
  description: string;
  defaultChrom: string;
}

export interface DemoDetail extends DemoSummary {
  snpIndexText: string;
  gff3Text: string;
}

export interface SnpVariant {
  chrom: string;
  pos: number;
  variant: string;
  ref: string;
  alt: string;
  depth: number;
  bulk1Depth: number;
  bulk2Depth: number;
  snpIndex: number;
  bulk1Idx: number;
  bulk2Idx: number;
  delta: number;
  p99: number;
  p95: number;
  impact: 'HIGH' | 'MODERATE' | 'LOW' | 'MODIFIER' | string;
  gene: string;
  effect: string;
  hgvs: string;
}

export interface SlidingWindowPoint {
  chrom: string;
  start: number;
  end: number;
  mid: number;
  n: number;
  meanIndex: number;
  meanBulk1: number;
  meanBulk2: number;
  p95: number;
  p99: number;
  sig95: boolean;
  sig99: boolean;
}

export interface CandidateRegion {
  id: string;
  chrom: string;
  start: number;
  end: number;
  peakPos: number;
  peakValue: number;
  sigLevel: 'p99' | 'p95' | string;
  windowCount: number;
  variantCount: number;
  highImpactCount: number;
  moderateImpactCount: number;
  candidateGenes: string[];
}

export interface ChromStat {
  chrom: string;
  length: number;
  variantCount: number;
  windowCount: number;
  peakIndex: number;
  peakPos: number;
  hasSig95: boolean;
  hasSig99: boolean;
}

export interface DepthBin {
  range: string;
  min: number;
  max: number;
  count: number;
}

export interface SnpIndexAnalysisResult {
  tool: string;
  twoSided: boolean;
  totalRawVariants: number;
  filteredVariants: number;
  chroms: string[];
  chromStats: ChromStat[];
  windows: SlidingWindowPoint[];
  candidates: CandidateRegion[];
  variants: SnpVariant[];
  depthHistogram: DepthBin[];
  params: {
    windowKb: number;
    stepKb: number;
    minDepth: number;
    maxDepth: number;
    includeIndels: boolean;
  };
}

export interface GenomeFeature {
  id: string;
  name: string;
  type: string;
  chrom: string;
  start: number;
  end: number;
  strand: string;
  source?: string;
  product?: string;
  impact?: string;
  gene?: string;
  score?: number;
  lane: number;
  exons: [number, number][];
  cds: [number, number][];
}

export interface TrackParseResult {
  format: string;
  trackKind?: 'feature' | 'signal';
  filename?: string;
  totalParsed: number;
  totalMatched: number;
  chroms: string[];
  chromLengths: Record<string, number>;
  laneCounts: Record<string, number>;
  signalStats?: { min: number; max: number } | null;
  features: GenomeFeature[];
}


export interface ReferenceFastaInfo {
  refId: string;
  filename: string;
  totalBases: number;
  contigs: Array<{ name: string; length: number }>;
}

export interface ExtractedSequenceResult {
  chrom: string;
  start: number;
  end: number;
  strand: '+' | '-' | string;
  length: number;
  gcPercent: number;
  atPercent: number;
  nCount: number;
  fastaHeader: string;
  sequence: string;
  fastaText: string;
}

export interface BioToolsHandoffPayload {
  fasta: string;
  sequence: string;
  label: string;
  toolId?: string;
}

async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((init?.headers as Record<string, string>) || {}),
  };
  if (init?.method && init.method !== 'GET') {
    const csrf = getCsrfToken();
    if (csrf) headers['X-CSRF-Token'] = csrf;
  }
  const resp = await fetch(url, { credentials: 'include', ...init, headers });
  if (!resp.ok) {
    let msg = `HTTP ${resp.status}`;
    try {
      const body = await resp.json();
      if (body?.detail) msg = String(body.detail);
    } catch {
      // ignore non-JSON error
    }
    throw new Error(msg);
  }
  return resp.json() as Promise<T>;
}

export type NativeReferenceMeta = {name:string;version:string;contigs:{name:string;length:number}[];totalBases:number;maxWindow:number};
export type NativeReferenceWindow = {contig:string;start:number;end:number;sequence:string;version:string};
export const genomeBrowserGateway = {
  nativeReference(id:string,signal?:AbortSignal) {return request<NativeReferenceMeta>(`/api/files/${encodeURIComponent(id)}/reference`,{signal});},
  nativeWindow(id:string,query:{version:string;contig:string;start:string;end:string},signal?:AbortSignal) {
    return request<NativeReferenceWindow>(`/api/files/${encodeURIComponent(id)}/reference?`+new URLSearchParams(query),{signal});
  },
  async listDemos(): Promise<DemoSummary[]> {
    const data = await apiJson<{ demos: DemoSummary[] }>('/api/genome-browser/demos');
    return data.demos;
  },

  async getDemo(demoId: string): Promise<DemoDetail> {
    return apiJson<DemoDetail>(`/api/genome-browser/demos/${encodeURIComponent(demoId)}`);
  },

  async analyzeSnpIndex(payload: {
    text: string;
    window_kb: number;
    step_kb: number;
    min_depth: number;
    max_depth: number;
    include_indels: boolean;
    tool_hint?: string;
  }): Promise<SnpIndexAnalysisResult> {
    return apiJson<SnpIndexAnalysisResult>('/api/genome-browser/snpindex/analyze', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async parseTrack(payload: {
    text: string;
    format?: string;
    filename?: string;
    chrom?: string;
    start?: number;
    end?: number;
    query?: string;
  }): Promise<TrackParseResult> {
    return apiJson<TrackParseResult>('/api/genome-browser/tracks/parse', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  /** 支持直接上传 GFF3/GTF/BED/narrowPeak/broadPeak/VCF/bedGraph/WIG/GenBank/TSV/CSV 及 .gz 压缩文件 */
  async uploadTrackFile(file: File, format = 'auto'): Promise<TrackParseResult> {
    const form = new FormData();
    form.append('file', file);
    form.append('format', format);
    const csrf = getCsrfToken();
    const resp = await fetch('/api/genome-browser/tracks/upload', {
      method: 'POST',
      credentials: 'include',
      headers: csrf ? { 'X-CSRF-Token': csrf } : undefined,
      body: form,
    });
    if (!resp.ok) {
      let msg = `上传注释文件失败 (HTTP ${resp.status})`;
      try {
        const body = await resp.json();
        if (body?.detail) msg = String(body.detail);
      } catch {
        // ignore
      }
      throw new Error(msg);
    }
    return resp.json() as Promise<TrackParseResult>;
  },

  async downloadIgv(trackName: string, tool: string, windows: SlidingWindowPoint[]): Promise<void> {
    const csrf = getCsrfToken();
    const resp = await fetch('/api/genome-browser/export/igv', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...(csrf ? { 'X-CSRF-Token': csrf } : {}),
      },
      body: JSON.stringify({ track_name: trackName, tool, windows }),
    });
    if (!resp.ok) throw new Error(`导出 IGV 失败 (HTTP ${resp.status})`);
    const blob = await resp.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${trackName.replace(/[^A-Za-z0-9_.-]+/g, '_')}.igv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },

  downloadTextFile(filename: string, content: string, mime = 'text/plain;charset=utf-8'): void {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },

  plotPayload(title: string, rows: Array<Record<string, unknown>>): import('./biotoolsGateway').PlotHandoffPayload {
    const headers = ['position_mb','mean_index','p95','p99'];
    const escape = (value: unknown) => '"' + String(value ?? '').replace(/"/g,'""') + '"';
    return {title,chart:'line',csv:[headers.join(','),...rows.map(row=>headers.map(key=>escape(row[key])).join(','))].join('\n'),newick:''};
  },

  async uploadReferenceFasta(file: File): Promise<ReferenceFastaInfo> {
    const form = new FormData();
    form.append('file', file);
    const csrf = getCsrfToken();
    const resp = await fetch('/api/genome-browser/sequence/upload', {
      method: 'POST',
      credentials: 'include',
      headers: csrf ? { 'X-CSRF-Token': csrf } : undefined,
      body: form,
    });
    if (!resp.ok) {
      let msg = `上传参考 FASTA 失败 (HTTP ${resp.status})`;
      try {
        const body = await resp.json();
        if (body?.detail) msg = String(body.detail);
      } catch {
        // ignore
      }
      throw new Error(msg);
    }
    return resp.json() as Promise<ReferenceFastaInfo>;
  },

  async extractSequence(payload: {
    ref_id: string;
    chrom: string;
    start: number;
    end: number;
    reverse_complement?: boolean;
  }): Promise<ExtractedSequenceResult> {
    return apiJson<ExtractedSequenceResult>('/api/genome-browser/sequence/extract', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  loadBookmarks<T>(): T[] {
    try {
      const raw = localStorage.getItem('labspace.genome_bookmarks.v1');
      if (!raw) return [];
      const arr = JSON.parse(raw);
      return Array.isArray(arr) ? (arr as T[]) : [];
    } catch {
      return [];
    }
  },

  saveBookmarks(bookmarks: unknown[]): void {
    try {
      localStorage.setItem('labspace.genome_bookmarks.v1', JSON.stringify(bookmarks.slice(0, 100)));
    } catch {
      // ignore storage quota
    }
  },

  async copyText(text: string): Promise<boolean> {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      return false;
    }
  },

  handoffToBioTools(payload: BioToolsHandoffPayload): void {
    try {
      sessionStorage.setItem('d509_biotools_handoff', JSON.stringify(payload));
    } catch {
      // ignore storage quota
    }
  },

  handoffToAgent(prompt: string): void {
    openGlobalAgentCopilot({prompt});
  },
};
