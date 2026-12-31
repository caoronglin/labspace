import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Flex, Segmented, Slider, Space, Switch, Tag, Tooltip, Typography, theme } from 'antd';
import { ReloadOutlined, ZoomInOutlined, ZoomOutOutlined } from '@ant-design/icons';
import type { GJSONFeature, GJSONRecord } from './BioToolsVisualizers';
import { featureColor, featureTypeLabel } from './plasmidUtils';

export interface SelectionRange {
  start: number;
  end: number;
}

interface Props {
  gjson: GJSONRecord;
  selection: SelectionRange;
  selectedFeatureId: string | null;
  onSelectRange: (start: number, end: number, extend: boolean) => void;
  onSelectFeature: (feature: GJSONFeature) => void;
  svgRef?: React.RefObject<SVGSVGElement | null>;
}

const CIRC_VIEW = { w: 480, h: 420, cx: 240, cy: 210, r: 128 };
const LIN_VIEW = { w: 600, h: 236, cx: 300, cy: 118, left: 30, right: 570, span: 540 };

function polarToXY(cx: number, cy: number, r: number, angle: number): [number, number] {
  return [cx + r * Math.cos(angle), cy + r * Math.sin(angle)];
}

function describeArc(cx: number, cy: number, r: number, a1: number, a2: number): string {
  const [x1, y1] = polarToXY(cx, cy, r, a1);
  const [x2, y2] = polarToXY(cx, cy, r, a2);
  const large = a2 - a1 > Math.PI ? 1 : 0;
  return `M ${x1} ${y1} A ${r} ${r} 0 ${large} 1 ${x2} ${y2}`;
}

