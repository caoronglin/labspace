/** LabSpace-owned diagram model. Export an interoperable uncompressed mxGraph XML subset. */
export type Shape='process'|'terminal'|'decision';
export type DiagramNode={id:string;label:string;shape:Shape;x:number;y:number;width:number;height:number;color:string};
export type DiagramEdge={id:string;source:string;target:string};
export type Diagram={nodes:DiagramNode[];edges:DiagramEdge[]};
export const EMPTY_DIAGRAM:Diagram={nodes:[],edges:[]};
export const NODE_COLORS=['#DCEBFF','#C9F1E5','#FFF0CB','#E8E1FF','#FCE1E6'];
const bounded=(n:number,min:number,max:number)=>Math.max(min,Math.min(max,n));
const hex=(s:string)=>/^#[0-9a-f]{6}$/i.test(s);
const idOK=(s:string)=>/^[A-Za-z0-9_-]{1,80}$/.test(s);
const escape=(s:string)=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]!));
export const diagramId=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
export function addNode(graph:Diagram,shape:Shape,id:string):Diagram{
 if(graph.nodes.length>=250||!idOK(id)||graph.nodes.some(n=>n.id===id)||graph.edges.some(e=>e.id===id))return graph;
 const offset=graph.nodes.length%12;
 const node:DiagramNode={id,label:shape==='process'?'实验步骤':shape==='terminal'?'开始 / 结束':'条件判断',shape,x:40+(offset%4)*180,y:50+Math.floor(offset/4)*110,width:152,height:64,color:NODE_COLORS[shape==='terminal'?1:shape==='decision'?2:0]};
 return {...graph,nodes:[...graph.nodes,node]};
}
export function updateNode(g:Diagram,id:string,patch:Partial<DiagramNode>):Diagram{
 const current=g.nodes.find(n=>n.id===id);if(!current)return g;
 const next={...current,...patch,id:current.id};
 if(!['process','terminal','decision'].includes(next.shape)||!hex(next.color))return g;
 if(![next.x,next.y,next.width,next.height].every(Number.isFinite))return g;
 next.x=bounded(Math.round(next.x),0,12000);next.y=bounded(Math.round(next.y),0,12000);
 next.width=bounded(Math.round(next.width),88,500);next.height=bounded(Math.round(next.height),44,300);
 next.label=String(next.label).slice(0,160);
 if(JSON.stringify(current)===JSON.stringify(next))return g;
 return {...g,nodes:g.nodes.map(n=>n.id===id?next:n)};
}
export function connect(g:Diagram,source:string,target:string,id:string):Diagram{
 if(g.edges.length>=500||g.edges.some(e=>e.id===id)||g.nodes.some(n=>n.id===id)||source===target||!g.nodes.some(n=>n.id===source)||!g.nodes.some(n=>n.id===target)||g.edges.some(e=>e.source===source&&e.target===target)||!idOK(id))return g;
 return {...g,edges:[...g.edges,{source,target,id}]};
}
export function remove(g:Diagram,id:string):Diagram{
 return {nodes:g.nodes.filter(n=>n.id!==id),edges:g.edges.filter(e=>e.id!==id&&e.source!==id&&e.target!==id)};
}
export function template(steps:string[]):Diagram{
 let graph:Diagram=EMPTY_DIAGRAM;
 for(const [i,label] of steps.entries()){
   const nid='n'+(i+1),shape=i===0||i===steps.length-1?'terminal':'process';
   graph=addNode(graph,shape,nid);graph=updateNode(graph,nid,{label,x:40+(i%3)*210,y:54+Math.floor(i/3)*130,color:NODE_COLORS[i===0?1:i===steps.length-1?2:0]});
   if(i)graph=connect(graph,'n'+i,nid,'e'+i);
 }
 return graph;
}
export function diagramSize(graph:Diagram){
 return {width:Math.max(720,...graph.nodes.map(n=>n.x+n.width+60)),height:Math.max(460,...graph.nodes.map(n=>n.y+n.height+70))};
}
export function toDiagramXml(graph:Diagram,name:string){
 const {width,height}=diagramSize(graph);
 const nodes=graph.nodes.map(n=>`<mxCell id="${n.id}" vertex="1" parent="1" value="${escape(n.label)}" style="shape=${n.shape==='decision'?'rhombus':n.shape==='terminal'?'ellipse':'rectangle'};rounded=${n.shape==='process'?1:0};whiteSpace=wrap;html=0;fillColor=${n.color};strokeColor=#37526A;fontSize=14;"><mxGeometry x="${n.x}" y="${n.y}" width="${n.width}" height="${n.height}" as="geometry"/></mxCell>`).join('');
 const edges=graph.edges.map(e=>`<mxCell id="${e.id}" edge="1" parent="1" source="${e.source}" target="${e.target}" style="edgeStyle=orthogonalEdgeStyle;rounded=1;endArrow=block;html=0;strokeColor=#53738D;"><mxGeometry relative="1" as="geometry"/></mxCell>`).join('');
 return `<mxfile host="labspace-native" version="1"><diagram name="${escape(name)}"><mxGraphModel pageWidth="${width}" pageHeight="${height}" grid="1" gridSize="10"><root><mxCell id="0"/><mxCell id="1" parent="0"/>${edges}${nodes}</root></mxGraphModel></diagram></mxfile>`;
}
/** Only a LabSpace-native, fully supported document is editable by this core.
 * Unsupported fields and old compressed/complex files stay in compatibility mode, not truncated.
 */
