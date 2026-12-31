import { useEffect, useMemo, useRef, useState } from 'react';
import { App, Button, Flex, Input, Space, Tag, Typography } from 'antd';
import { AimOutlined } from '@ant-design/icons';
import type { GJSONFeature, GJSONRecord } from './BioToolsVisualizers';
import { featureColor, gcPercent, splitSequenceLines } from './plasmidUtils';
import type { SelectionRange } from './PlasmidMapViewer';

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
  const sequence = gjson.sequence || '';
  const len = sequence.length;
  const lines = useMemo(() => splitSequenceLines(sequence), [sequence]);

  const featureAt = useMemo(() => {
    const map = new Map<number, GJSONFeature>();
    for (const f of gjson.features ?? []) {
      const start = Math.max(1, Math.min(len, f.start));
      const end = Math.max(start, Math.min(len, f.end));
      for (let pos = start; pos <= end; pos += 1) {
        if (!map.has(pos)) map.set(pos, f);
      }
    }
    return map;
  }, [gjson.features, len]);

  const scrollToPosition = (pos: number) => {
    const container = containerRef.current;
    if (!container) return;
    const clamped = Math.max(1, Math.min(len, pos));
    const lineStart = Math.floor((clamped - 1) / 60) * 60 + 1;
    const lineEl = container.querySelector(`[data-line-start="${lineStart}"]`) as HTMLElement | null;
    if (!lineEl) return;
    const delta = lineEl.getBoundingClientRect().top - container.getBoundingClientRect().top;
    container.scrollTop = Math.max(0, container.scrollTop + delta - 8);
  };

  useEffect(() => {
    if (scrollNonce > 0) scrollToPosition(scrollPos);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scrollNonce]);

  const handleBaseClick = (e: React.MouseEvent<HTMLSpanElement>) => {
    const target = e.target as HTMLElement;
    const pos = Number(target.dataset.pos);
    if (!Number.isFinite(pos) || pos < 1) return;
    if (e.shiftKey) {
      onSelectRange(Math.min(selection.start, pos), Math.max(selection.start, pos));
    } else {
      onSelectRange(pos, pos);
    }
  };

  const findInSequence = (value: string) => {
    const q = value.trim().toUpperCase();
    if (!q) return;
    const haystack = sequence.toUpperCase();
    const idx = haystack.indexOf(q);
    if (idx < 0) {
      message.warning('未在序列中找到该片段');
      return;
    }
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
          <Tag variant="filled">GC {gcPercent(sequence)}%</Tag>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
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
            onChange={(e) => setQuery(e.target.value)}
            onSearch={findInSequence}
          />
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
        <span>点击碱基选定位点，Shift+点击扩展选区；下划线颜色表示 Feature 所属区间</span>
      </div>
      <div className="bio-wb-seq" ref={containerRef}>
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
