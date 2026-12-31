import {useState} from 'react';
import {useSearchParams} from 'react-router-dom';
import {Alert,App,Button,Card,Drawer,Empty,Flex,Input,Segmented,Tag,Typography} from 'antd';
import {useQuery,useMutation} from '@tanstack/react-query';
import {useAuth} from '../../app/AuthContext';
import {errText} from '../../utils/err';
import {useDebounced} from '../../hooks/useDebounced';
import {ops,type Stock} from './api';
import {BadgeState,Load,OpsForm,Person,SmallNote,Time,labToday,opsKey,options,useManager,useOpsRefresh,useProjectOptions,type Dialog,type Field} from './common';

const fields:Field[]=[{key:'name',label:'物品名称',required:true},{key:'kind',label:'类别',mode:'select',required:true,options:options(['consumable','reagent','sample','plasmid','strain','other'])},{key:'code',label:'库存编号（留空自动生成）'},{key:'batch',label:'物品批次'},{key:'expires_on',label:'有效期至',mode:'date'},{key:'location',label:'存放位置'},{key:'unit',label:'计量单位',required:true},{key:'low_threshold',label:'低库存预警阈值',mode:'number',min:0},{key:'notes',label:'说明',mode:'long'}];
const expired=(s:Stock)=>!!s.expires_on&&s.expires_on<labToday();
function StockDetail({item,writable,close,setForm}:{item:Stock;writable:boolean;close:()=>void;setForm:(f:Dialog)=>void}){
 const q=useQuery({queryKey:[...opsKey,'ledger',item.id],queryFn:()=>ops.ledger(item.id)}),projects=useProjectOptions();
 return <Drawer title={item.name} size="large" open onClose={close}>
 <Flex vertical gap={12}><Flex wrap align="center" gap={8}><Typography.Text code copyable>{item.code}</Typography.Text><BadgeState value={item.kind}/><Tag color={expired(item)?'red':item.quantity<=item.low_threshold?'gold':'green'}>{expired(item)?'已过期':item.quantity<=item.low_threshold?'低库存':'库存可用'}</Tag></Flex>
 <Typography.Title level={2} style={{margin:0}}>{item.quantity} <Typography.Text type="secondary">{item.unit}</Typography.Text></Typography.Title>
 <SmallNote>批次 {item.batch||'未登记'} · 有效期 {item.expires_on||'未登记'} · {item.location||'未登记存放位置'}</SmallNote>
 <Flex gap={8} wrap>
 {!expired(item)&&<Button type="primary" onClick={()=>setForm({title:'耗材领用申请',fields:[{key:'quantity',label:'领用数量 · '+item.unit,mode:'number',min:0.000001,required:true},{key:'reason',label:'领用用途',mode:'long',required:true},{key:'research_project_id',label:'关联课题（可选）',mode:'select',options:projects}],submit:v=>ops.supply({...v,item_id:item.id})})}>申请领用</Button>}
 {writable&&<><Button onClick={()=>setForm({title:'出入库流水',description:'通过签名流水改变数量，不直接覆盖库存。有效期过后的批次不得发放。',fields:[{key:'kind',label:'操作类型',mode:'select',required:true,options:options(['in','out','loss','adjust'])},{key:'delta',label:'数量变化（调整可填负数） · '+item.unit,mode:'number',required:true},{key:'reason',label:'变更原因',mode:'long',required:true}],initial:{kind:'in'},submit:v=>ops.transaction(item.id,v)})}>登记出入库</Button><Button onClick={()=>setForm({title:'修改物资信息',description:'原批次和已有流水的单位不得覆盖；不同批次请另建物品。',fields:fields.filter(f=>!['code','kind','unit'].includes(f.key)),initial:{name:item.name,batch:item.batch||'',expires_on:item.expires_on||'',location:item.location,low_threshold:item.low_threshold,notes:item.notes},submit:v=>ops.stock(v,item.id)})}>修改信息</Button></>}
 </Flex>
 {expired(item)&&<Alert showIcon type="warning" title="该批次已过有效期" description="不能发放或申请领用。管理员可以登记退回、损耗或处理记录。"/>}
 <Card size="small" title="出入库流水"><Load loading={q.isLoading} error={q.error} retry={()=>void q.refetch()}>{q.data?.items.length?q.data.items.map(t=><Flex key={t.id} wrap justify="space-between" align="center" gap={6} style={{borderBottom:'1px solid var(--ant-color-border-secondary,#e5e7eb)',padding:'9px 0'}}><div style={{overflowWrap:'anywhere',minWidth:0}}><BadgeState value={t.kind}/><Typography.Text strong>{t.delta>0?'+':''}{t.delta} {item.unit}</Typography.Text><div><SmallNote>{t.reason}</SmallNote></div></div><SmallNote>{t.operator} · <Time value={t.created_at}/></SmallNote></Flex>):<Empty description="暂无出入库流水"/>}</Load></Card>
 </Flex></Drawer>;
}
function Supplies({setForm}:{setForm:(f:Dialog)=>void}){
 const q=useQuery({queryKey:[...opsKey,'supplies'],queryFn:ops.supplies});const refresh=useOpsRefresh(),{message,modal}=App.useApp(),{me}=useAuth();
 const decide=useMutation({mutationFn:({id,state}:{id:string;state:string})=>ops.supplyState(id,state,''),onSuccess:()=>{refresh();message.success('已审批')},onError:e=>message.error(errText(e))});
 return <Load loading={q.isLoading} error={q.error} retry={()=>void q.refetch()}><Flex vertical gap={10}>
 <SmallNote>{q.data?.canApprove?'批准与扣减库存同一事务，不能重复审批。':'仅显示本人领用申请。'}</SmallNote>
 {(q.data?.items||[]).length?q.data!.items.map(s=><Card key={s.id} size="small"><Flex vertical gap={7}><Flex wrap align="center" justify="space-between"><Typography.Text strong>{s.item_name||'物品已不可用'} · {s.quantity} {s.unit}</Typography.Text><BadgeState value={s.status}/></Flex><SmallNote>申请人：<Person id={s.owner}/> · 当前库存 {s.stock??'—'}</SmallNote><Typography.Text style={{overflowWrap:'anywhere'}}>{s.reason}</Typography.Text>{s.feedback&&<SmallNote>{s.feedback}</SmallNote>}{q.data?.canApprove&&s.status==='pending'&&me?.id!==s.owner&&<Flex gap={8}><Button type="primary" size="small" onClick={()=>modal.confirm({title:'批准并记入出库流水？',content:`扣减 ${s.quantity} ${s.unit}；库存不足时拒绝。`,onOk:()=>decide.mutateAsync({id:s.id,state:'approved'})})}>批准领用</Button><Button size="small" onClick={()=>setForm({title:'拒绝领用',fields:[{key:'feedback',label:'审批意见',mode:'long',required:true}],submit:v=>ops.supplyState(s.id,'rejected',String(v.feedback))})}>退回</Button></Flex>}</Flex></Card>):<Empty description="暂无申领记录"/>}
 </Flex></Load>;
}
export default function Inventory(){
 const [params,setParams]=useSearchParams();const view=params.get('view')==='supplies'?'supplies':'stock';const setView=(v:string)=>setParams({tab:'inventory',...(v==='supplies'?{view:v}:{})});
 const [filter,setFilter]=useState('all'),[keyword,setKeyword]=useState(''),[selected,setSelected]=useState(''),[dialog,setDialog]=useState<Dialog|null>(null);
 const term=useDebounced(keyword,250),manage=useManager(),{me}=useAuth();
 const query=useQuery({queryKey:[...opsKey,'stocks',term],queryFn:()=>ops.stocks(term),enabled:view==='stock'});
 const rows=query.data?.items||[],items=rows.filter(s=>filter==='all'||(filter==='low'&&s.quantity<=s.low_threshold)||(filter==='expired'&&expired(s))),item=rows.find(r=>r.id===selected);
 return <Flex vertical gap={12}>
 <Flex justify="space-between" gap={8} wrap align="center"><Segmented value={view} onChange={v=>setView(String(v))} options={[{value:'stock',label:'正式物资'},{value:'supplies',label:'领用审批'}]}/>{manage&&view==='stock'&&<Button type="primary" onClick={()=>setDialog({title:'新增库存批次',description:'同一物品的不同批次分别记录，数量从实际首笔入库生成。',fields:[...fields,{key:'quantity',label:'初始入库数量',mode:'number',min:0}],initial:{kind:'consumable',quantity:0,low_threshold:0,unit:'份'},submit:v=>ops.stock(v)})}>登记物资</Button>}</Flex>
 {view==='stock'?<>
 <Flex wrap gap={8}><Input.Search aria-label="检索物资" value={keyword} allowClear placeholder="名称、编号、位置" onChange={e=>setKeyword(e.target.value)} style={{flex:'1 1 220px',minWidth:180}}/><Segmented value={filter} onChange={v=>setFilter(String(v))} options={[{value:'all',label:'全部'},{value:'low',label:'低库存'},{value:'expired',label:'已过期'}]}/></Flex>
 <Load loading={query.isFetching} error={query.error} retry={()=>void query.refetch()}>
 {rows.length>=500&&<Alert type="info" title="当前返回最多 500 条；请搜索具体物资。"/>}
 {items.length?items.map(s=><Card key={s.id} size="small"><Flex wrap align="center" justify="space-between" gap={10}><div style={{flex:'1 1 180px',minWidth:0}}><Typography.Text strong style={{overflowWrap:'anywhere'}}>{s.name}</Typography.Text><div><SmallNote>{s.code} · 批次 {s.batch||'—'}</SmallNote></div><SmallNote>{s.location||'未登记位置'} · 有效期 {s.expires_on||'未登记'}</SmallNote></div><Flex gap={8} align="center" wrap><Typography.Text strong type={expired(s)?'danger':undefined}>{s.quantity} {s.unit}</Typography.Text>{expired(s)?<Tag color="red">过期</Tag>:s.quantity<=s.low_threshold?<Tag color="orange">低库存</Tag>:null}<Button onClick={()=>setSelected(s.id)}>物资详情</Button></Flex></Flex></Card>):<Empty description="没有符合条件的物资"/>}
 </Load></>:<Supplies setForm={setDialog}/>}
 {item&&<StockDetail item={item} writable={manage||item.owner===me?.id} close={()=>setSelected('')} setForm={setDialog}/>}
 {dialog&&<OpsForm dialog={dialog} close={()=>setDialog(null)}/>}
 </Flex>
}