export default function PlasmidMapViewer({
  gjson,
  selection,
  selectedFeatureId,
  onSelectRange,
  onSelectFeature,
  svgRef,
}: Props) {
  const { token } = theme.useToken();
  const [viewMode, setViewMode] = useState<'circular' | 'linear'>(
    gjson.topology === 'linear' ? 'linear' : 'circular',
  );
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [showCutsites, setShowCutsites] = useState(true);
  const [dragging, setDragging] = useState(false);
  const localSvgRef = useRef<SVGSVGElement | null>(null);
  const dragRef = useRef<{ x: number; y: number; panX: number; panY: number; moved: boolean } | null>(null);
  const len = Math.max(1, gjson.length || gjson.sequence.length || 1);

  useEffect(() => {
    setViewMode(gjson.topology === 'linear' ? 'linear' : 'circular');
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, [gjson.name, gjson.topology]);

  const singleCutters = useMemo(
    () => (gjson.enzymes ?? []).filter((e) => e.single_cutter).slice(0, 14),
    [gjson.enzymes],
  );
  const features = gjson.features ?? [];
  const view = viewMode === 'circular' ? CIRC_VIEW : LIN_VIEW;

  const resetView = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const setSvgRef = (node: SVGSVGElement | null) => {
    localSvgRef.current = node;
    if (svgRef) svgRef.current = node;
  };

  const toMapPoint = (clientX: number, clientY: number): { x: number; y: number } | null => {
    const svg = localSvgRef.current;
    if (!svg) return null;
    const ctm = svg.getScreenCTM();
    if (!ctm) return null;
    const pt = svg.createSVGPoint();
    pt.x = clientX;
    pt.y = clientY;
    const mapped = pt.matrixTransform(ctm.inverse());
    // Inverse of group transform: translate(pan) translate(center) scale(zoom) translate(-center)
    const x = (mapped.x - pan.x - view.cx) / zoom + view.cx;
    const y = (mapped.y - pan.y - view.cy) / zoom + view.cy;
    return { x, y };
  };

  const pickPosition = (clientX: number, clientY: number): number | null => {
    const point = toMapPoint(clientX, clientY);
    if (!point) return null;
    if (viewMode === 'circular') {
      const dx = point.x - CIRC_VIEW.cx;
      const dy = point.y - CIRC_VIEW.cy;
      const dist = Math.hypot(dx, dy);
      if (dist < 24 || dist > CIRC_VIEW.r + 66) return null;
      let angle = Math.atan2(dy, dx) + Math.PI / 2;
      if (angle < 0) angle += Math.PI * 2;
      return Math.max(1, Math.min(len, Math.floor((angle / (Math.PI * 2)) * len) + 1));
    }
    if (point.x < LIN_VIEW.left - 10 || point.x > LIN_VIEW.right + 10) return null;
    return Math.max(1, Math.min(len, Math.floor(((point.x - LIN_VIEW.left) / LIN_VIEW.span) * len) + 1));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { x: e.clientX, y: e.clientY, panX: pan.x, panY: pan.y, moved: false };
    setDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 4) return;
    drag.moved = true;
    const svg = localSvgRef.current;
    const rect = svg?.getBoundingClientRect();
    const scaleX = rect ? view.w / Math.max(1, rect.width) : 1;
    const scaleY = rect ? view.h / Math.max(1, rect.height) : 1;
    setPan({ x: drag.panX + dx * scaleX, y: drag.panY + dy * scaleY });
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    dragRef.current = null;
    setDragging(false);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (!drag || drag.moved) return;
    const pos = pickPosition(e.clientX, e.clientY);
    if (pos != null) onSelectRange(pos, pos, e.shiftKey);
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    setZoom((z) => Math.max(0.8, Math.min(3, Number((z - Math.sign(e.deltaY) * 0.12).toFixed(2)))));
  };

  const transform = `translate(${pan.x} ${pan.y}) translate(${view.cx} ${view.cy}) scale(${zoom}) translate(${-view.cx} ${-view.cy})`;
  const selectedRangeText = `${selection.start}..${selection.end}`;
  const selectionBp = Math.max(0, selection.end - selection.start + 1);

  const renderFeatureKeyDown = (f: GJSONFeature) => (e: React.KeyboardEvent<SVGGElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      e.stopPropagation();
      onSelectFeature(f);
    }
  };

  const renderCircular = () => {
    const { cx, cy, r } = CIRC_VIEW;
    const selA1 = -Math.PI / 2 + (Math.max(0, selection.start - 1) / len) * Math.PI * 2;
    const selA2 = -Math.PI / 2 + (Math.min(len, selection.end) / len) * Math.PI * 2;
    return (
      <>
        {selectionBp === len ? (
          <circle cx={cx} cy={cy} r={r} fill="none" stroke="#7c3aed" strokeOpacity={0.2} strokeWidth={30} />
        ) : (
          <path
            d={describeArc(cx, cy, r, selA1, Math.max(selA1 + 0.01, selA2))}
            fill="none"
            stroke="#7c3aed"
            strokeOpacity={0.2}
            strokeWidth={30}
            strokeLinecap="round"
          />
        )}
        <circle cx={cx} cy={cy} r={r} fill="none" stroke={token.colorBorder} strokeWidth={3} />
        {showCutsites
          ? singleCutters.map((enz) => {
              const pos = enz.positions[0] ?? 1;
              const ang = -Math.PI / 2 + ((pos - 1) / len) * Math.PI * 2;
              const [x1, y1] = polarToXY(cx, cy, r + 8, ang);
              const [x2, y2] = polarToXY(cx, cy, r + 19, ang);
              const [tx, ty] = polarToXY(cx, cy, r + 34, ang);
              return (
                <g key={enz.name}>
                  <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={token.colorTextSecondary} strokeWidth={1.2} />
                  <text x={tx} y={ty} textAnchor="middle" dominantBaseline="central" fill={token.colorTextSecondary} fontSize={9}>
                    {enz.name} ({pos})
                  </text>
                </g>
              );
            })
          : null}
        {features.map((f, idx) => {
          const start = Math.max(1, Math.min(len, f.start));
          const end = Math.max(start, Math.min(len, f.end));
          const a1 = -Math.PI / 2 + ((start - 1) / len) * Math.PI * 2;
          const a2 = -Math.PI / 2 + (Math.min(len, end) / len) * Math.PI * 2;
          const rTrack = r + (idx % 2 === 0 ? -13 : 13);
          const col = featureColor(f);
          const selected = f.id === selectedFeatureId;
          const mid = (a1 + a2) / 2;
          const [lx, ly] = polarToXY(cx, cy, rTrack - (idx % 2 === 0 ? 22 : -22), mid);
          return (
            <g
              key={f.id || `${f.name}-${idx}`}
              role="button"
              tabIndex={0}
              aria-label={`${f.name}，${featureTypeLabel(f.type)}，${start} 到 ${end}，${f.strand < 0 ? '反向链' : '正向链'}`}
              style={{ cursor: 'pointer' }}
              onPointerDown={(e) => e.stopPropagation()}
              onPointerUp={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                onSelectFeature(f);
              }}
              onKeyDown={renderFeatureKeyDown(f)}
            >
              <title>
                {f.name} ({featureTypeLabel(f.type)}) {f.start}..{f.end} ({f.strand > 0 ? '+' : '-'})
              </title>
              {end - start + 1 >= len ? (
                <>
                  {selected ? <circle cx={cx} cy={cy} r={rTrack} fill="none" stroke={col} strokeOpacity={0.24} strokeWidth={18} /> : null}
                  <circle cx={cx} cy={cy} r={rTrack} fill="none" stroke={col} strokeWidth={selected ? 11 : 9} />
                </>
              ) : (
                <>
                  {selected ? (
                    <path d={describeArc(cx, cy, rTrack, a1, a2)} fill="none" stroke={col} strokeOpacity={0.24} strokeWidth={18} strokeLinecap="round" />
                  ) : null}
                  <path d={describeArc(cx, cy, rTrack, a1, Math.max(a1 + 0.01, a2))} fill="none" stroke={col} strokeWidth={selected ? 11 : 9} strokeLinecap="round" />
                </>
              )}
              <text x={lx} y={ly} textAnchor="middle" fill={token.colorText} fontSize={9.5} fontWeight={selected ? 700 : 600}>
                {f.name.slice(0, 14)}
              </text>
            </g>
          );
        })}
        <text x={cx} y={cy - 12} textAnchor="middle" fill={token.colorText} fontSize={14} fontWeight={700}>
          {gjson.name}
        </text>
        <text x={cx} y={cy + 8} textAnchor="middle" fill={token.colorTextSecondary} fontSize={11}>
          {len} bp · GC {gjson.gc_pct}%
        </text>
        <text x={cx} y={cy + 26} textAnchor="middle" fill="#7c3aed" fontSize={10}>
          选区 {selectedRangeText}（{selectionBp} bp）
        </text>
      </>
    );
  };

  const renderLinear = () => {
    const { left, right, span } = LIN_VIEW;
    const xOf = (pos: number) => left + ((Math.max(1, Math.min(len, pos)) - 1) / len) * span;
    const selX = xOf(selection.start);
    const selW = Math.max(4, ((selection.end - selection.start + 1) / len) * span);
    return (
      <>
        <rect x={Math.min(selX, right - 4)} y={42} width={Math.min(selW, right - Math.min(selX, right - 4))} height={96} rx={5} fill="#7c3aed" fillOpacity={0.14} />
        <line x1={left} y1={120} x2={right} y2={120} stroke={token.colorBorder} strokeWidth={3} />
        {showCutsites
          ? singleCutters.map((enz) => {
              const pos = enz.positions[0] ?? 1;
              const x = xOf(pos);
              return (
                <g key={enz.name}>
                  <line x1={x} y1={34} x2={x} y2={120} stroke={token.colorTextSecondary} strokeWidth={1} strokeDasharray="2 2" />
                  <text x={x} y={26} textAnchor="middle" fill={token.colorTextSecondary} fontSize={9}>
                    {enz.name}
                  </text>
                </g>
              );
            })
          : null}
        {features.map((f, idx) => {
          const start = Math.max(1, Math.min(len, f.start));
          const end = Math.max(start, Math.min(len, f.end));
          const x1 = xOf(start);
          const w = Math.max(8, ((end - start + 1) / len) * span);
          const x2 = Math.min(right + 6, x1 + w);
          const realW = Math.max(6, x2 - x1);
          const y = idx % 2 === 0 ? 62 : 94;
          const col = featureColor(f);
          const selected = f.id === selectedFeatureId;
          const dir = f.strand < 0 ? -1 : 1;
          const arrow = Math.min(9, Math.max(3, realW * 0.22), realW);
          const bodyX = dir > 0 ? x1 : x1 + arrow;
          const bodyW = Math.max(1, realW - arrow);
          const mid = x1 + realW / 2;
          return (
            <g
              key={f.id || `${f.name}-${idx}`}
              role="button"
              tabIndex={0}
              aria-label={`${f.name}，${featureTypeLabel(f.type)}，${start} 到 ${end}，${f.strand < 0 ? '反向链' : '正向链'}`}
              style={{ cursor: 'pointer' }}
              onPointerDown={(e) => e.stopPropagation()}
              onPointerUp={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                onSelectFeature(f);
              }}
              onKeyDown={renderFeatureKeyDown(f)}
            >
              <title>
                {f.name} ({featureTypeLabel(f.type)}) {f.start}..{f.end} ({f.strand > 0 ? '+' : '-'})
              </title>
              {selected ? (
                <rect x={x1 - 2} y={y - 2} width={realW + 4} height={20} rx={5} fill="none" stroke={col} strokeOpacity={0.5} strokeWidth={1.5} strokeDasharray="4 2" />
              ) : null}
              <rect x={bodyX} y={y} width={bodyW} height={16} rx={3} fill={col} />
              {dir > 0 ? (
                <polygon points={`${x2 - arrow},${y} ${x2},${y + 8} ${x2 - arrow},${y + 16}`} fill={col} />
              ) : (
                <polygon points={`${x1 + arrow},${y} ${x1},${y + 8} ${x1 + arrow},${y + 16}`} fill={col} />
              )}
              <text x={mid} y={y - 5} textAnchor="middle" fill={token.colorText} fontSize={9.5} fontWeight={selected ? 700 : 500}>
                {f.name.slice(0, 14)}
              </text>
            </g>
          );
        })}
        {[0, 0.25, 0.5, 0.75, 1].map((t) => {
          const x = left + t * span;
          return (
            <g key={t}>
              <line x1={x} y1={188} x2={x} y2={196} stroke={token.colorTextSecondary} />
              <text x={x} y={212} textAnchor="middle" fill={token.colorTextSecondary} fontSize={10}>
                {Math.round(len * t)} bp
              </text>
            </g>
          );
        })}
      </>
    );
  };

  const viewBox = `0 0 ${view.w} ${view.h}`;
  return (
    <Flex vertical gap={10}>
      <Flex justify="space-between" align="center" wrap gap={8} className="bio-wb-map-toolbar">
        <Space wrap size={8}>
          <Segmented
            size="small"
            value={viewMode}
            onChange={(v) => setViewMode(v as 'circular' | 'linear')}
            options={[
              { label: '环形视图', value: 'circular' },
              { label: '线性视图', value: 'linear' },
            ]}
          />
          <Space size={4}>
            <Switch size="small" checked={showCutsites} onChange={setShowCutsites} aria-label="显示酶切位点" />
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>酶切位点</Typography.Text>
          </Space>
        </Space>
        <Space wrap size={6}>
          <Tooltip title="缩小">
            <Button
              size="small"
              icon={<ZoomOutOutlined />}
              aria-label="缩小图谱"
              disabled={zoom <= 0.8}
              onClick={() => setZoom((z) => Math.max(0.8, Number((z - 0.2).toFixed(1))))}
            />
          </Tooltip>
          <Slider
            min={0.8}
            max={3}
            step={0.1}
            value={zoom}
            onChange={(v) => setZoom(Number(v))}
            style={{ width: 128, margin: 0 }}
            tooltip={{ formatter: (v) => `${Math.round(Number(v ?? 1) * 100)}%` }}
          />
          <Tooltip title="放大">
            <Button
              size="small"
              icon={<ZoomInOutlined />}
              aria-label="放大图谱"
              disabled={zoom >= 3}
              onClick={() => setZoom((z) => Math.min(3, Number((z + 0.2).toFixed(1))))}
            />
          </Tooltip>
          <Tag variant="filled" style={{ marginInlineEnd: 0 }}>{Math.round(zoom * 100)}%</Tag>
          <Button size="small" icon={<ReloadOutlined />} onClick={resetView}>
            重置视图
          </Button>
        </Space>
      </Flex>
      <div
        className={`bio-wb-map-stage${dragging ? ' is-dragging' : ''}`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={() => { dragRef.current = null; setDragging(false); }}
        onWheel={handleWheel}
      >
        <svg
          ref={setSvgRef}
          viewBox={viewBox}
          className="bio-wb-map-svg"
          role="img"
          aria-label={viewMode === 'circular' ? '环形质粒图谱' : '线性质粒图谱'}
        >
          <rect x={0} y={0} width={view.w} height={view.h} fill="transparent" />
          <g transform={transform}>{viewMode === 'circular' ? renderCircular() : renderLinear()}</g>
        </svg>
      </div>
      <Typography.Text type="secondary" style={{ fontSize: 11.5 }}>
        拖动画布平移，按住 Ctrl/⌘ 滚轮或用滑块缩放；点击空白处选中碱基，Shift+点击可扩展选区，点击 Feature 可选中并联动右侧面板。
      </Typography.Text>
    </Flex>
  );
}
