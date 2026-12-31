import type { PlotChart } from '../../services/api';
import { parseTable,toNumber,type ParsedTable } from './plotTable.ts';

export const COLUMN_KEYS=new Set(['x','y','group','gene','value','score','chr','pos','start','end']);
export const columnKey=(key:string)=>COLUMN_KEYS.has(key);

/**
 * 表单初值：checkbox 关、number 空、select 取第一项。
 *
 * 传了 `dataText` 时，文本类参数顺手认领同名列（`x`/`y`/`group` 这种列名与参数同名的模板
 * 一选模板就能出图）；示例数据带自己的 `params`，所以不传 `dataText`，避免先猜再被覆盖。
 */
export function defaultParams(chart: PlotChart | undefined, dataText?: string): Record<string, unknown> {
  const init: Record<string, unknown> = {};
  if (!chart) return init;
  const headers = dataText === undefined ? undefined : parseTable(dataText, 0).headers;
  chart.params.forEach((spec) => {
    if (spec.type === 'checkbox') init[spec.key] = false;
    else if (spec.type === 'number') init[spec.key] = undefined;
    else if (spec.type === 'select') init[spec.key] = spec.options?.[0];
    else if (headers && spec.type === 'text' && columnKey(spec.key)) {
      const aliases: Record<string,string[]> = { x:['x','position_mb','category','position','time','dose'], y:['y','mean_index','value','count'], group:['group','condition','treatment'], gene:['gene','id'], value:['value','score'],score:['score','rank','stat'],chr:['chr','chrom','chromosome'],pos:['pos','position','bp'],start:['start','begin'],end:['end','stop'] };
      if(chart.id==='volcano'){aliases.x=['log2fc','log2FoldChange','logFC','lfc'];aliases.y=['padj','pvalue','p','qvalue']}
      if(chart.id==='manhattan')aliases.y=['pvalue','p','padj'];
      if(chart.id==='heatmap'){aliases.x=['x','column','sample'];aliases.y=['y','row','gene'];}
      const hit=(aliases[spec.key] || [spec.key]).find(h=>headers.includes(h));
      init[spec.key] = hit??(chart.id!=='heatmap'&&['x','y','gene'].includes(spec.key)?headers[spec.key==='y'?1:0]:undefined);
    }
  });
  if(chart.id==='heatmap'&&!['x','y','value'].every(k=>init[k]))for(const k of ['x','y','value'])init[k]=undefined;
  return init;
}

export function validatePlotInputs(chartId:string,table:ParsedTable,values:Record<string,unknown>):string {
  if(chartId==='tree')return typeof values.newick==='string'&&values.newick.trim()?'':'请填写 Newick 树字符串';
  if(table.error)return table.error;
  if(!table.totalRows)return '请先导入数据表';
  const required:Record<string,string[]>={bar:['x','y'],line:['x','y'],scatter:['x','y'],box:['x','y'],violin:['x','y'],volcano:['x','y'],circos:['chr','start','end','value'],manhattan:['chr','pos','y'],gsea:['gene','score']};
  if(chartId==='heatmap'){
    const selected=['x','y','value'].filter(k=>values[k]);
    if(selected.length&&selected.length!==3)return '长表热图需要同时指定列、行和数值；矩阵热图请清空这三项';
    if(!selected.length&&(table.headers.length<3||table.totalRows<2))return '矩阵热图至少需要两行、两列数值和一个行名列';
    if(selected.length===3)required.heatmap=selected;
  }
  if(chartId==='venn'){
    const sets=Array.isArray(values.sets)?values.sets:String(values.sets??'').split(',').map(s=>s.trim()).filter(Boolean);
    if(sets.length<2||sets.length>3||sets.some(k=>!table.headers.includes(String(k))))return '请选择 2–3 个真实的集合列（0/1）';
  }
  if(chartId==='gsea'&&!String(values.gmt??'').trim())return 'GSEA 还需要基因集 GMT 内容';
  if(chartId==='pca'&&(table.totalRows<3||table.headers.filter(h=>h!==values.group&&table.rows.some(r=>Number.isFinite(toNumber(r[h])))).length<2))return 'PCA 需要至少 3 行样本与 2 个数值特征';
  for(const key of required[chartId]??[]){
    const col=String(values[key]??'');
    if(!table.headers.includes(col))return '请先选择正确的数据列';
    const numeric=['value','score','pos','start','end'].includes(key)||(key==='y'&&!(chartId==='heatmap'))||(key==='x'&&['scatter','volcano'].includes(chartId));
    if(numeric&&!table.rows.some(r=>Number.isFinite(toNumber(r[col]))))return `列「${col}」没有有效数值`;
  }
  if(values.group&&!table.headers.includes(String(values.group)))return '分组列不存在，请重新选择或清空';
  if(chartId==='line'&&table.rows.some(r=>!r[String(values.x??'')]?.trim()||!Number.isFinite(toNumber(r[String(values.y??'')]))))return '折线图存在缺失横坐标或非数值观测，请先核对数据；不会默默跨缺失值连线。';
  if(chartId==='volcano'||chartId==='manhattan'){
    const y=String(values.y??'');
    if(table.rows.some(r=>Number.isFinite(toNumber(r[y]))&&(toNumber(r[y])<0||toNumber(r[y])>1)))return 'P 值必须在 0 到 1 之间';
  }
  return '';
}

/** 提交参数：去掉空值，再补上色板 / 尺寸 / 从「配色搭配」带来的颜色。 */
export function payloadParams(
  values: Record<string, unknown>,
  style: { palette: string; width: number; height: number; customColors: string[] },
): Record<string, unknown> {
  const clean: Record<string, unknown> = {};
  Object.entries(values).forEach(([k, v]) => {
    if (v === undefined || v === '' || v === null) return;
    clean[k] = v;
  });
  clean.palette = style.palette;
  clean.width = style.width;
  clean.height = style.height;
  if (style.customColors.length) clean.colors = style.customColors;
  return clean;
}
