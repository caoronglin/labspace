import { lazy,memo,Suspense } from 'react';
import { Empty, Skeleton, Space, Typography } from 'antd';
import BasicPreview from './BasicPreview';
import { toNumber, type ParsedTable } from './plotTable';
import { BUILTIN_PALETTES } from './PlotColorModal';
import {aggregateSeries} from './plotPreviewMath';
const AdvancedPreview=lazy(()=>import('./AdvancedPreview'));

/**
 * 浏览器内 AntV 实时预览。
 *
 * 只负责「按模板把表格画出来」：模板不支持或数据不足时给一句说明并引导到服务端成品，
 * 不在这里做提交、不碰参数表单。
 */
function PreviewChart({
  chartId,
  table,
  values, palette, customColors,
}: {
  chartId: string;
  table: ParsedTable;
  values: Record<string, unknown>;
  palette: string; customColors: string[];
}) {
  if (chartId==='tree')return <Empty description="系统发育树按 Newick 结构在服务端绘制；提交后查看实际分支与长度。" image={Empty.PRESENTED_IMAGE_SIMPLE}/>;
  if (!table.rows.length) {
    return <Empty description="粘贴或上传数据后显示实时预览" image={Empty.PRESENTED_IMAGE_SIMPLE} />;
  }
  const { headers, rows } = table;
  const colors = customColors.length ? customColors : BUILTIN_PALETTES.find(p=>p.key===palette)?.colors || BUILTIN_PALETTES[0].colors;
  const pick = (key: string, fallback?: string) => {
    const v = values[key];
    return typeof v === 'string' && v ? v : fallback;
  };
  const x = pick('x', headers[0]);
  const y = pick('y', headers[1]);
  const group = pick('group');

  if (chartId === 'bar' && x && y) {
    return <BasicPreview type="bar" points={aggregateSeries(table,x,y,group,String(values.agg??'mean'))} xLabel={x} yLabel={y} colors={colors} horizontal={Boolean(values.horizontal)}/>;
  }
  if (chartId === 'line' && x && y) {
    const numericX=rows.every(r=>Number.isFinite(toNumber(r[x])));
    return <><Typography.Text type="secondary">同一横坐标与分组的重复观测按均值预览；成品另计算置信区间。</Typography.Text><BasicPreview type="line" points={aggregateSeries(table,x,y,group,'mean',numericX)} xLabel={x} yLabel={y} colors={colors}/></>;
  }
  if(['scatter','box','heatmap','volcano'].includes(chartId))return <Suspense fallback={<Skeleton active/>}><AdvancedPreview chartId={chartId} table={table} values={values} colors={colors}/></Suspense>;
  if(chartId==='pca')return <Empty description="主成分分析需要对完整数值矩阵进行分解。成品将显示真实 PC1/PC2 与解释方差，不以原始两列冒充 PCA。" image={Empty.PRESENTED_IMAGE_SIMPLE}/>;
  if(chartId==='violin')return <Empty description="小提琴图需要计算完整分布密度；请生成服务端成品，不以箱线图代替。" image={Empty.PRESENTED_IMAGE_SIMPLE}/>;
  return (
    <Empty
      image={Empty.PRESENTED_IMAGE_SIMPLE}
      description={(
        <Space orientation="vertical" size={2}>
          <span>此图表需要完整数据的服务端计算</span>
          <Typography.Text type="secondary">点击「渲染并保存」后查看真实成品，不显示近似或虚构图形。</Typography.Text>
        </Space>
      )}
    >
    </Empty>
  );
}
export default memo(PreviewChart);
