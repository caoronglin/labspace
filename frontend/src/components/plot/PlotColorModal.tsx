import { useEffect, useMemo, useState } from 'react';
import {
  Button,
  ColorPicker,
  Empty,
  Flex,
  Input,
  Modal,
  Segmented,
  Space,
  Spin,
  Tag,
  Typography,
} from 'antd';
import { CheckOutlined, PlusOutlined, ReloadOutlined } from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { api, type ColorPalette } from '../../services/api';

/** 与 ops/plot_worker.py 的 PALETTES 保持一致，用于弹窗内即时预览。 */
export const BUILTIN_PALETTES: { key: string; label: string; colors: string[] }[] = [
  { key: 'npg', label: 'NPG 自然', colors: ['#E64B35', '#4DBBD5', '#00A087', '#3C5488', '#F39B7F', '#8491B4', '#91D1C2', '#DC0000'] },
  { key: 'aaas', label: 'AAAS 科学', colors: ['#3B4992', '#EE0000', '#008B45', '#631879', '#008280', '#BB0021', '#5F559B', '#A20056'] },
  { key: 'lancet', label: 'Lancet 柳叶刀', colors: ['#00468B', '#ED0000', '#42B540', '#0099B4', '#925E9F', '#FDAF91', '#AD002A', '#ADB6B6'] },
  { key: 'nejm', label: 'NEJM 新英格兰', colors: ['#BC3C29', '#0072B5', '#E18727', '#20854E', '#7876B1', '#6F99AD', '#FFDC91', '#EE4C97'] },
  { key: 'jama', label: 'JAMA', colors: ['#374E55', '#DF8F44', '#00A1D5', '#B24745', '#79AF97', '#6A6599', '#80796B'] },
  { key: 'd3', label: 'D3 经典', colors: ['#1F77B4', '#FF7F0E', '#2CA02C', '#D62728', '#9467BD', '#8C564B', '#E377C2', '#7F7F7F', '#BCBD22', '#17BECF'] },
  { key: 'set2', label: 'Set2', colors: ['#66C2A5', '#FC8D62', '#8DA0CB', '#E78AC3', '#A6D854', '#FFD92F', '#E5C494', '#B3B3B3'] },
  { key: 'okabe', label: 'Okabe-Ito 色盲友好', colors: ['#0072B2', '#D55E00', '#009E73', '#CC79A7', '#F0E442', '#56B4E9', '#E69F00', '#000000'] },
  { key: 'ggplot', label: 'ggplot2', colors: ['#F8766D', '#D89000', '#A3A500', '#39B600', '#00BF7D', '#00BFC4', '#00B0F6', '#9590FF', '#E76BF3'] },
];

type Selection = { kind: 'builtin'; palette: string } | { kind: 'colors'; colors: string[] };

