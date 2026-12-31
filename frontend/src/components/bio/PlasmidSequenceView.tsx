import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { App, Button, Flex, Input, Pagination, Space, Tag, Typography } from 'antd';
import { AimOutlined, LeftOutlined, RightOutlined } from '@ant-design/icons';
import type { GJSONFeature, GJSONRecord } from './BioToolsVisualizers';
import { featureColor, gcPercent, splitSequenceLines } from './plasmidUtils';
import type { SelectionRange } from './PlasmidMapViewer';

// Bound the number of inline DOM cells and annotations materialised per page.
const PAGE_BP = 1200;
const ROW_BP = 60;

interface Props {
  gjson: GJSONRecord;
  selection: SelectionRange;
  onSelectRange: (start: number, end: number) => void;
  scrollPos: number;
  scrollNonce: number;
}

export default function PlasmidSequenceView({ gjson, selection, onSelectRange, scrollPos, scrollNonce }: Props) {
  const { message } = App.useApp();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [query, setQuery] = useState('');
  const cursorRef = useRef(1);
  const anchorRef = useRef<number | null>(null);
  const sequence = gjson.sequence || '';
  const len = sequence.length;
  const searchableSequence = useMemo(() => sequence.toUpperCase(), [sequence]);
  const lastSearch = useRef<{query: string; index: number} | null>(null);
  useEffect(() => { lastSearch.current = null; }, [sequence]);
  const [target, setTarget] = useState({ pos: 1 });
  const activePos = Math.max(1, Math.min(len, target.pos));
  const page = Math.floor((activePos - 1) / PAGE_BP) + 1;
  const offset = (page - 1) * PAGE_BP;
  const pageEnd = Math.min(len, offset + PAGE_BP);
  const lines = useMemo(() =>
    splitSequenceLines(sequence.slice(offset, pageEnd), ROW_BP).map((line) => ({
      ...line, start: line.start + offset,
    })), [sequence, offset, pageEnd]);
  const gc = useMemo(() => gcPercent(sequence), [sequence]);
  const scrollToPosition = useCallback((pos: number) => {
    cursorRef.current = pos;
    anchorRef.current = null;
    setTarget({ pos });
  }, []);

  const featureAt = useMemo(() => {
    const map = new Map<number, GJSONFeature>();
    for (const f of gjson.features ?? []) {
      const start = Math.max(offset + 1, f.start);
      const end = Math.min(pageEnd, f.end);
      for (let pos = start; pos <= end; pos += 1) {
        if (!map.has(pos)) map.set(pos, f);
      }
    }
    return map;
  }, [gjson.features, offset, pageEnd]);

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const lineStart = Math.floor((activePos - 1) / ROW_BP) * ROW_BP + 1;
    const lineEl = container.querySelector(`[data-line-start="${lineStart}"]`) as HTMLElement | null;
    if (!lineEl) return;
    const delta = lineEl.getBoundingClientRect().top - container.getBoundingClientRect().top;
    container.scrollTop = Math.max(0, container.scrollTop + delta - 8);
  }, [activePos, target, sequence]);

  useEffect(() => {
    if (scrollNonce > 0) scrollToPosition(scrollPos);
  }, [scrollNonce, scrollPos, scrollToPosition]);

  const handleBaseClick = (e: React.MouseEvent<HTMLSpanElement>) => {
    const target = e.target as HTMLElement;
    const pos = Number(target.dataset.pos);
    if (!Number.isFinite(pos) || pos < 1) return;
    cursorRef.current = pos;
    anchorRef.current = null;
    if (e.shiftKey) {
      onSelectRange(Math.min(selection.start, pos), Math.max(selection.start, pos));
    } else {
      onSelectRange(pos, pos);
    }
  };

  const handleKeyboard = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!len || e.ctrlKey || e.altKey || e.metaKey || e.target !== containerRef.current) return;
    const current = cursorRef.current > offset && cursorRef.current <= pageEnd ? cursorRef.current : activePos;
    const movement: Record<string, number> = {
      ArrowLeft: -1, ArrowRight: 1, ArrowUp: -ROW_BP, ArrowDown: ROW_BP,
      PageUp: -PAGE_BP, PageDown: PAGE_BP,
    };
    const destination = e.key === 'Home' ? 1 : e.key === 'End' ? len
      : movement[e.key] !== undefined ? current + movement[e.key] : null;
    if (destination === null) return;
    e.preventDefault();
    const pos = Math.max(1, Math.min(len, destination));
    const anchor = e.shiftKey ? anchorRef.current ?? current : pos;
    anchorRef.current = e.shiftKey ? anchor : null;
    cursorRef.current = pos;
    setTarget({ pos });
    onSelectRange(Math.min(anchor, pos), Math.max(anchor, pos));
  };

  const findInSequence = (value: string, direction: 1 | -1 = 1) => {
    const q = value.trim().toUpperCase();
    if (!q) return;
    const prior = lastSearch.current?.query === q ? lastSearch.current.index : null;
    // Search directly instead of storing a potentially huge list of all
    // matching positions. Overlapping matches and wrap-around stay navigable.
    let idx: number;
    if (direction === -1) {
      idx = prior === null ? searchableSequence.lastIndexOf(q) :
        (prior > 0 ? searchableSequence.lastIndexOf(q, prior-1) : -1);
      if (idx === -1) idx = searchableSequence.lastIndexOf(q);
    } else {
      idx = searchableSequence.indexOf(q, prior === null ? 0 : prior+1);
      if (idx === -1 && prior !== null) idx = searchableSequence.indexOf(q);
    }
    if (idx < 0) {
      lastSearch.current = null;
      message.warning('未在序列中找到该片段');
      return;
    }
    lastSearch.current = { query: q, index: idx };
    const start = idx + 1;
    const end = idx + q.length;
    onSelectRange(start, end);
    scrollToPosition(start);
    message.success(`已定位到 ${start}..${end}（${q.length} bp）`);
  };

  return (
    <div className="bio-wb-seq-view">
      <Flex justify="space-between" align="center" wrap gap={8} className="bio-wb-seq-toolbar">
        <Space wrap size={6}>
          <Tag variant="filled">{len} bp</Tag>
          <Tag variant="filled">GC {gc}%</Tag>
          <Typography.Text type="secondary" style={{ fontSize: 12 }} aria-live="polite">
            选区 {selection.start}..{selection.end}（{Math.max(0, selection.end - selection.start + 1)} bp）
          </Typography.Text>
        </Space>
        <Space wrap size={6}>
          <Input.Search
            size="small"
            allowClear
            aria-label="查找碱基序列"
            placeholder="查找碱基序列（如 GAATTC）"
            style={{ width: 230, maxWidth: '100%' }}
            value={query}
            onChange={(e) => {
              if (lastSearch.current?.query !== e.target.value.trim().toUpperCase()) lastSearch.current = null;
              setQuery(e.target.value);
            }}
            onSearch={(value) => findInSequence(value)}
          />
          <Button size="small" icon={<LeftOutlined />} aria-label="上一个匹配" title="上一个匹配"
            disabled={!query.trim()} onClick={() => findInSequence(query,-1)} />
          <Button size="small" icon={<RightOutlined />} aria-label="下一个匹配" title="下一个匹配"
            disabled={!query.trim()} onClick={() => findInSequence(query,1)} />
          <Button
            size="small"
            icon={<AimOutlined />}
            onClick={() => scrollToPosition(selection.start)}
          >
            定位选区
          </Button>
        </Space>
      </Flex>
      <div className="bio-wb-seq-hint">
        <span><i className="bio-wb-seq-base bio-wb-base-A">A</i> 腺嘌呤</span>
        <span><i className="bio-wb-seq-base bio-wb-base-T">T</i> 胸腺嘧啶</span>
        <span><i className="bio-wb-seq-base bio-wb-base-G">G</i> 鸟嘌呤</span>
        <span><i className="bio-wb-seq-base bio-wb-base-C">C</i> 胞嘧啶</span>
        <span>点击或聚焦后用方向键定位；Shift 扩展选区，Home/End 跳至首尾。下划线表示注释区间。</span>
      </div>
      {len > PAGE_BP && (
        <Flex wrap gap={8} align="center" justify="space-between" className="bio-wb-seq-pages">
          <Typography.Text type="secondary" aria-live="polite">当前显示 {offset + 1}–{pageEnd} bp（共 {len} bp）</Typography.Text>
          <Pagination size="small" simple={{ readOnly: true }} showSizeChanger={false}
            current={page} pageSize={PAGE_BP} total={len}
            onChange={(next) => scrollToPosition((next - 1) * PAGE_BP + 1)} />
        </Flex>
      )}
      <div className="bio-wb-seq" ref={containerRef} role="region" aria-label="序列碱基浏览区" tabIndex={0} onKeyDown={handleKeyboard}>
        {lines.map((line) => (
          <div key={line.start} className="bio-wb-seq-line" data-line-start={line.start}>
            <span className="bio-wb-seq-no">{line.start}</span>
            <span className="bio-wb-seq-bases" onClick={handleBaseClick}>
              {[...line.text].map((base, idx) => {
                const pos = line.start + idx;
                const selected = pos >= selection.start && pos <= selection.end;
                const feature = featureAt.get(pos);
                const cls = [
                  'bio-wb-seq-base',
                  `bio-wb-base-${base}`,
                  selected ? 'is-selected' : '',
                  feature ? 'has-feature' : '',
                ].filter(Boolean).join(' ');
                return (
                  <span
                    key={pos}
                    data-pos={pos}
                    className={cls}
                    style={feature ? { boxShadow: `inset 0 -2px 0 ${featureColor(feature)}` } : undefined}
                  >
                    {base}
                  </span>
                );
              })}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
