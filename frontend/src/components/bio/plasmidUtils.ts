import type { GJSONFeature, GJSONRecord } from './BioToolsVisualizers';

export interface FeatureTypeMeta {
  value: string;
  label: string;
  color: string;
}

export const FEATURE_TYPES: FeatureTypeMeta[] = [
  { value: 'promoter', label: '启动子', color: '#2563eb' },
  { value: 'CDS', label: '编码区 CDS', color: '#0f9f8f' },
  { value: 'terminator', label: '终止子', color: '#d97706' },
  { value: 'marker', label: '标记基因', color: '#7c3aed' },
  { value: 'reporter', label: '报告基因', color: '#db2777' },
  { value: 'tag', label: '蛋白标签', color: '#0284c7' },
  { value: 'origin', label: '复制起点', color: '#0891b2' },
  { value: 'primer', label: '引物', color: '#9333ea' },
  { value: 'enhancer', label: '增强子', color: '#f59e0b' },
  { value: 'misc_feature', label: '其他注释', color: '#64748b' },
];

export const FEATURE_COLOR_OPTIONS = [
  { value: '#2563eb', label: '蓝' },
  { value: '#0f9f8f', label: '青绿' },
  { value: '#7c3aed', label: '紫' },
  { value: '#d97706', label: '橙' },
  { value: '#db2777', label: '粉' },
  { value: '#0891b2', label: '天蓝' },
  { value: '#64748b', label: '灰' },
];

const TYPE_META_MAP = new Map(FEATURE_TYPES.map((t) => [t.value.toLowerCase(), t]));

export function featureTypeMeta(type?: string): FeatureTypeMeta {
  return TYPE_META_MAP.get((type ?? '').toLowerCase()) ?? FEATURE_TYPES[FEATURE_TYPES.length - 1];
}

export function featureTypeLabel(type?: string): string {
  return featureTypeMeta(type).label;
}

export function featureTypeValue(type?: string): string {
  return featureTypeMeta(type).value;
}

export function featureColor(feature: Pick<GJSONFeature, 'type' | 'color'>): string {
  if (feature.color && /^#[0-9a-f]{3,8}$/i.test(feature.color)) return feature.color;
  return featureTypeMeta(feature.type).color;
}

export function gcPercent(seq: string): number {
  if (!seq) return 0;
  let gc = 0;
  for (const ch of seq.toUpperCase()) if (ch === 'G' || ch === 'C') gc += 1;
  return Math.round((gc / seq.length) * 1000) / 10;
}

export function normalizeGjson(raw: unknown): GJSONRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const rec = raw as Record<string, unknown>;
  const candidate = (rec.gjson ?? rec.product_gjson ?? rec) as Record<string, unknown>;
  if (typeof candidate.sequence !== 'string' || !candidate.sequence) return null;
  const sequence = candidate.sequence.toUpperCase();
  return {
    schema: String(candidate.schema || 'labspace.gjson/v1'),
    name: String(candidate.name || '未命名序列'),
    topology: String(candidate.topology || 'circular'),
    // The actual text defines the selectable range; an imported display hint may be stale.
    length: sequence.length,
    gc_pct: Number(candidate.gc_pct ?? gcPercent(sequence)),
    sequence,
    features: Array.isArray(candidate.features) ? (candidate.features as GJSONFeature[]) : [],
    enzymes: Array.isArray(candidate.enzymes) ? (candidate.enzymes as GJSONRecord['enzymes']) : [],
  };
}

export function splitSequenceLines(seq: string, width = 60) {
  const lines: { start: number; text: string }[] = [];
  for (let i = 0; i < seq.length; i += width) {
    lines.push({ start: i + 1, text: seq.slice(i, i + width) });
  }
  return lines;
}

export function buildSampleSequence(length = 2686): string {
  const bases = 'ACGT';
  let seed = 20261221;
  let out = '';
  for (let i = 0; i < length; i += 1) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    out += bases[(seed >>> 24) & 3];
  }
  return out;
}

