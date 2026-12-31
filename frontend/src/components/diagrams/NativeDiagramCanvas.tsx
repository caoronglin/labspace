import {useEffect,useMemo,useRef,useState} from 'react';
import {Button,Card,Flex,Input,InputNumber,Segmented,Tag,Typography,Select} from 'antd';
import {addNode,connect,diagramId,diagramSize,edgePath,nodeText,NODE_COLORS,remove,updateNode,type Diagram,type DiagramNode,type Shape} from './model';

type Drag={node:string;start:{x:number;y:number};original:DiagramNode;before:Diagram};
export default function NativeDiagramCanvas({graph,onChange}:{graph:Diagram;onChange:(next:Diagram)=>void}){
 const [selected,setSelected]=useState('');
 const [linking,setLinking]=useState(false);
 const [origin,setOrigin]=useState('');
 const [zoom,setZoom]=useState('100');
 const [viewportWidth,setViewportWidth]=useState(0);
 const [undo,setUndo]=useState<Diagram[]>([]);
 const [redo,setRedo]=useState<Diagram[]>([]);
 const [draft,setDraft]=useState<Diagram|null>(null);
 const svg=useRef<SVGSVGElement>(null),drag=useRef<Drag|null>(null),inspector=useRef<HTMLDivElement>(null),viewport=useRef<HTMLDivElement>(null);
 const shown=draft??graph,selectedNode=shown.nodes.find(n=>n.id===selected),selectedEdge=shown.edges.find(e=>e.id===selected);
 const size=diagramSize(shown),effectiveZoom=zoom==='fit'?Math.max(20,Math.min(100,Math.floor(viewportWidth/size.width*100))):Number(zoom),canvasWidth=Math.max(Math.ceil(size.width*effectiveZoom/100),viewportWidth),worldWidth=canvasWidth*100/effectiveZoom,indexed=useMemo(()=>new Map(shown.nodes.map(n=>[n.id,n])),[shown.nodes]);
 useEffect(()=>{const el=viewport.current;if(!el)return;const update=()=>setViewportWidth(el.clientWidth);const observer=new ResizeObserver(update);observer.observe(el);update();return()=>observer.disconnect()},[]);
 const commit=(next:Diagram,before=graph)=>{
   if(next===before||JSON.stringify(next)===JSON.stringify(before))return;
   setUndo(v=>[...v.slice(-39),before]);setRedo([]);onChange(next);
 };
 const choose=(id:string)=>{
   if(!linking){setSelected(id);return;}
   if(!origin){setOrigin(id);setSelected(id);return;}
   if(id!==origin){commit(connect(graph,origin,id,diagramId()));setLinking(false);setOrigin('');setSelected(id);}
 };
 const add=(shape:Shape)=>{const id=diagramId();const next=addNode(graph,shape,id);commit(next);setSelected(id)};
 const undoAction=()=>{const old=undo.at(-1);if(old){setUndo(v=>v.slice(0,-1));setRedo(v=>[...v,graph]);onChange(old)}};
 const redoAction=()=>{const next=redo.at(-1);if(next){setRedo(v=>v.slice(0,-1));setUndo(v=>[...v,graph]);onChange(next)}};
 const point=(e:React.PointerEvent<SVGElement>)=>{const transform=svg.current?.getScreenCTM();if(!transform)return {x:0,y:0};const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(transform.inverse());return {x:p.x,y:p.y}};
 return <Flex vertical gap={10} className="d509-native-diagram" style={{height:'100%',minWidth:0,padding:12}}>
   <Flex wrap gap={6} align="center">
     <Button onClick={()=>add('process')} disabled={graph.nodes.length>=250}>步骤</Button>
     <Button onClick={()=>add('terminal')} disabled={graph.nodes.length>=250}>起止</Button>
     <Button onClick={()=>add('decision')} disabled={graph.nodes.length>=250}>判断</Button>
     <Button type={linking?'primary':'default'} disabled={graph.nodes.length<2} onClick={()=>{setLinking(!linking);setOrigin('')}}>连接节点</Button>
     <Button className="d509-diagram-mobile-edit" disabled={!selectedNode&&!selectedEdge} aria-label="编辑所选对象属性" onClick={()=>inspector.current?.scrollIntoView({block:"start",behavior:"smooth"})}>编辑属性</Button>
     <Button disabled={!selectedNode&&!selectedEdge} danger onClick={()=>{commit(remove(graph,selected));setSelected('')}}>删除所选</Button>
     <Button disabled={!undo.length} onClick={undoAction}>撤销</Button><Button disabled={!redo.length} onClick={redoAction}>重做</Button>
     <Segmented value={zoom} onChange={setZoom} aria-label="画布缩放" options={[{label:'适应',value:'fit'},{label:'50%',value:'50'},{label:'75%',value:'75'},{label:'100%',value:'100'},{label:'150%',value:'150'}]}/>
     <Tag>{graph.nodes.length} 个节点 · {graph.edges.length} 条连线</Tag>
   </Flex>
   <Typography.Text type="secondary">{linking?(origin?'选择目标节点；再次点“连接节点”取消':'先选择起始节点，再选择目标节点'):'选择或拖动节点；键盘方向键微调位置；画布可以独立滚动。'}</Typography.Text>
   <div className="d509-diagram-layout">
    <div ref={viewport} className="d509-diagram-viewport" style={{overflow:'auto',minHeight:320,background:'#F2F6FA',border:'1px solid var(--ant-color-border-secondary)',borderRadius:10}}>
     <svg ref={svg} aria-label="原生流程图画布" width={canvasWidth} height={size.height*effectiveZoom/100} viewBox={`0 0 ${worldWidth} ${size.height}`}
      onPointerDown={e=>{if(e.target===svg.current&&!linking)setSelected('')}}>
      <defs><pattern id="lab-diagram-grid" width="20" height="20" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="1" fill="#C7D5E0"/></pattern><marker id="lab-diagram-arrow" markerWidth="8" markerHeight="8" refX="7" refY="3" orient="auto"><path d="M0 0 L8 3 L0 6Z" fill="#53738D"/></marker></defs>
      <rect width="100%" height="100%" fill="url(#lab-diagram-grid)" pointerEvents="none"/>
      {!shown.nodes.length&&<text x="24" y="46" fontSize="16" fill="#37526A">添加「步骤」「起止」或「判断」开始设计</text>}
      {shown.edges.map(e=>{const a=indexed.get(e.source),b=indexed.get(e.target);if(!a||!b)return null;const path=edgePath(a,b);return <g key={e.id} role="button" tabIndex={0} aria-label={`连接 ${a.label} 至 ${b.label}`} onClick={()=>setSelected(e.id)} onKeyDown={event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();setSelected(e.id)}}}><path d={path} fill="none" stroke="transparent" strokeWidth={16}/><path d={path} fill="none" stroke={e.id===selected?'#2b5ce6':'#53738D'} strokeWidth={e.id===selected?4:2} markerEnd="url(#lab-diagram-arrow)" pointerEvents="none"/><circle cx={(a.x+a.width/2+b.x+b.width/2)/2} cy={(a.y+a.height/2+b.y+b.height/2)/2} r={5} fill="#fff" stroke={e.id===selected?'#2b5ce6':'#53738D'} strokeWidth={2}/></g>})}
      {shown.nodes.map(n=>{
        const lines=nodeText(n),stroke=n.id===selected?'#2B5CE6':'#37526A',attrs={fill:n.color,stroke,strokeWidth:n.id===selected?3:1.6};
        return <g data-diagram-node={n.id} key={n.id} role="button" tabIndex={0} aria-label={`节点 ${n.label}`} transform={`translate(${n.x} ${n.y})`} style={{cursor:linking?'crosshair':'grab',touchAction:'none'}} onPointerDown={e=>{
          if(e.button!==0)return;e.stopPropagation();
          if(linking){choose(n.id);return;}
          setSelected(n.id);drag.current={node:n.id,start:point(e),original:n,before:graph};e.currentTarget.setPointerCapture(e.pointerId);
        }} onPointerMove={e=>{const d=drag.current;if(d?.node!==n.id)return;const p=point(e);setDraft(updateNode(d.before,n.id,{x:d.original.x+p.x-d.start.x,y:d.original.y+p.y-d.start.y}))}}
        onPointerUp={e=>{const d=drag.current;if(d?.node!==n.id)return;const p=point(e);drag.current=null;setDraft(null);if(e.currentTarget.hasPointerCapture(e.pointerId))e.currentTarget.releasePointerCapture(e.pointerId);commit(updateNode(d.before,n.id,{x:d.original.x+p.x-d.start.x,y:d.original.y+p.y-d.start.y}),d.before)}}
        onPointerCancel={()=>{drag.current=null;setDraft(null)}} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();choose(n.id)}else if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)){e.preventDefault();setSelected(n.id);commit(updateNode(graph,n.id,{x:n.x+(e.key==='ArrowLeft'?-10:e.key==='ArrowRight'?10:0),y:n.y+(e.key==='ArrowUp'?-10:e.key==='ArrowDown'?10:0)}))}}}>
          <title>{n.label}</title>
          {n.shape==='decision'?<polygon points={`${n.width/2},0 ${n.width},${n.height/2} ${n.width/2},${n.height} 0,${n.height/2}`} {...attrs}/>:n.shape==='terminal'?<ellipse cx={n.width/2} cy={n.height/2} rx={n.width/2} ry={n.height/2} {...attrs}/>:<rect width={n.width} height={n.height} rx={10} {...attrs}/>}
          <text x={n.width/2} y={n.height/2-(lines.length-1)*8.5+5} fontSize={14} fill="#16324A" textAnchor="middle" pointerEvents="none">{lines.map((l,i)=><tspan key={i} x={n.width/2} dy={i?17:0}>{l}</tspan>)}</text>
        </g>
      })}
     </svg>
    </div>
    <div ref={inspector} style={{minWidth:0}}><Card size="small" title="所选对象" className="d509-diagram-inspector">
      {selectedNode?<Flex vertical gap={8}>
        <label>节点名称<Input aria-label="节点名称" key={selectedNode.id+'label'} value={selectedNode.label} maxLength={160} onChange={e=>commit(updateNode(graph,selectedNode.id,{label:e.target.value}))}/></label>
        <label>节点形状<Select aria-label="节点形状" value={selectedNode.shape} onChange={shape=>commit(updateNode(graph,selectedNode.id,{shape}))} style={{width:'100%'}} options={[{value:'process',label:'实验步骤'},{value:'terminal',label:'起止'},{value:'decision',label:'条件判断'}]}/></label>
        <label>填充颜色<Select aria-label="节点填充颜色" value={selectedNode.color} onChange={color=>commit(updateNode(graph,selectedNode.id,{color}))} style={{width:'100%'}} options={NODE_COLORS.map((c,i)=>({value:c,label:<Flex gap={8} align="center"><span style={{background:c,border:'1px solid #888',width:18,height:18,borderRadius:4}}/>{['科研蓝','实验绿','判断黄','分析紫','标记粉'][i]}</Flex>}))}/></label>
        <Flex gap={6} wrap>
          <label>宽度<InputNumber aria-label="节点宽度" min={88} max={500} value={selectedNode.width} onChange={v=>v!=null&&commit(updateNode(graph,selectedNode.id,{width:v}))}/></label>
          <label>高度<InputNumber aria-label="节点高度" min={44} max={300} value={selectedNode.height} onChange={v=>v!=null&&commit(updateNode(graph,selectedNode.id,{height:v}))}/></label>
        </Flex>
      </Flex>:selectedEdge?<Typography.Text>已选择连接线，可删除并重新连线。</Typography.Text>:<Typography.Text type="secondary">选择画布中的节点或连接线。</Typography.Text>}
    </Card></div>
   </div>
 </Flex>
}
