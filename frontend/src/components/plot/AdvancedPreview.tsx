import {Empty} from 'antd';
import {Box,Heatmap,Scatter} from '@ant-design/plots';
import {toNumber,type ParsedTable} from './plotTable';
import {heatmapCells} from './plotPreviewMath';

export default function AdvancedPreview({chartId,table,values,colors}:{chartId:string;table:ParsedTable;values:Record<string,unknown>;colors:string[]}){
 const {headers,rows}=table;
 const pick=(key:string,fallback?:string)=>typeof values[key]==='string'&&values[key]?String(values[key]):fallback;
 const x=pick('x',headers[0]),y=pick('y',headers[1]),group=pick('group');
 const colorScale={color:{range:colors}};
  if (chartId === 'scatter' && x && y) {
    return (
      <Scatter
        data={rows.map((r) => ({ x: toNumber(r[x]), y: toNumber(r[y]), group: group ? r[group] : '' })).filter(r=>Number.isFinite(r.x)&&Number.isFinite(r.y))}
        xField="x"
        yField="y"
        colorField={group ? 'group' : undefined}
        height={360}
        scale={colorScale}
      />
    );
  }
  if (chartId === 'box' && x && y) {
    return (
      <Box
        data={rows.map((r) => ({ x: r[x], y: toNumber(r[y]), group: group ? r[group] : '' })).filter(r=>Number.isFinite(r.y))}
        xField="x"
        yField="y"
        colorField={group ? 'group' : undefined}
        height={360}
        scale={colorScale}
      />
    );
  }
  if (chartId === 'heatmap') {
    const data=heatmapCells(table,values);
    const ramps:Record<string,string[]>={RdBu_r:['#2166ac','#f7f7f7','#b2182b'],viridis:['#440154','#21918c','#fde725'],YlGnBu:['#ffffd9','#41b6c4','#081d58'],coolwarm:['#3b4cc0','#ddd','#b40426'],magma:['#000004','#b73779','#fcfdbf']};
    return (
      <Heatmap
        data={data.filter(r=>Number.isFinite(r.value))}
        xField="x"
        yField="y"
        colorField="value"
        height={360}
        scale={{color:{range:ramps[String(values.cmap??'RdBu_r')]??ramps.RdBu_r}}}
        style={{ stroke: '#fff', lineWidth: 1 }}
      />
    );
  }
  if (chartId === 'volcano' && rows.length) {
    const gx = pick('x', 'log2fc');
    const gy = pick('y', 'padj');
    if (gx && gy) {
      return (
        <Scatter
          data={rows.filter(r=>toNumber(r[gy])>=0&&toNumber(r[gy])<=1).map((r) => {const f=toNumber(r[gx]),p=toNumber(r[gy]),fc=Number(values.fc_cut??1),pc=Number(values.p_cut??.05);return {x:f,y:-Math.log10(Math.max(p,1e-300)),group:p<pc&&f>=fc?'上调':p<pc&&f<=-fc?'下调':'不显著'}}).filter(r=>Number.isFinite(r.x)&&Number.isFinite(r.y))}
          xField="x"
          yField="y"
          height={360}
          colorField="group"
          scale={{color:{domain:['不显著','上调','下调'],range:['#94a3b8',colors[0],'#2563eb']}}}
          axis={{ x: { title: 'log2FC' }, y: { title: '-log10(p)' } }}
        />
      );
    }
  }
  return <Empty description="数据不足，无法显示实时预览" image={Empty.PRESENTED_IMAGE_SIMPLE}/>;
}