const SAMPLE_SEQUENCE = buildSampleSequence();

export const SAMPLE_GJSON: GJSONRecord = {
  schema: 'labspace.gjson/v1',
  name: 'pLab-ZmRA3-GFP',
  topology: 'circular',
  length: SAMPLE_SEQUENCE.length,
  gc_pct: gcPercent(SAMPLE_SEQUENCE),
  sequence: SAMPLE_SEQUENCE,
  features: [
    { id: 'f_prom', name: '35S_Promoter', type: 'promoter', start: 1, end: 835, strand: 1 },
    { id: 'f_ra3', name: 'ZmRA3_CDS', type: 'CDS', start: 836, end: 1687, strand: 1 },
    { id: 'f_gfp', name: 'eGFP_Tag', type: 'marker', start: 1688, end: 2404, strand: 1 },
    { id: 'f_term', name: 'NOS_Term', type: 'terminator', start: 2405, end: 2686, strand: 1 },
  ],
  enzymes: [],
};

export function clampRange(start: number, end: number, len: number): { start: number; end: number } {
  const max = Math.max(1, len);
  const a = Math.max(1, Math.min(max, Number.isFinite(start) ? Math.round(start) : 1));
  const b = Math.max(1, Math.min(max, Number.isFinite(end) ? Math.round(end) : a));
  return a <= b ? { start: a, end: b } : { start: b, end: a };
}

export function sequenceBases(seq: string, start: number, end: number): string {
  return seq.slice(Math.max(0, start - 1), Math.max(0, end));
}

export function toFastaRecord(name: string, seq: string): string {
  return `>${(name || 'sequence').replace(/\s+/g, '_')}\n${seq}\n`;
}

export function toGenBank(gjson: GJSONRecord): string {
  const safeName = (gjson.name || 'plasmid').replace(/[^A-Za-z0-9_.-]+/g, '_').slice(0, 16) || 'plasmid';
  const date = new Date();
  const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  const dateText = `${String(date.getDate()).padStart(2, '0')}-${months[date.getMonth()]}-${date.getFullYear()}`;
  const lines: string[] = [
    `LOCUS       ${safeName.padEnd(16)} ${String(gjson.length).padStart(11)} bp    DNA     ${gjson.topology === 'linear' ? 'linear' : 'circular'} SYN ${dateText}`,
    `DEFINITION  ${gjson.name || 'plasmid'}.`,
    'ACCESSION   .',
    'VERSION     .',
    'KEYWORDS    .',
    'SOURCE      synthetic DNA construct',
    '  ORGANISM  synthetic DNA construct',
    '            other sequences; artificial sequences.',
    'FEATURES             Location/Qualifiers',
  ];
  for (const f of gjson.features ?? []) {
    const type = (f.type || 'misc_feature').replace(/[^A-Za-z0-9_]+/g, '_').slice(0, 15) || 'misc_feature';
    const loc = `${Math.max(1, f.start)}..${Math.max(1, f.end)}`;
    const wrapped = f.strand < 0 ? `complement(${loc})` : loc;
    lines.push(`     ${type.padEnd(15)} ${wrapped}`);
    lines.push(`                     /label=${(f.name || type).replace(/\s+/g, '_')}`);
  }
  lines.push('ORIGIN');
  const seq = (gjson.sequence || '').toLowerCase();
  for (let i = 0; i < seq.length; i += 60) {
    const chunk = seq.slice(i, i + 60);
    const groups = chunk.match(/.{1,10}/g)?.join(' ') ?? chunk;
    lines.push(`${String(i + 1).padStart(9)} ${groups}`);
  }
  lines.push('//');
  return `${lines.join('\n')}\n`;
}

export function downloadSvgElement(svgEl: SVGSVGElement | null, filename: string): void {
  if (!svgEl) return;
  const xml = new XMLSerializer().serializeToString(svgEl);
  const blob = new Blob([`<?xml version="1.0" encoding="UTF-8"?>\n${xml}`], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
