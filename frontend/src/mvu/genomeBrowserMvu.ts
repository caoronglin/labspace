/**
 * 基因组与 SNP-index 浏览器纯 MVU 状态机（Model-View-Update）
 * 支持多注释轨道叠层管理、按位点（±侧翼窗口）与按坐标范围选择、以及 SVG 框选区间。
 */

import type {
  DemoSummary,
  ExtractedSequenceResult,
  GenomeFeature,
  ReferenceFastaInfo,
  SnpIndexAnalysisResult,
  TrackParseResult,
} from '../services/genomeBrowserGateway';

export interface TrackLayer {
  id: string;
  name: string;
  format: string;
  trackKind: 'feature' | 'signal';
  visible: boolean;
  color?: string;
  result: TrackParseResult;
}

export interface LocusBookmark {
  id: string;
  label: string;
  chrom: string;
  start: number;
  end: number;
  pos?: number;
}

export interface GenomicRange {
  chrom: string;
  start: number;
  end: number;
}

export interface PinnedSite {
  chrom: string;
  pos: number;
  label?: string;
}

export interface GenomeBrowserModel {
  demos: DemoSummary[];
  activeDemoId: string;
  loading: boolean;
  error: string | null;

  // 原始输入文本（支持上传本地文件或加载演示集）
  snpIndexText: string;
  trackText: string;
  trackFormat: string;

  // 滑窗与过滤参数
  windowKb: number;
  stepKb: number;
  minDepth: number;
  maxDepth: number;
  includeIndels: boolean;

  // 分析结果与多注释轨道栈
  analysis: SnpIndexAnalysisResult | null;
  tracks: TrackLayer[];

  // JBrowse 风格线性视口与位点/范围选择状态
  selectedChrom: string;
  viewStart: number;
  viewEnd: number;
  selectionMode: 'range' | 'site';
  locusInput: string;
  rangeStartInput: string;
  rangeEndInput: string;
  siteInput: string;
  flankKb: number;
  pinnedSite: PinnedSite | null;
  selectedRange: GenomicRange | null;
  bookmarks: LocusBookmark[];

  variantSearch: string;
  impactFilter: 'ALL' | 'HIGH' | 'MODERATE';
  selectedFeature: GenomeFeature | null;
  referenceFasta: ReferenceFastaInfo | null;
  extractedSeq: ExtractedSequenceResult | null;
}

export type GenomeBrowserMsg =
  | { type: 'DEMOS_LOADED'; demos: DemoSummary[] }
  | { type: 'LOAD_DEMO_START'; demoId: string }
  | { type: 'DEMO_APPLIED'; demoId: string; snpIndexText: string; trackText: string; defaultChrom: string }
  | { type: 'ANALYZE_START' }
  | { type: 'ANALYZE_SUCCESS'; analysis: SnpIndexAnalysisResult; defaultTrack: TrackLayer | null; preferredChrom?: string }
  | { type: 'ADD_TRACK'; track: TrackLayer }
  | { type: 'TOGGLE_TRACK'; id: string }
  | { type: 'REMOVE_TRACK'; id: string }
  | { type: 'MOVE_TRACK'; id: string; direction: -1 | 1 }
  | { type: 'SET_TRACK_COLOR'; id: string; color: string }
  | { type: 'ADD_BOOKMARK'; bookmark: LocusBookmark }
  | { type: 'REMOVE_BOOKMARK'; id: string }
  | { type: 'CENTER_VIEWPORT_AT'; pos: number }
  | { type: 'REQUEST_FAILED'; error: string }
  | { type: 'SET_PARAM'; key: 'windowKb' | 'stepKb' | 'minDepth' | 'maxDepth' | 'includeIndels'; value: number | boolean }
  | { type: 'SET_SNP_TEXT'; text: string }
  | { type: 'SELECT_CHROM'; chrom: string }
  | { type: 'SET_VIEWPORT'; start: number; end: number }
  | { type: 'ZOOM'; factor: number }
  | { type: 'PAN'; direction: -1 | 1 }
  | { type: 'RESET_VIEWPORT' }
  | { type: 'SET_SELECTION_MODE'; mode: 'range' | 'site' }
  | { type: 'SET_LOCUS_INPUT'; value: string }
  | { type: 'SET_RANGE_START_INPUT'; value: string }
  | { type: 'SET_RANGE_END_INPUT'; value: string }
  | { type: 'SET_SITE_INPUT'; value: string }
  | { type: 'SET_FLANK_KB'; value: number }
  | { type: 'JUMP_TO_LOCUS'; chrom: string; start: number; end: number; selectRange?: boolean }
  | { type: 'JUMP_TO_SITE'; chrom: string; pos: number; flankKb?: number; label?: string }
  | { type: 'SET_SELECTED_RANGE'; range: GenomicRange | null }
  | { type: 'ZOOM_TO_SELECTED_RANGE' }
  | { type: 'CLEAR_PIN_AND_SELECTION' }
  | { type: 'SET_VARIANT_SEARCH'; value: string }
  | { type: 'SET_IMPACT_FILTER'; value: 'ALL' | 'HIGH' | 'MODERATE' }
  | { type: 'SELECT_FEATURE'; feature: GenomeFeature | null }
  | { type: 'SET_REFERENCE_FASTA'; ref: ReferenceFastaInfo | null }
  | { type: 'SET_EXTRACTED_SEQUENCE'; seq: ExtractedSequenceResult | null }
  | { type: 'HYDRATE_BOOKMARKS'; bookmarks: LocusBookmark[] };

