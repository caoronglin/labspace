import {memo,useLayoutEffect,useRef,useState} from 'react';
import {Empty,Typography} from 'antd';
import type {Point} from './plotPreviewMath';

/** Lightweight, native vector preview for two frequently used scientific plots.
 * The complete table still goes to the server for final statistics/export. */
function BasicPreview({type,points,xLabel,yLabel,colors,horizontal=false}:{type:'bar'|'line';points:Point[];xLabel:string;yLabel:string;colors:string[];horizontal?:boolean}){
 const root=useRef<HTMLDivElement>(null),[available,setAvailable]=useState(740);
 useLayoutEffect(()=>{
  const node=root.current;if(!node)return;
  const measure=()=>{const width=Math.round(node.clientWidth);if(width>0)setAvailable(width)};
  measure();const observer=new ResizeObserver(measure);observer.observe(node);return()=>observer.disconnect();
 },[Boolean(points.length)]);
 if(!points.length)return <Empty description="没有可绘制的数值" image={Empty.PRESENTED_IMAGE_SIMPLE}/>;
 // A huge categorical plot is unreadable regardless of renderer: display a
 // clearly identified prefix while preserving the full input for export.
 const categories=[...new Set(points.map(p=>p.x))],groups=[...new Set(points.map(p=>p.group))],bars=type==='bar';
 const visibleCategories=bars?categories.slice(0,Math.min(80,Math.max(1,Math.floor(800/groups.length)))):categories;
 const keep=new Set(visibleCategories),data=bars?points.filter(p=>keep.has(p.x)):points;
 const W=Math.max(275,Math.min(1000,available)),H=Math.max(285,Math.min(390,W*.65)),left=horizontal?Math.min(115,W*.28):58,right=15,top=20,bottom=60,iw=W-left-right,ih=H-top-bottom;
 const lows=data.map(p=>p.y),low=Math.min(...lows,bars?0:Infinity),high=Math.max(...lows,bars?0:-Infinity);
 const ymin=low===high?low-Math.max(1,Math.abs(low)*.05):low,ymax=low===high?high+Math.max(1,Math.abs(high)*.05):high;
 const val=(value:number)=>horizontal?left+(value-ymin)/(ymax-ymin)*iw:top+ih-(value-ymin)/(ymax-ymin)*ih;
 const numeric=!bars&&categories.every(k=>typeof k==='number'),minX=Number(categories[0]),maxX=Number(categories.at(-1));
 const cat=new Map(visibleCategories.map((v,i)=>[v,i]));
 const category=(v:string|number)=>numeric?left+(maxX===minX?.5:(Number(v)-minX)/(maxX-minX))*iw:horizontal?top+(Number(cat.get(v))+.5)/visibleCategories.length*ih:left+(Number(cat.get(v))+.5)/visibleCategories.length*iw;
 const color=new Map(groups.map((g,i)=>[g,colors[i%colors.length]||'#2563eb']));
 const series=new Map<string,Point[]>();for(const p of data){const list=series.get(p.group)??[];list.push(p);series.set(p.group,list);}
 if(!numeric&&!bars)for(const ps of series.values())ps.sort((a,b)=>(cat.get(a.x)??0)-(cat.get(b.x)??0));
 const fmt=(n:string|number)=>typeof n==='number'?String(Number(n.toPrecision(4))):n.length>17?n.slice(0,15)+'…':n;
 const displayedTicks=visibleCategories.filter((_,i)=>i%Math.max(1,Math.ceil(visibleCategories.length/Math.max(3,Math.floor((horizontal?ih:iw)/70))))===0);
 const size=(horizontal?ih:iw)/visibleCategories.length*.76/groups.length;
 const yTicks=Array.from({length:6},(_,i)=>ymin+(ymax-ymin)*i/5);
 const aria=type==='line'?'折线趋势预览':'柱状比较预览';
 return <div className="d509-native-plot" ref={root}>
  {bars&&visibleCategories.length<categories.length&&<Typography.Text type="secondary">预览前 {visibleCategories.length} / {categories.length} 个类别；成品使用完整数据。</Typography.Text>}
  {groups.some(Boolean)&&<div className="d509-native-plot-legend">{groups.slice(0,24).map(g=><span key={g}><i style={{backgroundColor:color.get(g)}}/>{g||'未分组'}</span>)}{groups.length>24&&<span>另有 {groups.length-24} 个分组</span>}</div>}
  <svg role="img" aria-label={aria} viewBox={`0 0 ${W} ${H}`} xmlns="http://www.w3.org/2000/svg">
   <title>{aria}：{xLabel} / {yLabel}</title>
   {yTicks.map(t=><g key={t}>{horizontal?<><line x1={val(t)} y1={top} x2={val(t)} y2={top+ih} className="d509-plot-gridline"/><text x={val(t)} y={top+ih+20} textAnchor="middle">{fmt(t)}</text></>:<><line x1={left} y1={val(t)} x2={W-right} y2={val(t)} className="d509-plot-gridline"/><text x={left-8} y={val(t)+4} textAnchor="end">{fmt(t)}</text></>}</g>)}
   {displayedTicks.map((v,i)=><text key={i} x={horizontal?left-8:category(v)} y={horizontal?category(v)+4:top+ih+20} textAnchor={horizontal?'end':'middle'}><title>{String(v)}</title>{fmt(v)}</text>)}
   <path d={`M${left},${top}V${top+ih}H${W-right}`} fill="none" className="d509-plot-axis"/>
   {bars?data.map(p=>{const offset=(groups.indexOf(p.group)-(groups.length-1)/2)*size,zero=val(0),v=val(p.y),c=category(p.x)+offset;return <rect key={JSON.stringify([p.x,p.group])} x={horizontal?Math.min(zero,v):c-size*.46} y={horizontal?c-size*.46:Math.min(zero,v)} width={horizontal?Math.max(0.75,Math.abs(v-zero)):Math.max(.75,size*.92)} height={horizontal?Math.max(.75,size*.92):Math.max(.75,Math.abs(v-zero))} fill={color.get(p.group)}><title>{p.x} · {p.group} · {fmt(p.y)}</title></rect>}):
      [...series].map(([g,ps])=><g key={g}><polyline points={ps.map(p=>`${category(p.x)},${val(p.y)}`).join(' ')} fill="none" stroke={color.get(g)} strokeWidth={2} vectorEffect="non-scaling-stroke"/>{ps.length<=180&&ps.map(p=><circle key={String(p.x)} cx={category(p.x)} cy={val(p.y)} r={3} fill={color.get(g)}><title>{p.x} · {g} · {fmt(p.y)}</title></circle>)}</g>)}
   <text x={left+iw/2} y={H-12} textAnchor="middle">{horizontal?yLabel:xLabel}</text><text transform={`translate(18 ${top+ih/2}) rotate(-90)`} textAnchor="middle">{horizontal?xLabel:yLabel}</text>
  </svg>
 </div>
}
export default memo(BasicPreview);