export default function PlotColorModal({
  open,
  onClose,
  palette,
  customColors,
  onApply,
}: {
  open: boolean;
  onClose: () => void;
  palette: string;
  customColors: string[];
  onApply: (palette: string, colors: string[]) => void;
}) {
  const [tab, setTab] = useState('builtin');
  const [selection, setSelection] = useState<Selection>(() =>
    customColors.length ? { kind: 'colors', colors: customColors } : { kind: 'builtin', palette },
  );
  const [query, setQuery] = useState('');
  const [draftColor, setDraftColor] = useState('#2B5CE6');
  const [hexInput, setHexInput] = useState('');

  useEffect(() => {
    if (!open) return;
    setSelection(customColors.length ? { kind: 'colors', colors: customColors } : { kind: 'builtin', palette });
    setTab(customColors.length ? 'custom' : 'builtin');
    setQuery('');
  }, [open, palette, customColors]);

  const palettesQ = useQuery({
    queryKey: ['color-palettes', 'plot-modal'],
    queryFn: () => api.colorPalettes({ page_size: 300 }),
    staleTime: 10 * 60_000,
    enabled: open,
  });

  const library = useMemo(() => {
    const list = [...(palettesQ.data?.items ?? [])].sort((a, b) => b.count - a.count || a.id - b.id);
    const q = query.trim().toLowerCase();
    if (!q) return list.slice(0, 48);
    return list
      .filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.source.toLowerCase().includes(q) ||
          p.colors.some((c) => c.toLowerCase().includes(q)),
      )
      .slice(0, 48);
  }, [palettesQ.data, query]);

  const selectedColors = useMemo(() => {
    if (selection.kind === 'builtin') {
      return BUILTIN_PALETTES.find((p) => p.key === selection.palette)?.colors ?? [];
    }
    return selection.colors;
  }, [selection]);

  const addCustomColor = (color: string) => {
    const hex = color.toUpperCase();
    setSelection((prev) => {
      const base = prev.kind === 'colors'
        ? prev.colors
        : BUILTIN_PALETTES.find((p) => p.key === prev.palette)?.colors ?? [];
      const colors = [...base];
      if (colors.includes(hex) || colors.length >= 16) return { kind: 'colors', colors };
      return { kind: 'colors', colors: [...colors, hex] };
    });
  };

  const addHexInput = () => {
    const hits = hexInput.match(/#[0-9A-Fa-f]{6}/g) ?? [];
    if (!hits.length) return;
    setSelection((prev) => {
      const base = prev.kind === 'colors'
        ? prev.colors
        : BUILTIN_PALETTES.find((p) => p.key === prev.palette)?.colors ?? [];
      const colors = [...base];
      for (const raw of hits) {
        const hex = raw.toUpperCase();
        if (!colors.includes(hex) && colors.length < 16) colors.push(hex);
      }
      return { kind: 'colors', colors };
    });
    setHexInput('');
  };

  const apply = () => {
    if (selection.kind === 'builtin') {
      onApply(selection.palette, []);
    } else {
      onApply(palette, selection.colors);
    }
    onClose();
  };

  const paletteCard = (p: ColorPalette) => {
    const active = selection.kind === 'colors' && selection.colors.join(',') === p.colors.join(',');
    return (
      <button
        key={p.id}
        type="button"
        onClick={() => setSelection({ kind: 'colors', colors: p.colors })}
        style={{
          textAlign: 'left',
          padding: 10,
          borderRadius: 10,
          border: active ? '2px solid var(--ant-color-primary)' : '1px solid var(--ant-color-border-secondary)',
          background: 'var(--ant-color-bg-container)',
          cursor: 'pointer',
        }}
      >
        <Flex justify="space-between" align="center" gap={6} style={{ marginBottom: 6 }}>
          <Typography.Text strong ellipsis style={{ fontSize: 12.5, maxWidth: 150 }}>
            {p.name === 'nameless' ? `#${p.id}` : p.name}
          </Typography.Text>
          {active ? <CheckOutlined style={{ color: 'var(--ant-color-primary)' }} /> : null}
        </Flex>
        <div style={{ display: 'flex', height: 18, borderRadius: 5, overflow: 'hidden' }}>
          {p.colors.slice(0, 12).map((c, i) => (
            <span key={`${c}-${i}`} style={{ flex: 1, background: c }} />
          ))}
        </div>
        <Typography.Text type="secondary" style={{ fontSize: 11 }}>
          {p.source} · {p.count} 色
        </Typography.Text>
      </button>
    );
  };

  return (
    <Modal
      open={open}
      onCancel={onClose}
      title="选择配色"
      width={820}
      footer={(
        <Flex justify="space-between" align="center" wrap gap={8}>
          <Button
            icon={<ReloadOutlined />}
            onClick={() => {
              setSelection({ kind: 'builtin', palette: 'npg' });
              setTab('builtin');
            }}
          >
            恢复默认色板
          </Button>
          <Space>
            <Button onClick={onClose}>取消</Button>
            <Button type="primary" onClick={apply}>应用到图表</Button>
          </Space>
        </Flex>
      )}
    >
      <Flex vertical gap={12}>
        <Flex justify="space-between" align="center" wrap gap={8}>
          <Segmented
            value={tab}
            onChange={(v) => setTab(String(v))}
            options={[
              { value: 'builtin', label: '经典色板' },
              { value: 'library', label: '科研色板库' },
              { value: 'custom', label: '自定义颜色' },
            ]}
          />
          <Flex gap={6} align="center" wrap>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>当前预览</Typography.Text>
            <div style={{ display: 'flex', height: 20, borderRadius: 5, overflow: 'hidden', width: 160 }}>
              {selectedColors.slice(0, 12).map((c, i) => (
                <span key={`${c}-${i}`} style={{ flex: 1, background: c }} />
              ))}
            </div>
          </Flex>
        </Flex>

        {tab === 'builtin' ? (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 10 }}>
            {BUILTIN_PALETTES.map((p) => {
              const active = selection.kind === 'builtin' && selection.palette === p.key;
              return (
                <button
                  key={p.key}
                  type="button"
                  onClick={() => setSelection({ kind: 'builtin', palette: p.key })}
                  style={{
                    textAlign: 'left',
                    padding: 10,
                    borderRadius: 10,
                    border: active ? '2px solid var(--ant-color-primary)' : '1px solid var(--ant-color-border-secondary)',
                    background: 'var(--ant-color-bg-container)',
                    cursor: 'pointer',
                  }}
                >
                  <Flex justify="space-between" align="center" gap={6} style={{ marginBottom: 6 }}>
                    <Typography.Text strong style={{ fontSize: 12.5 }}>{p.label}</Typography.Text>
                    {active ? <CheckOutlined style={{ color: 'var(--ant-color-primary)' }} /> : null}
                  </Flex>
                  <div style={{ display: 'flex', height: 18, borderRadius: 5, overflow: 'hidden' }}>
                    {p.colors.map((c) => (
                      <span key={c} style={{ flex: 1, background: c }} />
                    ))}
                  </div>
                </button>
              );
            })}
          </div>
        ) : null}

        {tab === 'library' ? (
          <Flex vertical gap={10}>
            <Input.Search
              allowClear
              placeholder="搜索色板名称、来源或颜色（如 lancet / #E64B35）"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              style={{ maxWidth: 420 }}
            />
            {palettesQ.isLoading ? (
              <Flex justify="center" style={{ padding: 40 }}><Spin /></Flex>
            ) : library.length === 0 ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="没有匹配的色板" />
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))', gap: 10, maxHeight: 380, overflow: 'auto', paddingRight: 4 }}>
                {library.map(paletteCard)}
              </div>
            )}
          </Flex>
        ) : null}

        {tab === 'custom' ? (
          <Flex vertical gap={12}>
            <Flex gap={10} align="center" wrap>
              <ColorPicker
                value={draftColor}
                onChange={(c) => setDraftColor(c.toHexString().toUpperCase())}
                showText
              />
              <Button icon={<PlusOutlined />} onClick={() => addCustomColor(draftColor)}>
                添加颜色
              </Button>
              <Input
                value={hexInput}
                onChange={(e) => setHexInput(e.target.value)}
                onPressEnter={addHexInput}
                placeholder="粘贴多个 HEX，如 #E64B35,#4DBBD5"
                style={{ width: 250 }}
              />
              <Button onClick={addHexInput} disabled={!hexInput.trim()}>解析加入</Button>
            </Flex>
            <Flex gap={8} wrap>
              {selection.kind === 'colors' && selection.colors.length > 0 ? (
                selection.colors.map((c) => (
                  <Tag
                    key={c}
                    closable
                    onClose={() =>
                      setSelection((prev) => {
                        const colors = prev.kind === 'colors' ? prev.colors.filter((x) => x !== c) : [];
                        return colors.length ? { kind: 'colors', colors } : { kind: 'builtin', palette };
                      })
                    }
                    style={{ padding: '4px 8px', fontFamily: 'ui-monospace, monospace' }}
                  >
                    <span style={{ display: 'inline-block', width: 12, height: 12, borderRadius: 3, background: c, marginRight: 6 }} />
                    {c}
                  </Tag>
                ))
              ) : (
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  尚未添加自定义颜色；添加后将覆盖色板的默认配色（最多 16 色）。
                </Typography.Text>
              )}
            </Flex>
          </Flex>
        ) : null}
      </Flex>
    </Modal>
  );
}
