import { useEffect, useMemo,useState } from 'react';
import { Button, Collapse, Flex, Input, InputNumber, Segmented, Select, Space, Tag, Typography } from 'antd';
import type { PlotChart, PlotParamSpec } from '../../services/api';
import { numericColumnsOf, type ParsedTable } from './plotTable';
import {columnKey} from './plotParams';

/**
 * 模板的「基础参数」：只留出图真正必填的列映射，其余（聚合、阈值、色带、尺寸）进高级区。
 * 没有列映射概念的模板（维恩图、系统发育树）退回「前 3 个非标题参数」，
 * 保证基础区永远不超过 3~4 项。
 */
const BASIC_PARAM_KEYS: Record<string, string[]> = {
  bar: ['x', 'y', 'group'],
  line: ['x', 'y', 'group'],
  scatter: ['x', 'y', 'group'],
  box: ['x', 'y', 'group'],
  violin: ['x', 'y', 'group'],
  heatmap: ['x', 'y', 'value'],
  volcano: ['gene', 'x', 'y'],
  venn:['sets'],tree:['newick'],circos:['chr','start','end','value'],manhattan:['chr','pos','y'],pca:['group'],gsea:['gene','score','gmt'],
};

function basicParamKeys(chart?: PlotChart): string[] {
  if (!chart) return [];
  const preferred = BASIC_PARAM_KEYS[chart.id] ?? ['x', 'y', 'group'];
  const hit = chart.params.filter((p) => preferred.includes(p.key)).map((p) => p.key);
  if (hit.length) return hit;
  return chart.params.filter((p) => p.key !== 'title').slice(0, 3).map((p) => p.key);
}

/**
 * 列名联动：按参数语义收窄候选。
 *
 * 选了分类列之后，Y 列还列出所有文本列的话，用户得自己在 30 个选项里
 * 辨认哪个是数值 —— 直接只给数值列，选错的机会就没了。
 */
function columnCandidates(
  spec: PlotParamSpec,
  chartId: string,
  table: ParsedTable,
  numeric: string[],
): string[] | undefined {
  if (spec.type !== 'text'||(!columnKey(spec.key)&&spec.key!=='sets')) return undefined;
  const numericKeys = ['y', 'value', 'score', 'pos', 'start', 'end'];
  const categoricalKeys = ['group', 'gene', 'chr'];
  const numericOnly = (chartId === 'scatter'||chartId==='volcano') && spec.key === 'x';
  if ((numericKeys.includes(spec.key)&&!(chartId==='heatmap'&&spec.key==='y')) || numericOnly) {
    return numeric;
  }
  if (categoricalKeys.includes(spec.key)) {
    const categorical = table.headers.filter((h) => !numeric.includes(h));
    return [...categorical,...table.headers.filter(h=>numeric.includes(h))];
  }
  return table.headers;
}

/**
 * 单个参数控件。
 *
 * `columns` 有值时，文本类参数渲染成「列名下拉」而不是自由输入框：
 * 手打列名很容易拼错一个字符、渲染时才报错，下拉里只列真实存在的列就不会错。
 */