/** 解析人类可读坐标表达式：如 "10380000"、"10,380,000"、"10.38Mb"、"500kb"、"9.2M" */
export function parseBpExpression(raw: string): number | null {
  const s = raw.trim().replace(/,/g, '').replace(/\s+/g, '');
  if (!s) return null;
  const m = s.match(/^(\d+(?:\.\d+)?)(mb|m|kb|k|bp)?$/i);
  if (!m) return null;
  const num = Number(m[1]);
  if (!Number.isFinite(num) || num < 0) return null;
  const unit = (m[2] || 'bp').toLowerCase();
  if (unit === 'mb' || unit === 'm') return Math.round(num * 1_000_000);
  if (unit === 'kb' || unit === 'k') return Math.round(num * 1_000);
  return Math.round(num);
}

/** 解析 "Chr06:9.2Mb-11.5Mb" 或 "Chr06:9200000-11500000" 或单点 "Chr06:10.38Mb" */
export function parseLocusQuery(
  raw: string,
  fallbackChrom: string,
): { kind: 'range'; chrom: string; start: number; end: number } | { kind: 'site'; chrom: string; pos: number } | null {
  const s = raw.trim();
  if (!s) return null;
  let chrom = fallbackChrom;
  let coordPart = s;
  if (s.includes(':')) {
    const idx = s.indexOf(':');
    chrom = s.slice(0, idx).trim() || fallbackChrom;
    coordPart = s.slice(idx + 1).trim();
  }
  const rangeParts = coordPart.split(/\s*(?:\.\.|[-–—])\s*/).filter(Boolean);
  if (rangeParts.length === 2) {
    const a = parseBpExpression(rangeParts[0]);
    const b = parseBpExpression(rangeParts[1]);
    if (a !== null && b !== null) {
      return { kind: 'range', chrom, start: Math.min(a, b), end: Math.max(a, b) };
    }
  }
  const single = parseBpExpression(coordPart);
  if (single !== null) {
    return { kind: 'site', chrom, pos: single };
  }
  return null;
}

export function initialGenomeBrowserModel(): GenomeBrowserModel {
  return {
    demos: [],
    activeDemoId: 'qtlseq_rice_blast',
    loading: false,
    error: null,
    snpIndexText: '',
    trackText: '',
    trackFormat: 'auto',
    windowKb: 2000,
    stepKb: 200,
    minDepth: 5,
    maxDepth: 500,
    includeIndels: true,
    analysis: null,
    tracks: [],
    selectedChrom: '',
    viewStart: 0,
    viewEnd: 25_000_000,
    selectionMode: 'range',
    locusInput: '',
    rangeStartInput: '0',
    rangeEndInput: '25000000',
    siteInput: '',
    flankKb: 500,
    pinnedSite: null,
    selectedRange: null,
    bookmarks: [],
    variantSearch: '',
    impactFilter: 'ALL',
    selectedFeature: null,
    referenceFasta: null,
    extractedSeq: null,
  };
}