export function readNativeXml(xml:string):Diagram|null{
 if(xml.length>2*1024*1024||/<!DOCTYPE|<!ENTITY/i.test(xml))return null;
 const doc=new DOMParser().parseFromString(xml,'application/xml'),file=doc.documentElement;
 if(doc.querySelector('parsererror')||file.tagName!=='mxfile'||file.getAttribute('host')!=='labspace-native'||file.getAttribute('version')!=='1'||file.children.length!==1)return null;
 const page=file.children[0],model=page.children[0],root=model?.children[0];
 if(page.tagName!=='diagram'||page.children.length!==1||model?.tagName!=='mxGraphModel'||model.children.length!==1||root?.tagName!=='root')return null;
 if(Array.from(file.attributes).some(a=>!['host','version'].includes(a.name))||Array.from(page.attributes).some(a=>a.name!=='name')||Array.from(model.attributes).some(a=>!['pageWidth','pageHeight','grid','gridSize'].includes(a.name))||root.attributes.length)return null;
 // Refuse unknown content rather than silently lose it.
 if(root.children.length>752)return null;
 const nodes:DiagramNode[]=[],edges:DiagramEdge[]=[],ids=new Set<string>();
 for(const cell of Array.from(root.children)){
  if(cell.tagName!=='mxCell')return null;
  const id=cell.getAttribute('id')||'';if(!idOK(id)||ids.has(id))return null;ids.add(id);
  if(id==='0'||id==='1'){if(cell.children.length||Array.from(cell.attributes).some(a=>!['id','parent'].includes(a.name))||(id==='1'&&cell.getAttribute('parent')!=='0'))return null;continue;}
  if(cell.getAttribute('parent')!=='1'||cell.children.length!==1)return null;
  const geom=cell.children[0];if(geom.tagName!=='mxGeometry'||geom.children.length||geom.getAttribute('as')!=='geometry')return null;
  const style=Object.fromEntries((cell.getAttribute('style')||'').split(';').filter(Boolean).map(item=>item.split('=')));
  if(cell.getAttribute('vertex')==='1'){
   const shape=style.shape==='rectangle'?'process':style.shape==='ellipse'?'terminal':style.shape==='rhombus'?'decision':null;
   if(!shape||style.html!=='0'||style.strokeColor!=='#37526A'||style.fontSize!=='14'||style.whiteSpace!=='wrap'||style.rounded!==(shape==='process'?'1':'0')||!hex(style.fillColor)||Object.keys(style).some(k=>!['shape','rounded','whiteSpace','html','fillColor','strokeColor','fontSize'].includes(k)))return null;
   const numbers=['x','y','width','height'].map(k=>geom.hasAttribute(k)?Number(geom.getAttribute(k)):NaN);
   const [x,y,width,height]=numbers;
   if(!numbers.every(Number.isFinite)||x<0||y<0||x>12000||y>12000||width<88||width>500||height<44||height>300)return null;
   const label=cell.getAttribute('value')||'';if(label.length>160)return null;
   if(Array.from(cell.attributes).some(a=>!['id','vertex','parent','value','style'].includes(a.name))||Array.from(geom.attributes).some(a=>!['x','y','width','height','as'].includes(a.name)))return null;
   nodes.push({id,label,shape,x,y,width,height,color:style.fillColor});
  }else if(cell.getAttribute('edge')==='1'){
   const source=cell.getAttribute('source')||'',target=cell.getAttribute('target')||'';
   if(source===target||!source||!target||geom.getAttribute('relative')!=='1'||style.edgeStyle!=='orthogonalEdgeStyle'||style.rounded!=='1'||style.endArrow!=='block'||style.html!=='0'||style.strokeColor!=='#53738D'||Object.keys(style).some(k=>!['edgeStyle','rounded','endArrow','html','strokeColor'].includes(k)))return null;
   if(Array.from(cell.attributes).some(a=>!['id','edge','parent','source','target','style'].includes(a.name))||Array.from(geom.attributes).some(a=>!['relative','as'].includes(a.name)))return null;
   edges.push({id,source,target});
  }else return null;
 }
 const nodeIds=new Set(nodes.map(n=>n.id));
 if(nodes.length>250||edges.length>500||!ids.has('0')||!ids.has('1')||edges.some(e=>!nodeIds.has(e.source)||!nodeIds.has(e.target)))return null;
 const size=diagramSize({nodes,edges});
 if(Number(model.getAttribute('pageWidth'))!==size.width||Number(model.getAttribute('pageHeight'))!==size.height||model.getAttribute('grid')!=='1'||model.getAttribute('gridSize')!=='10')return null;
 return {nodes,edges};
}
export function nodeText(n:DiagramNode):string[]{
 const limit=Math.max(6,Math.floor(n.width/15));
 const text=n.label.replace(/\s+/g,' ').trim();
 const chars=Array.from(text);const lines:string[]=[];
 for(let i=0;i<chars.length;i+=limit)lines.push(chars.slice(i,i+limit).join(''));
 const max=Math.max(1,Math.floor((n.height-12)/17));
 return lines.length>max?[...lines.slice(0,max-1),lines[max-1].slice(0,Math.max(1,limit-1))+'…']:lines;
}
export function edgePath(source:DiagramNode,target:DiagramNode):string{
 const sx=source.x+source.width/2,sy=source.y+source.height/2,tx=target.x+target.width/2,ty=target.y+target.height/2;
 if(Math.abs(tx-sx)>Math.abs(ty-sy)){
  const forward=tx>sx,x1=forward?source.x+source.width:source.x,x2=forward?target.x:target.x+target.width,mid=(x1+x2)/2;
  return `M ${x1} ${sy} H ${mid} V ${ty} H ${x2}`;
 }
 const forward=ty>sy,y1=forward?source.y+source.height:source.y,y2=forward?target.y:target.y+target.height,mid=(y1+y2)/2;
 return `M ${sx} ${y1} V ${mid} H ${tx} V ${y2}`;
}
export function toDiagramSvg(g:Diagram):string{
 const {width,height}=diagramSize(g),indexed=new Map(g.nodes.map(n=>[n.id,n]));
 const links=g.edges.map(e=>{const a=indexed.get(e.source),b=indexed.get(e.target);return a&&b?`<path d="${edgePath(a,b)}" fill="none" stroke="#53738D" stroke-width="2" marker-end="url(#arrow)"/>`:''}).join('');
 const nodes=g.nodes.map(n=>{
  const x=n.x,y=n.y,w=n.width,h=n.height;
  const outline=n.shape==='decision'?`<polygon points="${x+w/2},${y} ${x+w},${y+h/2} ${x+w/2},${y+h} ${x},${y+h/2}"`:n.shape==='terminal'?`<ellipse cx="${x+w/2}" cy="${y+h/2}" rx="${w/2}" ry="${h/2}"`:`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="10"`;
  const lines=nodeText(n);
  return `${outline} fill="${n.color}" stroke="#37526A" stroke-width="2"/><text x="${x+w/2}" y="${y+h/2-(lines.length-1)*8.5+5}" text-anchor="middle" font-family="sans-serif" font-size="14" fill="#16324A">${lines.map((l,i)=>`<tspan x="${x+w/2}" dy="${i?17:0}">${escape(l)}</tspan>`).join('')}</text>`;
 }).join('');
 return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><defs><marker id="arrow" markerWidth="8" markerHeight="8" refX="7" refY="3" orient="auto"><path d="M0 0 L8 3 L0 6Z" fill="#53738D"/></marker></defs><rect width="100%" height="100%" fill="#fff"/>${links}${nodes}</svg>`;
}