function ParamField({
  spec,
  value,
  columns,
  onChange,
}: {
  spec: PlotParamSpec;
  value: unknown;
  columns?: string[];
  onChange: (v: unknown) => void;
}) {
  const label = (
    <Typography.Text type="secondary" style={{ fontSize: 12 }}>
      {spec.key==='pycircos'?'可选兼容渲染方式':spec.label}{spec.help ? `（${spec.help}）` : ''}
    </Typography.Text>
  );
  if (spec.type === 'checkbox') {
    return (
      <Flex justify="space-between" align="center" style={{ paddingTop: 20 }}>
        {label}
        <Segmented
          size="small"
          value={value ? 'on' : 'off'}
          onChange={(v) => onChange(v === 'on')}
          options={[{ label: '关', value: 'off' }, { label: '开', value: 'on' }]}
        />
      </Flex>
    );
  }
  if (spec.type === 'select') {
    return (
      <Flex vertical gap={2}>
        {label}
        <Select
          size="small"
          value={value as string | undefined}
          onChange={onChange}
          allowClear
          style={{ width: '100%' }}
          aria-label={typeof spec.label === 'string' ? spec.label : spec.key}
          options={(spec.options ?? []).map((o) => ({ value: o, label: ({mean:'均值',sum:'总和',median:'中位数',max:'最大值',min:'最小值',RdBu_r:'红蓝发散',viridis:'蓝绿黄渐变',YlGnBu:'黄绿蓝渐变',coolwarm:'冷暖渐变',magma:'深紫至金色'} as Record<string,string>)[o]??o }))}
        />
      </Flex>
    );
  }
  if (spec.type === 'number') {
    return (
      <Flex vertical gap={2}>
        {label}
        <InputNumber
          size="small"
          value={value as number | undefined}
          min={spec.key==='p_cut'?0.00000001:['max_rows','permutations'].includes(spec.key)?1:['fc_cut','labels'].includes(spec.key)?0:undefined}
          max={spec.key==='p_cut'?1:spec.key==='labels'?200:undefined}
          onChange={(v) => onChange(v ?? undefined)}
          style={{ width: '100%' }}
          aria-label={typeof spec.label === 'string' ? spec.label : spec.key}
        />
      </Flex>
    );
  }
  if (spec.type === 'textarea') {
    return (
      <Flex vertical gap={2}>
        {label}
        <Input.TextArea
          aria-label={spec.label}
          rows={4}
          value={(value as string) ?? ''}
          onChange={(e) => onChange(e.target.value)}
          style={{ fontFamily: 'ui-monospace, monospace', fontSize: 12 }}
        />
      </Flex>
    );
  }
  return (
    <Flex vertical gap={2}>
      {label}
      {spec.key==='sets'&&columns?<Select aria-label="集合列" mode="multiple" maxCount={3} value={Array.isArray(value)?value:String(value??'').split(',').map(s=>s.trim()).filter(Boolean)} options={columns.map(c=>({value:c,label:c}))} placeholder="选择 2–3 列" onChange={next=>onChange(next.join(','))}/>:columns ? (
        <Select
          size="small"
          value={(value as string | undefined) ?? undefined}
          onChange={onChange}
          allowClear
          style={{ width: '100%' }}
          placeholder={spec.key==='group'?'不分组（可选）':'选择实际数据列'}
          aria-label={typeof spec.label === 'string' ? spec.label : spec.key}
          options={columns.map((c) => ({ value: c, label: c }))}
        />
      ) : (
        <Input
          aria-label={spec.label}
          size="small"
          value={(value as string) ?? ''}
          onChange={(e) => onChange(e.target.value)}
          placeholder="填写内容"
        />
      )}
    </Flex>
  );
}

/**
 * 参数区：基础参数（列映射）+ 高级参数与样式（聚合、色板、尺寸）。
 *
 * 参数按两级收进 Collapse：默认只展开基础区，一次调好就不再动的项折起来——
 * 列表全展开正是用户说的「太麻烦」。状态仍由页面持有，这里只负责渲染与回传改动。
 */