export function collectAllChroms(model: GenomeBrowserModel): string[] {
  const set = new Set<string>(model.analysis?.chroms || []);
  for (const t of model.tracks) {
    for (const c of t.result.chroms) set.add(c);
  }
  return Array.from(set);
}

export function chromMaxLength(model: GenomeBrowserModel, chrom: string): number {
  const stat = model.analysis?.chromStats.find((c) => c.chrom === chrom);
  let maxLen = stat?.length || 0;
  for (const t of model.tracks) {
    maxLen = Math.max(maxLen, t.result.chromLengths?.[chrom] || 0);
  }
  return Math.max(maxLen, 1_000_000);
}

function formatLocus(chrom: string, start: number, end: number): string {
  return `${chrom}:${Math.max(0, Math.round(start))}-${Math.round(end)}`;
}

export function genomeBrowserUpdate(
  model: GenomeBrowserModel,
  msg: GenomeBrowserMsg,
): GenomeBrowserModel {
  switch (msg.type) {
    case 'DEMOS_LOADED':
      return { ...model, demos: msg.demos };

    case 'LOAD_DEMO_START':
      return { ...model, activeDemoId: msg.demoId, loading: true, error: null, pinnedSite: null, selectedRange: null };

    case 'DEMO_APPLIED':
      return {
        ...model,
        activeDemoId: msg.demoId,
        snpIndexText: msg.snpIndexText,
        trackText: msg.trackText,
        selectedChrom: msg.defaultChrom,
      };

    case 'ANALYZE_START':
      return { ...model, loading: true, error: null };

    case 'ANALYZE_SUCCESS': {
      const customTracks = model.tracks.filter((t) => t.id !== 'demo-default-gff3');
      const nextTracks = msg.defaultTrack ? [msg.defaultTrack, ...customTracks] : customTracks;
      const tempModel: GenomeBrowserModel = {
        ...model,
        loading: false,
        error: null,
        analysis: msg.analysis,
        tracks: nextTracks,
      };
      const chroms = collectAllChroms(tempModel);
      const chrom =
        (msg.preferredChrom && chroms.includes(msg.preferredChrom) && msg.preferredChrom) ||
        (model.selectedChrom && chroms.includes(model.selectedChrom) && model.selectedChrom) ||
        chroms[0] ||
        '';
      const maxLen = chromMaxLength(tempModel, chrom);
      return {
        ...tempModel,
        selectedChrom: chrom,
        viewStart: 0,
        viewEnd: maxLen,
        locusInput: formatLocus(chrom, 0, maxLen),
        rangeStartInput: '0',
        rangeEndInput: String(maxLen),
      };
    }

    case 'ADD_TRACK': {
      const tracks = [...model.tracks, msg.track];
      const next: GenomeBrowserModel = { ...model, loading: false, error: null, tracks };
      // 如果当前尚未选定染色体，自动切到新轨道的第一条染色体
      if (!model.selectedChrom && msg.track.result.chroms.length > 0) {
        const ch = msg.track.result.chroms[0];
        const maxLen = chromMaxLength(next, ch);
        return {
          ...next,
          selectedChrom: ch,
          viewStart: 0,
          viewEnd: maxLen,
          locusInput: formatLocus(ch, 0, maxLen),
          rangeStartInput: '0',
          rangeEndInput: String(maxLen),
        };
      }
      return next;
    }

    case 'TOGGLE_TRACK':
      return {
        ...model,
        tracks: model.tracks.map((t) => (t.id === msg.id ? { ...t, visible: !t.visible } : t)),
      };

    case 'REMOVE_TRACK':
      return {
        ...model,
        tracks: model.tracks.filter((t) => t.id !== msg.id),
      };

    case 'MOVE_TRACK': {
      const idx = model.tracks.findIndex((t) => t.id === msg.id);
      const target = idx + msg.direction;
      if (idx === -1 || target < 0 || target >= model.tracks.length) return model;
      const next = [...model.tracks];
      const [item] = next.splice(idx, 1);
      next.splice(target, 0, item);
      return { ...model, tracks: next };
    }

    case 'SET_TRACK_COLOR':
      return {
        ...model,
        tracks: model.tracks.map((t) => (t.id === msg.id ? { ...t, color: msg.color } : t)),
      };

    case 'ADD_BOOKMARK': {
      const exists = model.bookmarks.some(
        (b) => b.chrom === msg.bookmark.chrom && b.start === msg.bookmark.start && b.end === msg.bookmark.end,
      );
      if (exists) return model;
      return { ...model, bookmarks: [...model.bookmarks, msg.bookmark] };
    }

    case 'REMOVE_BOOKMARK':
      return {
        ...model,
        bookmarks: model.bookmarks.filter((b) => b.id !== msg.id),
      };

    case 'CENTER_VIEWPORT_AT': {
      const maxLen = chromMaxLength(model, model.selectedChrom);
      const span = Math.max(10_000, model.viewEnd - model.viewStart);
      let start = Math.round(msg.pos - span / 2);
      let end = start + span;
      if (start < 0) {
        start = 0;
        end = Math.min(maxLen, span);
      }
      if (end > maxLen) {
        end = maxLen;
        start = Math.max(0, maxLen - span);
      }
      return {
        ...model,
        viewStart: start,
        viewEnd: end,
        locusInput: formatLocus(model.selectedChrom, start, end),
        rangeStartInput: String(start),
        rangeEndInput: String(end),
      };
    }

    case 'REQUEST_FAILED':
      return { ...model, loading: false, error: msg.error };

    case 'SET_PARAM':
      return { ...model, [msg.key]: msg.value } as GenomeBrowserModel;

    case 'SET_SNP_TEXT':
      return { ...model, snpIndexText: msg.text };

    case 'SELECT_CHROM': {
      const maxLen = chromMaxLength(model, msg.chrom);
      return {
        ...model,
        selectedChrom: msg.chrom,
        viewStart: 0,
        viewEnd: maxLen,
        locusInput: formatLocus(msg.chrom, 0, maxLen),
        rangeStartInput: '0',
        rangeEndInput: String(maxLen),
        selectedFeature: null,
        selectedRange: null,
        pinnedSite: model.pinnedSite?.chrom === msg.chrom ? model.pinnedSite : null,
      };
    }

    case 'SET_VIEWPORT': {
      const maxLen = chromMaxLength(model, model.selectedChrom);
      const start = Math.max(0, Math.min(msg.start, maxLen - 5_000));
      const end = Math.max(start + 5_000, Math.min(msg.end, maxLen));
      return {
        ...model,
        viewStart: start,
        viewEnd: end,
        locusInput: formatLocus(model.selectedChrom, start, end),
        rangeStartInput: String(Math.round(start)),
        rangeEndInput: String(Math.round(end)),
      };
    }

    case 'ZOOM': {
      const maxLen = chromMaxLength(model, model.selectedChrom);
      const span = Math.max(5_000, model.viewEnd - model.viewStart);
      const center = (model.viewStart + model.viewEnd) / 2;
      const nextSpan = Math.min(maxLen, Math.max(10_000, Math.round(span * msg.factor)));
      let start = Math.round(center - nextSpan / 2);
      let end = start + nextSpan;
      if (start < 0) {
        start = 0;
        end = Math.min(maxLen, nextSpan);
      }
      if (end > maxLen) {
        end = maxLen;
        start = Math.max(0, maxLen - nextSpan);
      }
      return {
        ...model,
        viewStart: start,
        viewEnd: end,
        locusInput: formatLocus(model.selectedChrom, start, end),
        rangeStartInput: String(start),
        rangeEndInput: String(end),
      };
    }

    case 'PAN': {
      const maxLen = chromMaxLength(model, model.selectedChrom);
      const span = model.viewEnd - model.viewStart;
      const shift = Math.round(span * 0.25) * msg.direction;
      let start = model.viewStart + shift;
      let end = model.viewEnd + shift;
      if (start < 0) {
        start = 0;
        end = span;
      }
      if (end > maxLen) {
        end = maxLen;
        start = Math.max(0, maxLen - span);
      }
      return {
        ...model,
        viewStart: start,
        viewEnd: end,
        locusInput: formatLocus(model.selectedChrom, start, end),
        rangeStartInput: String(start),
        rangeEndInput: String(end),
      };
    }

    case 'RESET_VIEWPORT': {
      const maxLen = chromMaxLength(model, model.selectedChrom);
      return {
        ...model,
        viewStart: 0,
        viewEnd: maxLen,
        locusInput: formatLocus(model.selectedChrom, 0, maxLen),
        rangeStartInput: '0',
        rangeEndInput: String(maxLen),
        selectedRange: null,
        pinnedSite: null,
      };
    }

    case 'SET_SELECTION_MODE':
      return { ...model, selectionMode: msg.mode };

    case 'SET_LOCUS_INPUT':
      return { ...model, locusInput: msg.value };

    case 'SET_RANGE_START_INPUT':
      return { ...model, rangeStartInput: msg.value };

    case 'SET_RANGE_END_INPUT':
      return { ...model, rangeEndInput: msg.value };

    case 'SET_SITE_INPUT':
      return { ...model, siteInput: msg.value };

    case 'SET_FLANK_KB':
      return { ...model, flankKb: msg.value };

    case 'JUMP_TO_LOCUS': {
      const chrom = msg.chrom || model.selectedChrom;
      const maxLen = chromMaxLength(model, chrom);
      const exactStart = Math.max(0, Math.min(msg.start, maxLen));
      const exactEnd = Math.max(exactStart, Math.min(msg.end, maxLen));
      const start = Math.max(0, Math.min(exactStart, maxLen - 5_000));
      const end = Math.max(start + 5_000, exactEnd);
      return {
        ...model,
        selectedChrom: chrom,
        viewStart: start,
        viewEnd: end,
        locusInput: formatLocus(chrom, exactStart, exactEnd),
        rangeStartInput: String(Math.round(exactStart)),
        rangeEndInput: String(Math.round(exactEnd)),
        selectedRange: msg.selectRange
          ? { chrom, start: Math.round(exactStart), end: Math.round(exactEnd) }
          : model.selectedRange,
      };
    }

    case 'JUMP_TO_SITE': {
      const chrom = msg.chrom || model.selectedChrom;
      const flankBp = (msg.flankKb ?? model.flankKb) * 1000;
      const maxLen = chromMaxLength(model, chrom);
      const pos = Math.max(0, Math.min(msg.pos, maxLen));
      const start = Math.max(0, pos - flankBp);
      const end = Math.min(maxLen, pos + flankBp);
      return {
        ...model,
        selectedChrom: chrom,
        viewStart: start,
        viewEnd: end,
        locusInput: formatLocus(chrom, start, end),
        rangeStartInput: String(Math.round(start)),
        rangeEndInput: String(Math.round(end)),
        siteInput: String(Math.round(pos)),
        pinnedSite: { chrom, pos: Math.round(pos), label: msg.label },
        selectedRange: { chrom, start: Math.round(start), end: Math.round(end) },
      };
    }

    case 'SET_SELECTED_RANGE':
      return {
        ...model,
        selectedRange: msg.range,
        rangeStartInput: msg.range ? String(Math.round(msg.range.start)) : model.rangeStartInput,
        rangeEndInput: msg.range ? String(Math.round(msg.range.end)) : model.rangeEndInput,
      };

    case 'ZOOM_TO_SELECTED_RANGE': {
      if (!model.selectedRange) return model;
      const { chrom, start, end } = model.selectedRange;
      const maxLen = chromMaxLength(model, chrom);
      const s = Math.max(0, Math.min(start, maxLen - 5_000));
      const e = Math.max(s + 5_000, Math.min(end, maxLen));
      return {
        ...model,
        selectedChrom: chrom,
        viewStart: s,
        viewEnd: e,
        locusInput: formatLocus(chrom, s, e),
        rangeStartInput: String(Math.round(s)),
        rangeEndInput: String(Math.round(e)),
      };
    }

    case 'CLEAR_PIN_AND_SELECTION':
      return { ...model, pinnedSite: null, selectedRange: null };

    case 'SET_VARIANT_SEARCH':
      return { ...model, variantSearch: msg.value };

    case 'SET_IMPACT_FILTER':
      return { ...model, impactFilter: msg.value };

    case 'SELECT_FEATURE':
      return { ...model, selectedFeature: msg.feature };

    case 'SET_REFERENCE_FASTA':
      return { ...model, referenceFasta: msg.ref };

    case 'SET_EXTRACTED_SEQUENCE':
      return { ...model, extractedSeq: msg.seq };

    case 'HYDRATE_BOOKMARKS':
      return { ...model, bookmarks: msg.bookmarks };

    default:
      return model;
  }
}
