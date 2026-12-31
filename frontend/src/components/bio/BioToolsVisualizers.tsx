import { useMemo, useRef, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Col,
  Flex,
  InputNumber,
  Modal,
  Row,
  Segmented,
  Select,
  Statistic,
  Table,
  Tag,
  Tooltip,
  Typography,
  theme,
} from 'antd';
import {
  DownloadOutlined,
  LeftOutlined,
  PlusCircleOutlined,
  RightOutlined,
  RobotOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons';
import { triggerTextDownload } from '../../services/biotoolsGateway';
import { openGlobalAgentCopilot } from '../../utils/agentPageContext';

/* ---------- Shared Types matching Go / Python BioTools JSON contracts ---------- */

export interface SyntenyChrom {
  name: string;
  length: number;
  genes: number;
}

export interface SyntenyBlock {
  block_id: string;
  chr_a: string;
  start_a: number;
  end_a: number;
  chr_b: string;
  start_b: number;
  end_b: number;
  orientation: string;
  pair_count: number;
  score: number;
  e_value: string;
}

export interface CircosVizData {
  chroms: SyntenyChrom[];
  ribbons: SyntenyBlock[];
}

export interface TrackSpan {
  label: string;
  start: number;
  end: number;
  kind: string;
}

export interface GeneVisualTrack {
  gene_id: string;
  transcript_id: string;
  chr: string;
  strand: string;
  length_bp: number;
  exon_count: number;
  domain_count: number;
  motif_count: number;
  cds_blocks: TrackSpan[];
  utr_blocks: TrackSpan[];
  domains: TrackSpan[];
  motifs: TrackSpan[];
}

export interface GelBand {
  size_bp: number;
  y_norm: number;
  intensity: number;
  label?: string;
}

export interface GelLane {
  name: string;
  is_ladder: boolean;
  bands: GelBand[];
}

export interface VirtualGelData {
  agarose_pct: number;
  ladder_name: string;
  lanes: GelLane[];
}

export interface SangerMismatch {
  position: number;
  ref_base: string;
  read_base: string;
  quality: number;
}

export interface SangerTraceData {
  bases: string;
  ref_aligned: string;
  quals: number[];
  trace_a: number[];
  trace_c: number[];
  trace_g: number[];
  trace_t: number[];
  peaks: number[];
}

export interface GJSONFeature {
  id: string;
  name: string;
  type: string;
  start: number;
  end: number;
  strand: number;
  color?: string;
  notes?: Record<string, string>;
}

export interface EnzymeSiteHit {
  name: string;
  site: string;
  positions: number[];
  cut_count: number;
  single_cutter: boolean;
}

export interface GJSONRecord {
  schema: string;
  name: string;
  topology: string;
  length: number;
  gc_pct: number;
  sequence: string;
  features: GJSONFeature[];
  enzymes: EnzymeSiteHit[];
}

export interface AIDesignCandidate {
  rank: number;
  label: string;
  sequence: string;
  score: number;
  detail: string;
  feature_to_apply: GJSONFeature;
}

export interface AIDesignResponse {
  engine?: string;
  elapsed_ms?: number;
  task: string;
  region: string;
  summary: string;
  candidates: AIDesignCandidate[];
}

export interface FastqReadPreview {
  index: number;
  id: string;
  length: number;
  gc_pct: number;
  mean_q: number;
  seq: string;
  qual: string;
}

export interface BaseQualPoint {
  position: number;
  mean_q: number;
  gc_pct: number;
}

export interface FastqStreamData {
  compressed: boolean;
  total_reads: number;
  total_bases: number;
  mean_len: number;
  mean_gc: number;
  q20_pct: number;
  q30_pct: number;
  offset: number;
  limit: number;
  next_offset: number;
  has_more: boolean;
  reads: FastqReadPreview[];
  per_base_qual: BaseQualPoint[];
}

const PALETTE = ['#7c3aed', '#06b6d4', '#10b981', '#f59e0b', '#ef4444', '#ec4899', '#3b82f6', '#14b8a6'];

function featureColor(type: string, custom?: string): string {
  if (custom) return custom;
  switch (type.toLowerCase()) {
    case 'cds':
      return '#10b981';
    case 'promoter':
      return '#f59e0b';
    case 'terminator':
      return '#ef4444';
    case 'origin':
    case 'rep_origin':
      return '#3b82f6';
    case 'marker':
      return '#ec4899';
    case 'sgrna':
      return '#8b5cf6';
    case 'primer':
      return '#06b6d4';
    default:
      return '#6366f1';
  }
}

function downloadSvgElement(svgEl: SVGSVGElement | null, filename: string): void {
  if (!svgEl) return;
  const serialized = new XMLSerializer().serializeToString(svgEl);
  triggerTextDownload(filename, serialized, 'image/svg+xml;charset=utf-8');
}

function polarToXY(cx: number, cy: number, r: number, angleRad: number): [number, number] {
  return [cx + r * Math.cos(angleRad), cy + r * Math.sin(angleRad)];
}

function describeArc(cx: number, cy: number, r: number, startAngle: number, endAngle: number): string {
  const [x1, y1] = polarToXY(cx, cy, r, startAngle);
  const [x2, y2] = polarToXY(cx, cy, r, endAngle);
  const largeArc = endAngle - startAngle > Math.PI ? 1 : 0;
  return `M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r.toFixed(2)} ${r.toFixed(2)} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`;
}

/* ============================================================================
 * 1. Circos Synteny Ring Visualizer (MCScanX)
 * ============================================================================ */
export function CircosSyntenySvg({ data }: { data: CircosVizData }) {
  const { token } = theme.useToken();
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [hovered, setHovered] = useState<string>('');

  const layout = useMemo(() => {
    const chroms = data.chroms ?? [];
    const totalLen = Math.max(1, chroms.reduce((s, c) => s + Math.max(1, c.length), 0));
    const gap = chroms.length > 1 ? 0.06 : 0;
    const avail = Math.max(0.5, Math.PI * 2 - gap * chroms.length);
    let cursor = -Math.PI / 2;
    const chromMap: Record<string, { start: number; end: number; length: number; color: string; name: string }> = {};
    chroms.forEach((c, idx) => {
      const span = (Math.max(1, c.length) / totalLen) * avail;
      chromMap[c.name] = {
        start: cursor,
        end: cursor + span,
        length: Math.max(1, c.length),
        color: PALETTE[idx % PALETTE.length],
        name: c.name,
      };
      cursor += span + gap;
    });
    return chromMap;
  }, [data.chroms]);

  const cx = 240;
  const cy = 220;
  const rOuter = 166;
  const rInner = 148;

  const angleAt = (chr: string, pos: number): number => {
    const info = layout[chr];
    if (!info) return 0;
    const frac = Math.max(0, Math.min(1, pos / info.length));
    return info.start + frac * (info.end - info.start);
  };

  return (
    <Card
      size="small"
      title="MCScanX 共线性 Circos 环图（原生矢量 SVG）"
      extra={
        <Button
          size="small"
          icon={<DownloadOutlined />}
          onClick={() => downloadSvgElement(svgRef.current, 'mcscanx-circos.svg')}
        >
          导出 SVG
        </Button>
      }
      styles={{ body: { padding: 12 } }}
    >
      <Flex vertical align="center" gap={8}>
        <svg
          ref={svgRef}
          viewBox="0 0 480 440"
          style={{ width: '100%', maxWidth: 500, height: 'auto', background: token.colorBgContainer, borderRadius: 8 }}
          role="img"
          aria-label="MCScanX Circos 共线性环图"
        >
          {/* Synteny ribbons */}
          {(data.ribbons ?? []).map((rb, idx) => {
            const a1 = angleAt(rb.chr_a, rb.start_a);
            const a2 = angleAt(rb.chr_a, rb.end_a);
            const b1 = angleAt(rb.chr_b, rb.start_b);
            const b2 = angleAt(rb.chr_b, rb.end_b);
            const [ax1, ay1] = polarToXY(cx, cy, rInner - 4, a1);
            const [ax2, ay2] = polarToXY(cx, cy, rInner - 4, a2);
            const [bx1, by1] = polarToXY(cx, cy, rInner - 4, rb.orientation === 'minus' ? b2 : b1);
            const [bx2, by2] = polarToXY(cx, cy, rInner - 4, rb.orientation === 'minus' ? b1 : b2);
            const col = layout[rb.chr_a]?.color ?? PALETTE[idx % PALETTE.length];
            const active = hovered === rb.block_id;
            const d = [
              `M ${ax1.toFixed(1)} ${ay1.toFixed(1)}`,
              `A ${(rInner - 4).toFixed(1)} ${(rInner - 4).toFixed(1)} 0 0 1 ${ax2.toFixed(1)} ${ay2.toFixed(1)}`,
              `Q ${cx} ${cy} ${bx2.toFixed(1)} ${by2.toFixed(1)}`,
              `A ${(rInner - 4).toFixed(1)} ${(rInner - 4).toFixed(1)} 0 0 0 ${bx1.toFixed(1)} ${by1.toFixed(1)}`,
              `Q ${cx} ${cy} ${ax1.toFixed(1)} ${ay1.toFixed(1)} Z`,
            ].join(' ');
            return (
              <path
                key={rb.block_id || idx}
                d={d}
                fill={col}
                fillOpacity={active ? 0.65 : 0.34}
                stroke={col}
                strokeWidth={active ? 1.8 : 0.9}
                onMouseEnter={() => setHovered(rb.block_id)}
                onMouseLeave={() => setHovered('')}
                style={{ cursor: 'pointer' }}
              >
                <title>
                  {rb.block_id}: {rb.chr_a} ({rb.start_a}..{rb.end_a}) ↔ {rb.chr_b} ({rb.start_b}..{rb.end_b}) | {rb.pair_count} pairs ({rb.orientation})
                </title>
              </path>
            );
          })}

          {/* Chromosome ideogram arcs */}
          {Object.values(layout).map((ch) => {
            const mid = (ch.start + ch.end) / 2;
            const [lx, ly] = polarToXY(cx, cy, rOuter + 24, mid);
            return (
              <g key={ch.name}>
                <path
                  d={describeArc(cx, cy, (rOuter + rInner) / 2, ch.start, ch.end)}
                  fill="none"
                  stroke={ch.color}
                  strokeWidth={rOuter - rInner}
                  strokeLinecap="butt"
                />
                <text
                  x={lx}
                  y={ly}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fill={token.colorText}
                  fontSize={11}
                  fontWeight={600}
                >
                  {ch.name}
                </text>
              </g>
            );
          })}
          <text x={cx} y={cy - 4} textAnchor="middle" fill={token.colorTextSecondary} fontSize={11}>
            {(data.chroms ?? []).length} 染色体
          </text>
          <text x={cx} y={cy + 14} textAnchor="middle" fill={token.colorText} fontSize={12} fontWeight={600}>
            {(data.ribbons ?? []).length} 共线性区块
          </text>
        </svg>
        {hovered ? (
          <Tag color="purple" variant="filled">
            当前悬停区块：{hovered}
          </Tag>
        ) : null}
      </Flex>
    </Card>
  );
}

/* ============================================================================
 * 2. Gene Structure + Pfam Domain + MEME Motif Triple-Track SVG
 * ============================================================================ */
export function GeneStructureTrackSvg({
  genes,
  maxLengthBP,
}: {
  genes: GeneVisualTrack[];
  maxLengthBP: number;
}) {
  const { token } = theme.useToken();
  const svgRef = useRef<SVGSVGElement | null>(null);
  const scaleMax = Math.max(100, maxLengthBP || 1000);
  const labelW = 128;
  const trackW = 540;
  const rowH = 68;
  const height = Math.max(120, genes.length * rowH + 54);
  const mapX = (pos: number) => labelW + (Math.max(0, pos) / scaleMax) * trackW;

  return (
    <Card
      size="small"
      title="三轨基因结构图谱（UTR / CDS 外显子 / Pfam 结构域 / MEME Motif）"
      extra={
        <Button
          size="small"
          icon={<DownloadOutlined />}
          onClick={() => downloadSvgElement(svgRef.current, 'gene-structure-3track.svg')}
        >
          导出 SVG
        </Button>
      }
      styles={{ body: { padding: 12, overflowX: 'auto' } }}
    >
      <Flex gap={12} wrap style={{ marginBottom: 8 }}>
        <Tag color="green" variant="filled">CDS 外显子</Tag>
        <Tag color="blue" variant="filled">5'/3' UTR</Tag>
        <Tag color="purple" variant="filled">Pfam 结构域</Tag>
        <Tag color="orange" variant="filled">MEME Motif</Tag>
      </Flex>
      <svg
        ref={svgRef}
        viewBox={`0 0 ${labelW + trackW + 30} ${height}`}
        style={{ width: '100%', minWidth: 600, height: 'auto', background: token.colorBgContainer, borderRadius: 8 }}
        role="img"
        aria-label="三轨基因结构可视化图谱"
      >
        {genes.map((g, idx) => {
          const y0 = 24 + idx * rowH;
          const yStruct = y0 + 14;
          const yDom = y0 + 34;
          const yMotif = y0 + 49;
          return (
            <g key={g.gene_id}>
              <text x={8} y={yStruct + 4} fill={token.colorText} fontSize={12} fontWeight={600}>
                {g.gene_id}
              </text>
              <text x={8} y={yStruct + 18} fill={token.colorTextSecondary} fontSize={10}>
                {g.chr} ({g.strand}) · {g.length_bp} bp
              </text>
              {/* Intron backbone */}
              <line
                x1={mapX(0)}
                y1={yStruct}
                x2={mapX(g.length_bp)}
                y2={yStruct}
                stroke={token.colorBorder}
                strokeWidth={2}
              />
              {/* UTRs */}
              {(g.utr_blocks ?? []).map((u, ui) => (
                <rect
                  key={`u-${ui}`}
                  x={mapX(u.start)}
                  y={yStruct - 5}
                  width={Math.max(3, mapX(u.end) - mapX(u.start))}
                  height={10}
                  rx={2}
                  fill="#3b82f6"
                  fillOpacity={0.75}
                >
                  <title>{u.label}: {u.start}..{u.end} bp</title>
                </rect>
              ))}
              {/* CDS */}
              {(g.cds_blocks ?? []).map((c, ci) => (
                <rect
                  key={`c-${ci}`}
                  x={mapX(c.start)}
                  y={yStruct - 8}
                  width={Math.max(4, mapX(c.end) - mapX(c.start))}
                  height={16}
                  rx={3}
                  fill="#10b981"
                >
                  <title>{c.label}: {c.start}..{c.end} bp</title>
                </rect>
              ))}
              {/* Pfam domains */}
              {(g.domains ?? []).map((d, di) => {
                const sx = mapX(d.start * 3);
                const ex = mapX(Math.min(g.length_bp, d.end * 3));
                return (
                  <g key={`d-${di}`}>
                    <rect
                      x={sx}
                      y={yDom - 6}
                      width={Math.max(12, ex - sx)}
                      height={12}
                      rx={6}
                      fill="#7c3aed"
                      fillOpacity={0.85}
                    >
                      <title>Pfam {d.label}: {d.start}..{d.end} aa</title>
                    </rect>
                    <text x={sx + 4} y={yDom + 3} fill="#ffffff" fontSize={9}>
                      {d.label}
                    </text>
                  </g>
                );
              })}
              {/* MEME motifs */}
              {(g.motifs ?? []).map((m, mi) => (
                <rect
                  key={`m-${mi}`}
                  x={mapX(m.start)}
                  y={yMotif - 4}
                  width={Math.max(8, mapX(m.end) - mapX(m.start))}
                  height={8}
                  rx={2}
                  fill={PALETTE[(mi + 3) % PALETTE.length]}
                >
                  <title>{m.label}: {m.start}..{m.end}</title>
                </rect>
              ))}
            </g>
          );
        })}
        {/* Scale bar */}
        <line
          x1={labelW}
          y1={height - 20}
          x2={labelW + trackW}
          y2={height - 20}
          stroke={token.colorTextSecondary}
          strokeWidth={1}
        />
        {[0, 0.25, 0.5, 0.75, 1].map((f) => {
          const x = labelW + f * trackW;
          return (
            <g key={f}>
              <line x1={x} y1={height - 24} x2={x} y2={height - 16} stroke={token.colorTextSecondary} />
              <text x={x} y={height - 5} textAnchor="middle" fill={token.colorTextSecondary} fontSize={10}>
                {Math.round(scaleMax * f)} bp
              </text>
            </g>
          );
        })}
      </svg>
    </Card>
  );
}

/* ============================================================================
 * 3. Virtual Agarose Gel Electrophoresis SVG (Theme-Adaptive)
 * ============================================================================ */
export function VirtualGelSvg({ gel }: { gel: VirtualGelData }) {
  const { token } = theme.useToken();
  const svgRef = useRef<SVGSVGElement | null>(null);
  const lanes = gel.lanes ?? [];
  const laneW = 92;
  const padX = 54;
  const width = Math.max(360, padX * 2 + lanes.length * laneW);
  const height = 340;
  const gelTop = 52;
  const gelH = 258;
  const isDark = token.colorBgContainer.toLowerCase() !== '#ffffff';
  const gelBg = isDark ? '#0f172a' : '#18181b';
  const bandColor = isDark ? '#c4b5fd' : '#e0f2fe';

  return (
    <Card
      size="small"
      title={`虚拟琼脂糖凝胶电泳（${gel.agarose_pct}% Agarose · ${gel.ladder_name}）`}
      extra={
        <Button
          size="small"
          icon={<DownloadOutlined />}
          onClick={() => downloadSvgElement(svgRef.current, 'virtual-gel.svg')}
        >
          导出 SVG
        </Button>
      }
      styles={{ body: { padding: 12, overflowX: 'auto' } }}
    >
      <svg
        ref={svgRef}
        viewBox={`0 0 ${width} ${height}`}
        style={{ width: '100%', maxWidth: Math.max(520, width), height: 'auto', borderRadius: 10, display: 'block', margin: '0 auto' }}
        role="img"
        aria-label="虚拟琼脂糖凝胶电泳模拟图"
      >
        <defs>
          <filter id="labspace-band-glow" x="-20%" y="-80%" width="140%" height="260%">
            <feGaussianBlur stdDeviation="1.8" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>
        <rect x={0} y={0} width={width} height={height} rx={10} fill={gelBg} />
        <text x={14} y={24} fill="#94a3b8" fontSize={11}>
          (−) Cathode / Loading Wells
        </text>
        <text x={width - 14} y={height - 10} textAnchor="end" fill="#94a3b8" fontSize={11}>
          (+) Anode · {gel.agarose_pct}% Agarose
        </text>
        {lanes.map((lane, idx) => {
          const cx = padX + idx * laneW + laneW / 2;
          return (
            <g key={lane.name + idx}>
              {/* Lane title */}
              <text x={cx} y={40} textAnchor="middle" fill="#f8fafc" fontSize={11} fontWeight={600}>
                {lane.name.slice(0, 14)}
              </text>
              {/* Well */}
              <rect
                x={cx - 24}
                y={gelTop}
                width={48}
                height={7}
                rx={2}
                fill="#334155"
                stroke="#64748b"
                strokeWidth={1}
              />
              {/* Bands */}
              {(lane.bands ?? []).map((b, bi) => {
                const y = gelTop + 14 + b.y_norm * (gelH - 22);
                return (
                  <g key={`${b.size_bp}-${bi}`}>
                    <rect
                      x={cx - 23}
                      y={y - 2.5}
                      width={46}
                      height={lane.is_ladder ? 3.5 : 4.5}
                      rx={2}
                      fill={lane.is_ladder ? '#38bdf8' : bandColor}
                      fillOpacity={Math.max(0.4, b.intensity)}
                      filter="url(#labspace-band-glow)"
                    >
                      <title>{lane.name}: {b.size_bp} bp</title>
                    </rect>
                    {lane.is_ladder || (lane.bands ?? []).length <= 6 ? (
                      <text
                        x={lane.is_ladder ? cx - 28 : cx + 28}
                        y={y + 3}
                        textAnchor={lane.is_ladder ? 'end' : 'start'}
                        fill={lane.is_ladder ? '#7dd3fc' : '#cbd5e1'}
                        fontSize={9}
                      >
                        {b.size_bp}
                      </text>
                    ) : null}
                  </g>
                );
              })}
            </g>
          );
        })}
      </svg>
    </Card>
  );
}

/* ============================================================================
 * 4. Sanger 4-Channel Chromatogram & Reference Alignment SVG
 * ============================================================================ */
export function SangerTraceSvg({
  trace,
  mismatches,
  identity,
  meanQual,
}: {
  trace: SangerTraceData;
  mismatches: SangerMismatch[];
  identity: number;
  meanQual: number;
}) {
  const { token } = theme.useToken();
  const svgRef = useRef<SVGSVGElement | null>(null);
  const bases = trace.bases ?? '';
  const refAln = trace.ref_aligned ?? '';
  const nPts = Math.max(
    trace.trace_a?.length ?? 0,
    trace.trace_c?.length ?? 0,
    trace.trace_g?.length ?? 0,
    trace.trace_t?.length ?? 0,
    1,
  );
  const maxY = Math.max(
    100,
    ...(trace.trace_a ?? [0]),
    ...(trace.trace_c ?? [0]),
    ...(trace.trace_g ?? [0]),
    ...(trace.trace_t ?? [0]),
  );
  const pxPerPt = 4.2;
  const width = Math.max(640, Math.min(2600, Math.round(nPts * pxPerPt + 40)));
  const height = 250;
  const baseLineY = 212;
  const plotH = 128;

  const toPolyline = (arr: number[]) =>
    (arr ?? [])
      .map((v, i) => `${(20 + i * pxPerPt).toFixed(1)},${(baseLineY - (v / maxY) * plotH).toFixed(1)}`)
      .join(' ');

  const isDark = token.colorBgContainer.toLowerCase() !== '#ffffff';
  const gColor = isDark ? '#f59e0b' : '#334155';
  const mismatchSet = new Set((mismatches ?? []).map((m) => m.position));

  return (
    <Card
      size="small"
      title={`Sanger 四通道荧光峰图与参考序列比对（一致性 ${identity}% · 平均 Q=${meanQual}）`}
      extra={
        <Button
          size="small"
          icon={<DownloadOutlined />}
          onClick={() => downloadSvgElement(svgRef.current, 'sanger-chromatogram.svg')}
        >
          导出 SVG
        </Button>
      }
      styles={{ body: { padding: 12 } }}
    >
      <Flex gap={8} wrap style={{ marginBottom: 8 }}>
        <Tag color="green" variant="filled">A 通道</Tag>
        <Tag color="blue" variant="filled">C 通道</Tag>
        <Tag color={isDark ? 'gold' : 'default'} variant="filled">G 通道</Tag>
        <Tag color="red" variant="filled">T 通道</Tag>
        <Tag color={mismatches.length ? 'error' : 'success'} variant="filled">
          错配位点：{mismatches.length} 处
        </Tag>
      </Flex>
      <div style={{ overflowX: 'auto', border: `1px solid ${token.colorBorderSecondary}`, borderRadius: 8 }}>
        <svg
          ref={svgRef}
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          style={{ background: token.colorBgContainer, display: 'block' }}
          role="img"
          aria-label="Sanger 四通道荧光峰图"
        >
          {/* Baseline */}
          <line x1={16} y1={baseLineY} x2={width - 16} y2={baseLineY} stroke={token.colorBorderSecondary} />
          {/* 4-channel traces */}
          <polyline fill="none" stroke="#10b981" strokeWidth={1.6} points={toPolyline(trace.trace_a)} />
          <polyline fill="none" stroke="#3b82f6" strokeWidth={1.6} points={toPolyline(trace.trace_c)} />
          <polyline fill="none" stroke={gColor} strokeWidth={1.6} points={toPolyline(trace.trace_g)} />
          <polyline fill="none" stroke="#ef4444" strokeWidth={1.6} points={toPolyline(trace.trace_t)} />

          {/* Base calls, Phred bars, reference bases & mismatch badges */}
          {(trace.peaks ?? []).map((pk, idx) => {
            const x = 20 + pk * pxPerPt;
            const b = bases[idx] ?? '';
            const r = refAln[idx] ?? '';
            const q = trace.quals?.[idx] ?? 0;
            const isMis = mismatchSet.has(idx + 1);
            const qH = Math.min(24, (q / 50) * 24);
            return (
              <g key={idx}>
                {isMis ? (
                  <rect x={x - 7} y={10} width={14} height={baseLineY - 10} fill="#ef4444" fillOpacity={0.14} />
                ) : null}
                {/* Quality mini bar */}
                <rect
                  x={x - 3}
                  y={42 - qH}
                  width={6}
                  height={qH}
                  rx={1}
                  fill={q >= 30 ? '#10b981' : q >= 20 ? '#f59e0b' : '#ef4444'}
                  fillOpacity={0.7}
                >
                  <title>Pos {idx + 1}: Read={b} / Ref={r} / Q={q}</title>
                </rect>
                {/* Called base */}
                <text
                  x={x}
                  y={58}
                  textAnchor="middle"
                  fontSize={11}
                  fontWeight={700}
                  fill={isMis ? '#ef4444' : token.colorText}
                >
                  {b}
                </text>
                {/* Ref base */}
                <text
                  x={x}
                  y={74}
                  textAnchor="middle"
                  fontSize={10}
                  fill={isMis ? '#ef4444' : token.colorTextSecondary}
                >
                  {r || '.'}
                </text>
                {(idx + 1) % 5 === 0 ? (
                  <text x={x} y={232} textAnchor="middle" fontSize={9} fill={token.colorTextSecondary}>
                    {idx + 1}
                  </text>
                ) : null}
              </g>
            );
          })}
        </svg>
      </div>
    </Card>
  );
}

/* ============================================================================
 * 5. Circular / Linear Dual-View GJSON Vector Map + AI Tool Calling Closed Loop
 * ============================================================================ */
export function VectorMapEditorCard({
  gjson,
  onRunAIDesign,
  onApplyFeature,
  embedded = false,
}: {
  gjson: GJSONRecord;
  onRunAIDesign: (params: { sequence: string; start: number; end: number; task: string }) => Promise<AIDesignResponse>;
  onApplyFeature: (feat: GJSONFeature) => void;
  /** 嵌入外层工作台时不再套一层 Card，避免卡片套卡片的视觉噪音。 */
  embedded?: boolean;
}) {
  const { token } = theme.useToken();
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [viewMode, setViewMode] = useState<'circular' | 'linear'>(
    gjson.topology === 'linear' ? 'linear' : 'circular',
  );
  const [selStart, setSelStart] = useState<number>(1);
  const [selEnd, setSelEnd] = useState<number>(Math.min(gjson.length || 1, Math.max(40, Math.min(200, gjson.length || 1))));
  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [aiTask, setAiTask] = useState<string>('design_sgrna');
  const [aiBusy, setAiBusy] = useState<boolean>(false);
  const [aiResp, setAiResp] = useState<AIDesignResponse | null>(null);
  const [aiErr, setAiErr] = useState<string>('');
  const [appliedIds, setAppliedIds] = useState<Record<string, boolean>>({});

  const len = Math.max(1, gjson.length || gjson.sequence.length || 1);
  const singleCutters = useMemo(
    () => (gjson.enzymes ?? []).filter((e) => e.single_cutter).slice(0, 12),
    [gjson.enzymes],
  );

  const handleRunAI = async () => {
    setAiBusy(true);
    setAiErr('');
    try {
      const resp = await onRunAIDesign({
        sequence: gjson.sequence,
        start: Math.max(1, Math.min(selStart, len)),
        end: Math.max(1, Math.min(selEnd, len)),
        task: aiTask,
      });
      setAiResp(resp);
    } catch (e) {
      setAiErr(e instanceof Error ? e.message : String(e));
    } finally {
      setAiBusy(false);
    }
  };

  const handleApply = (feat: GJSONFeature) => {
    onApplyFeature(feat);
    setAppliedIds((prev) => ({ ...prev, [feat.id]: true }));
  };

  const cx = 240;
  const cy = 210;
  const rMain = 128;

  const titleNode = (
    <Flex gap={8} align="center" wrap>
      <span>{gjson.name}</span>
      <Tag color="purple" variant="filled">{gjson.topology === 'linear' ? '线性' : '环形'}</Tag>
      <Tag color="cyan" variant="filled">{len} bp · GC {gjson.gc_pct}%</Tag>
      <Tag variant="filled">{(gjson.features ?? []).length} Features</Tag>
    </Flex>
  );
  const extraNode = (
    <Flex gap={8} wrap>
          <Button size="small" type="primary" icon={<RobotOutlined />} onClick={() => setAiModalOpen(true)}>
            AI 设计
          </Button>

      <Segmented
        size="small"
        value={viewMode}
        onChange={(v) => setViewMode(v as 'circular' | 'linear')}
        options={[
          { label: '环形视图', value: 'circular' },
          { label: '线性视图', value: 'linear' },
        ]}
      />
      <Button
        size="small"
        icon={<DownloadOutlined />}
        onClick={() => downloadSvgElement(svgRef.current, `${gjson.name || 'plasmid'}.svg`)}
      >
        导出 SVG
      </Button>
      <Button
        size="small"
        icon={<DownloadOutlined />}
        onClick={() =>
          triggerTextDownload(
            `${gjson.name || 'plasmid'}.gjson.json`,
            JSON.stringify(gjson, null, 2),
            'application/json;charset=utf-8',
          )
        }
      >
        导出 GJSON
      </Button>
    </Flex>
  );

  if (embedded) {
    return (
      <Flex vertical gap={10}>
        <Flex justify="flex-end" align="center" wrap gap={8}>
          {extraNode}
        </Flex>
        <Row gutter={[16, 16]}>
        <Col xs={24}>
          {viewMode === 'circular' ? (
            <svg
              ref={svgRef}
              viewBox="0 0 480 420"
              style={{ width: '100%', maxWidth: 560, height: 'auto', background: token.colorBgContainer, borderRadius: 8, display: 'block', margin: '0 auto' }}
              role="img"
              aria-label="环形 GJSON 质粒图谱"
            >
              {/* Selection arc highlight */}
              {selEnd > selStart ? (
                <path
                  d={describeArc(
                    cx,
                    cy,
                    rMain,
                    -Math.PI / 2 + ((selStart - 1) / len) * Math.PI * 2,
                    -Math.PI / 2 + (Math.min(len, selEnd) / len) * Math.PI * 2,
                  )}
                  fill="none"
                  stroke="#7c3aed"
                  strokeOpacity={0.22}
                  strokeWidth={28}
                />
              ) : null}
              {/* Plasmid backbone */}
              <circle cx={cx} cy={cy} r={rMain} fill="none" stroke={token.colorBorder} strokeWidth={3} />
              {/* Single cutter restriction ticks */}
              {singleCutters.map((enz) => {
                const pos = enz.positions[0] ?? 1;
                const ang = -Math.PI / 2 + ((pos - 1) / len) * Math.PI * 2;
                const [x1, y1] = polarToXY(cx, cy, rMain + 8, ang);
                const [x2, y2] = polarToXY(cx, cy, rMain + 20, ang);
                const [tx, ty] = polarToXY(cx, cy, rMain + 36, ang);
                return (
                  <g key={enz.name}>
                    <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={token.colorTextSecondary} strokeWidth={1.2} />
                    <text
                      x={tx}
                      y={ty}
                      textAnchor="middle"
                      dominantBaseline="central"
                      fill={token.colorTextSecondary}
                      fontSize={9}
                    >
                      {enz.name} ({pos})
                    </text>
                  </g>
                );
              })}
              {/* Feature arcs */}
              {(gjson.features ?? []).map((f, idx) => {
                const a1 = -Math.PI / 2 + (Math.max(0, f.start - 1) / len) * Math.PI * 2;
                const a2 = -Math.PI / 2 + (Math.min(len, Math.max(f.start + 1, f.end)) / len) * Math.PI * 2;
                const rTrack = rMain + (idx % 2 === 0 ? -12 : 12);
                const col = featureColor(f.type, f.color);
                const mid = (a1 + a2) / 2;
                const [lx, ly] = polarToXY(cx, cy, rTrack - (idx % 2 === 0 ? 18 : -18), mid);
                return (
                  <g
                    key={f.id || `${f.name}-${idx}`}
                    style={{ cursor: 'pointer' }}
                    onClick={() => {
                      setSelStart(f.start);
                      setSelEnd(f.end);
                    }}
                  >
                    <path d={describeArc(cx, cy, rTrack, a1, a2)} fill="none" stroke={col} strokeWidth={9} strokeLinecap="round">
                      <title>
                        {f.name} ({f.type}) {f.start}..{f.end} ({f.strand > 0 ? '+' : '-'})
                      </title>
                    </path>
                    <text x={lx} y={ly} textAnchor="middle" fill={token.colorText} fontSize={9.5} fontWeight={600}>
                      {f.name.slice(0, 14)}
                    </text>
                  </g>
                );
              })}
              <text x={cx} y={cy - 8} textAnchor="middle" fill={token.colorText} fontSize={14} fontWeight={700}>
                {gjson.name}
              </text>
              <text x={cx} y={cy + 12} textAnchor="middle" fill={token.colorTextSecondary} fontSize={11}>
                {len} bp · GC {gjson.gc_pct}%
              </text>
              <text x={cx} y={cy + 28} textAnchor="middle" fill="#7c3aed" fontSize={10}>
                选区 [{selStart}..{selEnd}]
              </text>
            </svg>
          ) : (
            <svg
              ref={svgRef}
              viewBox="0 0 600 220"
              style={{ width: '100%', height: 'auto', background: token.colorBgContainer, borderRadius: 8 }}
              role="img"
              aria-label="线性 GJSON 质粒图谱"
            >
              {/* Selection region */}
              <rect
                x={30 + ((selStart - 1) / len) * 540}
                y={58}
                width={Math.max(4, ((selEnd - selStart + 1) / len) * 540)}
                height={84}
                fill="#7c3aed"
                fillOpacity={0.14}
                rx={4}
              />
              {/* Backbone */}
              <line x1={30} y1={100} x2={570} y2={100} stroke={token.colorBorder} strokeWidth={3} />
              {/* Single cutters */}
              {singleCutters.map((enz) => {
                const pos = enz.positions[0] ?? 1;
                const x = 30 + ((pos - 1) / len) * 540;
                return (
                  <g key={enz.name}>
                    <line x1={x} y1={66} x2={x} y2={100} stroke={token.colorTextSecondary} strokeWidth={1} strokeDasharray="2 2" />
                    <text x={x} y={56} textAnchor="middle" fill={token.colorTextSecondary} fontSize={9}>
                      {enz.name}
                    </text>
                  </g>
                );
              })}
              {/* Feature tracks */}
              {(gjson.features ?? []).map((f, idx) => {
                const x1 = 30 + ((f.start - 1) / len) * 540;
                const w = Math.max(8, ((f.end - f.start + 1) / len) * 540);
                const y = idx % 2 === 0 ? 84 : 108;
                const col = featureColor(f.type, f.color);
                return (
                  <g
                    key={f.id || idx}
                    style={{ cursor: 'pointer' }}
                    onClick={() => {
                      setSelStart(f.start);
                      setSelEnd(f.end);
                    }}
                  >
                    <rect x={x1} y={y} width={w} height={14} rx={4} fill={col}>
                      <title>{f.name} ({f.type}) {f.start}..{f.end}</title>
                    </rect>
                    <text x={x1 + w / 2} y={y + 26} textAnchor="middle" fill={token.colorText} fontSize={9.5}>
                      {f.name.slice(0, 12)}
                    </text>
                  </g>
                );
              })}
              {/* Ruler */}
              {[0, 0.25, 0.5, 0.75, 1].map((t) => {
                const x = 30 + t * 540;
                return (
                  <g key={t}>
                    <line x1={x} y1={174} x2={x} y2={182} stroke={token.colorTextSecondary} />
                    <text x={x} y={198} textAnchor="middle" fill={token.colorTextSecondary} fontSize={10}>
                      {Math.round(len * t)} bp
                    </text>
                  </g>
                );
              })}
            </svg>
          )}
        </Col>

        <Modal
        open={aiModalOpen}
        onCancel={() => setAiModalOpen(false)}
        footer={null}
        title="AI 读写图谱闭环（选区 Tool Calling）"
        width={720}
        destroyOnHidden
      >
        <Flex vertical gap={10}>
            <Card
              size="small"
              title={
                <Flex gap={6} align="center">
                  <RobotOutlined style={{ color: '#7c3aed' }} />
                  <span>AI 读写图谱闭环（选区 Tool Calling）</span>
                </Flex>
              }
              styles={{ body: { padding: 10 } }}
            >
              <Flex vertical gap={8}>
                <Flex gap={8} align="center" wrap>
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>选区坐标：</Typography.Text>
                  <InputNumber
                    size="small"
                    min={1}
                    max={len}
                    value={selStart}
                    onChange={(v) => setSelStart(Number(v ?? 1))}
                    style={{ width: 84 }}
                    aria-label="选区起点"
                  />
                  <span aria-hidden>..</span>
                  <InputNumber
                    size="small"
                    min={1}
                    max={len}
                    value={selEnd}
                    onChange={(v) => setSelEnd(Number(v ?? len))}
                    style={{ width: 84 }}
                    aria-label="选区终点"
                  />
                  <Typography.Text type="secondary" style={{ fontSize: 11 }}>
                    ({Math.max(0, selEnd - selStart + 1)} bp)
                  </Typography.Text>
                </Flex>
                <Flex gap={8} wrap>
                  <Select
                    size="small"
                    value={aiTask}
                    onChange={setAiTask}
                    aria-label="AI 选区任务"
                    style={{ flex: 1, minWidth: 160 }}
                    options={[
                      { label: '设计 SpCas9 sgRNA (NGG)', value: 'design_sgrna' },
                      { label: '预测开放阅读框 (ORF)', value: 'predict_orf' },
                      { label: '设计扩增引物对 (PCR)', value: 'design_primers' },
                    ]}
                  />
                  <Button
                    size="small"
                    type="primary"
                    icon={<ThunderboltOutlined />}
                    loading={aiBusy}
                    onClick={() => void handleRunAI()}
                  >
                    运行 AI 设计
                  </Button>
                  <Button
                    size="small"
                    icon={<RobotOutlined />}
                    onClick={() =>
                      openGlobalAgentCopilot({
                        prompt: `我正在编辑质粒「${gjson.name}」（${len} bp, ${gjson.topology}），当前选中区间 [${selStart}..${selEnd}]，序列片段为 ${gjson.sequence.slice(selStart - 1, Math.min(selEnd, selStart + 119))}。请结合现有 ${(gjson.features ?? []).length} 个 Feature 帮我评估克隆与编辑策略。`,
                      })
                    }
                  >
                    问 AI 助手
                  </Button>
                </Flex>

                {aiErr ? <Alert type="error" showIcon title={aiErr} /> : null}
                {aiResp ? (
                  <Flex vertical gap={6}>
                    <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                      {aiResp.summary}
                    </Typography.Text>
                    {(aiResp.candidates ?? []).slice(0, 5).map((cand) => {
                      const applied = Boolean(appliedIds[cand.feature_to_apply.id]);
                      return (
                        <Card
                          key={cand.feature_to_apply.id}
                          size="small"
                          styles={{ body: { padding: '6px 10px' } }}
                        >
                          <Flex align="center" justify="space-between" gap={8} wrap>
                            <Flex vertical gap={2} style={{ minWidth: 0, flex: 1 }}>
                              <Flex gap={6} align="center" wrap>
                                <Typography.Text strong style={{ fontSize: 12 }}>
                                  #{cand.rank} {cand.label}
                                </Typography.Text>
                                <Tag color="purple" variant="filled" style={{ marginInlineEnd: 0, fontSize: 11 }}>
                                  Score {cand.score}
                                </Tag>
                              </Flex>
                              <Typography.Text code style={{ fontSize: 11 }} ellipsis>
                                {cand.sequence}
                              </Typography.Text>
                              <Typography.Text type="secondary" style={{ fontSize: 11 }}>
                                {cand.detail}
                              </Typography.Text>
                            </Flex>
                            <Button
                              size="small"
                              type={applied ? 'default' : 'primary'}
                              disabled={applied}
                              icon={<PlusCircleOutlined />}
                              onClick={() => handleApply(cand.feature_to_apply)}
                            >
                              {applied ? '已写入图谱' : '应用到图谱'}
                            </Button>
                          </Flex>
                        </Card>
                      );
                    })}
                  </Flex>
                ) : (
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    点击图谱上任意 Feature 可自动填充坐标，或直接输入 [start, end] 调用 Go 引擎生成 sgRNA / ORF / 引物并一键写入质粒图谱。
                  </Typography.Text>
                )}
              </Flex>
            </Card>
          </Flex>
      </Modal>
      </Row>
      </Flex>
    );
  }

  return (
    <Card
      size="small"
      title={titleNode}
      extra={extraNode}
      styles={{ body: { padding: 12 } }}
    >
      <Row gutter={[16, 16]}>
        <Col xs={24}>
          {viewMode === 'circular' ? (
            <svg
              ref={svgRef}
              viewBox="0 0 480 420"
              style={{ width: '100%', maxWidth: 560, height: 'auto', background: token.colorBgContainer, borderRadius: 8, display: 'block', margin: '0 auto' }}
              role="img"
              aria-label="环形 GJSON 质粒图谱"
            >
              {/* Selection arc highlight */}
              {selEnd > selStart ? (
                <path
                  d={describeArc(
                    cx,
                    cy,
                    rMain,
                    -Math.PI / 2 + ((selStart - 1) / len) * Math.PI * 2,
                    -Math.PI / 2 + (Math.min(len, selEnd) / len) * Math.PI * 2,
                  )}
                  fill="none"
                  stroke="#7c3aed"
                  strokeOpacity={0.22}
                  strokeWidth={28}
                />
              ) : null}
              {/* Plasmid backbone */}
              <circle cx={cx} cy={cy} r={rMain} fill="none" stroke={token.colorBorder} strokeWidth={3} />
              {/* Single cutter restriction ticks */}
              {singleCutters.map((enz) => {
                const pos = enz.positions[0] ?? 1;
                const ang = -Math.PI / 2 + ((pos - 1) / len) * Math.PI * 2;
                const [x1, y1] = polarToXY(cx, cy, rMain + 8, ang);
                const [x2, y2] = polarToXY(cx, cy, rMain + 20, ang);
                const [tx, ty] = polarToXY(cx, cy, rMain + 36, ang);
                return (
                  <g key={enz.name}>
                    <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={token.colorTextSecondary} strokeWidth={1.2} />
                    <text
                      x={tx}
                      y={ty}
                      textAnchor="middle"
                      dominantBaseline="central"
                      fill={token.colorTextSecondary}
                      fontSize={9}
                    >
                      {enz.name} ({pos})
                    </text>
                  </g>
                );
              })}
              {/* Feature arcs */}
              {(gjson.features ?? []).map((f, idx) => {
                const a1 = -Math.PI / 2 + (Math.max(0, f.start - 1) / len) * Math.PI * 2;
                const a2 = -Math.PI / 2 + (Math.min(len, Math.max(f.start + 1, f.end)) / len) * Math.PI * 2;
                const rTrack = rMain + (idx % 2 === 0 ? -12 : 12);
                const col = featureColor(f.type, f.color);
                const mid = (a1 + a2) / 2;
                const [lx, ly] = polarToXY(cx, cy, rTrack - (idx % 2 === 0 ? 18 : -18), mid);
                return (
                  <g
                    key={f.id || `${f.name}-${idx}`}
                    style={{ cursor: 'pointer' }}
                    onClick={() => {
                      setSelStart(f.start);
                      setSelEnd(f.end);
                    }}
                  >
                    <path d={describeArc(cx, cy, rTrack, a1, a2)} fill="none" stroke={col} strokeWidth={9} strokeLinecap="round">
                      <title>
                        {f.name} ({f.type}) {f.start}..{f.end} ({f.strand > 0 ? '+' : '-'})
                      </title>
                    </path>
                    <text x={lx} y={ly} textAnchor="middle" fill={token.colorText} fontSize={9.5} fontWeight={600}>
                      {f.name.slice(0, 14)}
                    </text>
                  </g>
                );
              })}
              <text x={cx} y={cy - 8} textAnchor="middle" fill={token.colorText} fontSize={14} fontWeight={700}>
                {gjson.name}
              </text>
              <text x={cx} y={cy + 12} textAnchor="middle" fill={token.colorTextSecondary} fontSize={11}>
                {len} bp · GC {gjson.gc_pct}%
              </text>
              <text x={cx} y={cy + 28} textAnchor="middle" fill="#7c3aed" fontSize={10}>
                选区 [{selStart}..{selEnd}]
              </text>
            </svg>
          ) : (
            <svg
              ref={svgRef}
              viewBox="0 0 600 220"
              style={{ width: '100%', height: 'auto', background: token.colorBgContainer, borderRadius: 8 }}
              role="img"
              aria-label="线性 GJSON 质粒图谱"
            >
              {/* Selection region */}
              <rect
                x={30 + ((selStart - 1) / len) * 540}
                y={58}
                width={Math.max(4, ((selEnd - selStart + 1) / len) * 540)}
                height={84}
                fill="#7c3aed"
                fillOpacity={0.14}
                rx={4}
              />
              {/* Backbone */}
              <line x1={30} y1={100} x2={570} y2={100} stroke={token.colorBorder} strokeWidth={3} />
              {/* Single cutters */}
              {singleCutters.map((enz) => {
                const pos = enz.positions[0] ?? 1;
                const x = 30 + ((pos - 1) / len) * 540;
                return (
                  <g key={enz.name}>
                    <line x1={x} y1={66} x2={x} y2={100} stroke={token.colorTextSecondary} strokeWidth={1} strokeDasharray="2 2" />
                    <text x={x} y={56} textAnchor="middle" fill={token.colorTextSecondary} fontSize={9}>
                      {enz.name}
                    </text>
                  </g>
                );
              })}
              {/* Feature tracks */}
              {(gjson.features ?? []).map((f, idx) => {
                const x1 = 30 + ((f.start - 1) / len) * 540;
                const w = Math.max(8, ((f.end - f.start + 1) / len) * 540);
                const y = idx % 2 === 0 ? 84 : 108;
                const col = featureColor(f.type, f.color);
                return (
                  <g
                    key={f.id || idx}
                    style={{ cursor: 'pointer' }}
                    onClick={() => {
                      setSelStart(f.start);
                      setSelEnd(f.end);
                    }}
                  >
                    <rect x={x1} y={y} width={w} height={14} rx={4} fill={col}>
                      <title>{f.name} ({f.type}) {f.start}..{f.end}</title>
                    </rect>
                    <text x={x1 + w / 2} y={y + 26} textAnchor="middle" fill={token.colorText} fontSize={9.5}>
                      {f.name.slice(0, 12)}
                    </text>
                  </g>
                );
              })}
              {/* Ruler */}
              {[0, 0.25, 0.5, 0.75, 1].map((t) => {
                const x = 30 + t * 540;
                return (
                  <g key={t}>
                    <line x1={x} y1={174} x2={x} y2={182} stroke={token.colorTextSecondary} />
                    <text x={x} y={198} textAnchor="middle" fill={token.colorTextSecondary} fontSize={10}>
                      {Math.round(len * t)} bp
                    </text>
                  </g>
                );
              })}
            </svg>
          )}
        </Col>

        <Modal
        open={aiModalOpen}
        onCancel={() => setAiModalOpen(false)}
        footer={null}
        title="AI 读写图谱闭环（选区 Tool Calling）"
        width={720}
        destroyOnHidden
      >
        <Flex vertical gap={10}>
            <Card
              size="small"
              title={
                <Flex gap={6} align="center">
                  <RobotOutlined style={{ color: '#7c3aed' }} />
                  <span>AI 读写图谱闭环（选区 Tool Calling）</span>
                </Flex>
              }
              styles={{ body: { padding: 10 } }}
            >
              <Flex vertical gap={8}>
                <Flex gap={8} align="center" wrap>
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>选区坐标：</Typography.Text>
                  <InputNumber
                    size="small"
                    min={1}
                    max={len}
                    value={selStart}
                    onChange={(v) => setSelStart(Number(v ?? 1))}
                    style={{ width: 84 }}
                    aria-label="选区起点"
                  />
                  <span aria-hidden>..</span>
                  <InputNumber
                    size="small"
                    min={1}
                    max={len}
                    value={selEnd}
                    onChange={(v) => setSelEnd(Number(v ?? len))}
                    style={{ width: 84 }}
                    aria-label="选区终点"
                  />
                  <Typography.Text type="secondary" style={{ fontSize: 11 }}>
                    ({Math.max(0, selEnd - selStart + 1)} bp)
                  </Typography.Text>
                </Flex>
                <Flex gap={8} wrap>
                  <Select
                    size="small"
                    value={aiTask}
                    onChange={setAiTask}
                    aria-label="AI 选区任务"
                    style={{ flex: 1, minWidth: 160 }}
                    options={[
                      { label: '设计 SpCas9 sgRNA (NGG)', value: 'design_sgrna' },
                      { label: '预测开放阅读框 (ORF)', value: 'predict_orf' },
                      { label: '设计扩增引物对 (PCR)', value: 'design_primers' },
                    ]}
                  />
                  <Button
                    size="small"
                    type="primary"
                    icon={<ThunderboltOutlined />}
                    loading={aiBusy}
                    onClick={() => void handleRunAI()}
                  >
                    运行 AI 设计
                  </Button>
                  <Button
                    size="small"
                    icon={<RobotOutlined />}
                    onClick={() =>
                      openGlobalAgentCopilot({
                        prompt: `我正在编辑质粒「${gjson.name}」（${len} bp, ${gjson.topology}），当前选中区间 [${selStart}..${selEnd}]，序列片段为 ${gjson.sequence.slice(selStart - 1, Math.min(selEnd, selStart + 119))}。请结合现有 ${(gjson.features ?? []).length} 个 Feature 帮我评估克隆与编辑策略。`,
                      })
                    }
                  >
                    问 AI 助手
                  </Button>
                </Flex>

                {aiErr ? <Alert type="error" showIcon title={aiErr} /> : null}
                {aiResp ? (
                  <Flex vertical gap={6}>
                    <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                      {aiResp.summary}
                    </Typography.Text>
                    {(aiResp.candidates ?? []).slice(0, 5).map((cand) => {
                      const applied = Boolean(appliedIds[cand.feature_to_apply.id]);
                      return (
                        <Card
                          key={cand.feature_to_apply.id}
                          size="small"
                          styles={{ body: { padding: '6px 10px' } }}
                        >
                          <Flex align="center" justify="space-between" gap={8} wrap>
                            <Flex vertical gap={2} style={{ minWidth: 0, flex: 1 }}>
                              <Flex gap={6} align="center" wrap>
                                <Typography.Text strong style={{ fontSize: 12 }}>
                                  #{cand.rank} {cand.label}
                                </Typography.Text>
                                <Tag color="purple" variant="filled" style={{ marginInlineEnd: 0, fontSize: 11 }}>
                                  Score {cand.score}
                                </Tag>
                              </Flex>
                              <Typography.Text code style={{ fontSize: 11 }} ellipsis>
                                {cand.sequence}
                              </Typography.Text>
                              <Typography.Text type="secondary" style={{ fontSize: 11 }}>
                                {cand.detail}
                              </Typography.Text>
                            </Flex>
                            <Button
                              size="small"
                              type={applied ? 'default' : 'primary'}
                              disabled={applied}
                              icon={<PlusCircleOutlined />}
                              onClick={() => handleApply(cand.feature_to_apply)}
                            >
                              {applied ? '已写入图谱' : '应用到图谱'}
                            </Button>
                          </Flex>
                        </Card>
                      );
                    })}
                  </Flex>
                ) : (
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    点击图谱上任意 Feature 可自动填充坐标，或直接输入 [start, end] 调用 Go 引擎生成 sgRNA / ORF / 引物并一键写入质粒图谱。
                  </Typography.Text>
                )}
              </Flex>
            </Card>
          </Flex>
      </Modal>
      </Row>
    </Card>
  );
}

/* ============================================================================
 * 6. Streaming NGS FASTQ(.gz) QC Curve + Cursor Paginated Read Viewer
 * ============================================================================ */
export function FastqStreamPreviewCard({
  data,
  onPageChange,
}: {
  data: FastqStreamData;
  onPageChange?: (nextOffset: number) => void;
}) {
  const { token } = theme.useToken();
  const svgRef = useRef<SVGSVGElement | null>(null);
  const pts = data.per_base_qual ?? [];
  const w = 560;
  const h = 150;
  const maxPos = Math.max(1, pts.length);
  const poly = pts
    .map((p, i) => {
      const x = 36 + (i / Math.max(1, maxPos - 1)) * (w - 52);
      const y = h - 22 - (Math.min(42, p.mean_q) / 42) * (h - 36);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  const yQ30 = h - 22 - (30 / 42) * (h - 36);
  const yQ20 = h - 22 - (20 / 42) * (h - 36);

  return (
    <Card
      size="small"
      title={
        <Flex gap={8} align="center" wrap>
          <span>NGS FASTQ 免解压流式质控与游标分页</span>
          <Tag color={data.compressed ? 'purple' : 'cyan'} variant="filled">
            {data.compressed ? 'Gzip 流式直读' : '明文 FASTQ'}
          </Tag>
        </Flex>
      }
      extra={
        <Flex gap={6}>
          {onPageChange ? (
            <>
              <Tooltip title="上一页游标">
                <Button
                  size="small"
                  icon={<LeftOutlined />}
                  disabled={data.offset <= 0}
                  onClick={() => onPageChange(Math.max(0, data.offset - data.limit))}
                >
                  上一页
                </Button>
              </Tooltip>
              <Tooltip title="下一页游标">
                <Button
                  size="small"
                  icon={<RightOutlined />}
                  disabled={!data.has_more}
                  onClick={() => onPageChange(data.next_offset)}
                >
                  下一页
                </Button>
              </Tooltip>
            </>
          ) : null}
          <Button
            size="small"
            icon={<DownloadOutlined />}
            onClick={() => downloadSvgElement(svgRef.current, 'fastq-qc-curve.svg')}
          >
            导出 QC 图
          </Button>
        </Flex>
      }
      styles={{ body: { padding: 12 } }}
    >
      <Flex vertical gap={12}>
        <Row gutter={[12, 8]}>
          <Col xs={12} sm={6}><Statistic title="总 Reads" value={data.total_reads} /></Col>
          <Col xs={12} sm={6}><Statistic title="Q30 比例" value={data.q30_pct} suffix="%" /></Col>
          <Col xs={12} sm={6}><Statistic title="Q20 比例" value={data.q20_pct} suffix="%" /></Col>
          <Col xs={12} sm={6}><Statistic title="平均长度 / GC" value={`${data.mean_len} bp · ${data.mean_gc}%`} /></Col>
        </Row>

        {pts.length > 0 ? (
          <svg
            ref={svgRef}
            viewBox={`0 0 ${w} ${h}`}
            style={{ width: '100%', maxHeight: 165, background: token.colorBgContainer, borderRadius: 8, border: `1px solid ${token.colorBorderSecondary}` }}
            role="img"
            aria-label="FASTQ Per-Base Phred Quality 曲线"
          >
            <line x1={36} y1={yQ30} x2={w - 16} y2={yQ30} stroke="#10b981" strokeDasharray="4 3" strokeWidth={1} />
            <text x={32} y={yQ30 + 3} textAnchor="end" fill="#10b981" fontSize={9}>Q30</text>
            <line x1={36} y1={yQ20} x2={w - 16} y2={yQ20} stroke="#f59e0b" strokeDasharray="4 3" strokeWidth={1} />
            <text x={32} y={yQ20 + 3} textAnchor="end" fill="#f59e0b" fontSize={9}>Q20</text>
            <polyline fill="none" stroke="#7c3aed" strokeWidth={2.2} points={poly} />
            <text x={w / 2} y={h - 4} textAnchor="middle" fill={token.colorTextSecondary} fontSize={10}>
              Read Position (1..{pts.length} bp) · Mean Phred Quality
            </text>
          </svg>
        ) : null}

        <Table
          size="small"
          pagination={false}
          scroll={{ x: true }}
          rowKey="index"
          dataSource={data.reads ?? []}
          columns={[
            { title: '#', dataIndex: 'index', width: 56 },
            { title: 'Read ID', dataIndex: 'id', width: 160, ellipsis: true },
            { title: '长度', dataIndex: 'length', width: 68 },
            { title: 'GC%', dataIndex: 'gc_pct', width: 72 },
            { title: 'Mean Q', dataIndex: 'mean_q', width: 76 },
            {
              title: '序列片段',
              dataIndex: 'seq',
              ellipsis: true,
              render: (v: string) => <Typography.Text code style={{ fontSize: 11 }}>{v}</Typography.Text>,
            },
          ]}
        />
      </Flex>
    </Card>
  );
}