export default function ParamPanel({
  chart,
  chartId,
  table,
  values,
  onValueChange,
  palette,
  palettes,
  onPaletteChange,
  size,
  onSizeChange,
  customColors,
  onClearCustomColors,
}: {
  chart?: PlotChart;
  chartId: string;
  table: ParsedTable;
  values: Record<string, unknown>;
  onValueChange: (key: string, value: unknown) => void;
  palette: string;
  palettes: string[];
  onPaletteChange: (palette: string) => void;
  size: { width: number; height: number };
  onSizeChange: (size: { width: number; height: number }) => void;
  customColors: string[];
  onClearCustomColors: () => void;
}) {
  const numericColumns = useMemo(()=>numericColumnsOf(table),[table]);
  const basicKeys = basicParamKeys(chart);
  const basicSpecs = (chart?.params ?? []).filter((spec) => basicKeys.includes(spec.key));
  const advancedSpecs = (chart?.params ?? []).filter((spec) => spec.key!=='title'&&!basicKeys.includes(spec.key));
  const hasBasic = basicSpecs.length > 0;
  const basicItem = {
    key: 'basic',
    label: chartId==='tree'?'输入树结构':'数据映射与计算',
    children: (
      <Flex gap={12} wrap>
        {basicSpecs.map((spec) => (
          <div key={spec.key} style={{width:spec.type==='textarea'?'100%':220,maxWidth:'100%'}}>
            <ParamField
              spec={spec}
              value={values[spec.key]}
              columns={columnCandidates(spec, chartId, table, numericColumns)}
              onChange={(v) => onValueChange(spec.key, v)}
            />
          </div>
        ))}
      </Flex>
    ),
  };
  // 窄屏默认全部收起；宽屏在模板加载完成后默认展开「基础参数」。
  // 不能用 defaultActiveKey：首渲染时 chart 尚未到达，会把「高级参数」锁成默认展开。
  const narrowViewport =
    typeof window !== 'undefined' && window.matchMedia('(max-width: 767px)').matches;
  const [activeKeys, setActiveKeys] = useState<string[]>([]);
  useEffect(() => {
    setActiveKeys(narrowViewport ? [] : [hasBasic ? 'basic' : 'advanced']);
  }, [chartId, hasBasic, narrowViewport]);
  return (
    <Collapse
      size="small"
      activeKey={activeKeys}
      onChange={(keys) => setActiveKeys(Array.isArray(keys) ? keys : [keys])}
      items={[
        ...(hasBasic ? [basicItem] : []),
        {
          key: 'advanced',
          label: hasBasic ? '高级统计设置与输出样式' : '输出样式',
          children: (
            <Flex vertical gap={12}>
              {advancedSpecs.length ? (
                <Flex gap={12} wrap>
                  {advancedSpecs.map((spec) => (
                    <div key={spec.key} style={{ width: spec.type === 'textarea' ? '100%' : 220,maxWidth:'100%' }}>
                      <ParamField
                        spec={spec}
                        value={values[spec.key]}
                        columns={columnCandidates(spec,chartId,table,numericColumns)}
                        onChange={(v) => onValueChange(spec.key, v)}
                      />
                    </div>
                  ))}
                </Flex>
              ) : null}
              <Flex gap={8} wrap>
                <div style={{ width: 160 }}>
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>色板</Typography.Text>
                  <Select
                    value={palette}
                    onChange={onPaletteChange}
                    style={{ width: '100%' }}
                    aria-label="色板"
                    options={palettes.map((p) => ({ value: p, label: p.toUpperCase() }))}
                  />
                </div>
                <div style={{ width: 88 }}>
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>宽 (in)</Typography.Text>
                  <InputNumber
                    min={2}
                    max={20}
                    step={0.5}
                    value={size.width}
                    onChange={(v) => onSizeChange({ ...size, width: Number(v) || 7.2 })}
                    style={{ width: '100%' }}
                    aria-label="宽度（英寸）"
                  />
                </div>
                <div style={{ width: 88 }}>
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>高 (in)</Typography.Text>
                  <InputNumber
                    min={2}
                    max={20}
                    step={0.5}
                    value={size.height}
                    onChange={(v) => onSizeChange({ ...size, height: Number(v) || 4.8 })}
                    style={{ width: '100%' }}
                    aria-label="高度（英寸）"
                  />
                </div>
              </Flex>
              {customColors.length > 0 && (
                <Space wrap size={4}>
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>配色搭配：</Typography.Text>
                  {customColors.map((c) => (
                    <Tag key={c} color={c} style={{ color: '#fff', border: 'none' }}>{c}</Tag>
                  ))}
                  <Button size="small" type="link" onClick={onClearCustomColors}>清除</Button>
                </Space>
              )}
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                输出 300 dpi · PNG / SVG / PDF
              </Typography.Text>
            </Flex>
          ),
        },
      ]}
    />
  );
}
