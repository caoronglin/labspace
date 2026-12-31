import {useMemo,useState} from 'react';
import {Alert,App,Button,Card,Descriptions,Drawer,Empty,Flex,Form,Input,InputNumber,Modal,Pagination,QRCode,Segmented,Select,Space,Tag,Typography} from 'antd';
import {useQuery,useMutation} from '@tanstack/react-query';
import {Link} from 'react-router-dom';
import {datatableApi} from "../../services/api-datatable";
import WorkflowPanel,{WorkflowFields,StepsView} from "./WorkflowPanel";
import {LinkOutlined,PlusOutlined} from '@ant-design/icons';
import {errText} from '../../utils/err';
import {useAuth} from '../../app/AuthContext';
import FileStoragePickerModal from '../../components/FileStoragePickerModal';
import {useDebounced} from '../../hooks/useDebounced';
import {hub,type Catalog,type Item,type Member,type Payload,type Project,type WorkflowStep} from './api';
import {Failure,History,Load,Person,StateTag,Time,canEdit,canReview,queryBase,relationLabel,stateLabel,useRefreshHub} from './common';

type Props={project:Project;catalog:Catalog;members:Member[];kind:string;openObject:(id:string)=>void;id?:string;closeObject:()=>void;meetingWeek?:string;dismissPrefill?:()=>void};
type FormValues={title:string;payload:Payload;assigned_to?:string|null;due_date?:string|null};
const text={maxWidth:'100%',overflowWrap:'anywhere' as const};
function ObjectEditor({pid,kind,catalog,members,entry,prefill,close,saved}:{pid:string;kind:string;catalog:Catalog;members:Member[];entry?:Item;prefill?:Payload;close:()=>void;saved:(id:string)=>void}){
 const [form]=Form.useForm<FormValues>();const {message}=App.useApp();const refresh=useRefreshHub();
 const cfg=catalog.kinds[kind];
 const mutation=useMutation({mutationFn:(v:FormValues)=>{
  const payload=Object.fromEntries(Object.entries(v.payload||{}).filter(([,value])=>value!==undefined&&value!==null&&value!==''));
  const body={title:v.title,payload,assigned_to:v.assigned_to||null,due_date:v.due_date||null};
  return entry?hub.editObject(pid,entry.id,{...body,revision:entry.revision}):hub.createObject(pid,{...body,kind});
 },onSuccess:e=>{refresh();message.success('已保存版本 v'+e.revision);saved(e.id)},onError:e=>message.error(errText(e))});
 return <Drawer title={(entry?'编辑':'登记')+cfg.label} open size="large" onClose={close} destroyOnHidden extra={<Button type="primary" loading={mutation.isPending} onClick={()=>form.submit()}>保存{entry?'新版本':''}</Button>}>
  {mutation.error&&<Alert type="error" title="未保存" description={errText(mutation.error)} style={{marginBottom:12}}/>}
  <Form form={form} layout="vertical" initialValues={entry?{title:entry.title,payload:entry.payload,assigned_to:entry.assigned_to,due_date:entry.due_date}:{payload:prefill||(kind==='workflow'?{steps:[{title:'',criterion:'',depends_on:[]}]}:{})}} onFinish={v=>mutation.mutate(v)}>
   <Form.Item name="title" label="名称" rules={[{required:true,whitespace:true,max:160}]}><Input maxLength={160}/></Form.Item>
   {cfg.fields.map(f=>f.mode==='steps'?<WorkflowFields key={f.key} form={form}/>:<Form.Item key={f.key} name={['payload',f.key]} label={f.label+(f.unit?' · '+f.unit:'')} rules={f.required?[{required:true,message:'请填写'+f.label}]:[]}>
     {f.mode==='select'?<Select options={f.choices.map(v=>({label:v,value:v}))} allowClear/>:f.mode==='long'?<Input.TextArea rows={4} maxLength={6000}/>:f.mode==='number'||f.mode==='decimal'?<InputNumber style={{width:'100%'}} min={f.mode==='number'?0:undefined}/>:<Input type={f.mode==='date'?'date':'text'} maxLength={f.mode==='sha256'?64:300}/>}
   </Form.Item>)}
   <Form.Item name="assigned_to" label="关联负责人 / 接收人"><Select allowClear placeholder="可选课题成员" options={members.map(m=>({value:m.member_id,label:<Person id={m.member_id}/>}))}/></Form.Item>
   {['milestone','action','handover','training','sequencing'].includes(kind)&&<Form.Item name="due_date" label="计划日期 / 截止日期"><Input type="date"/></Form.Item>}
  </Form>
 </Drawer>;
}

function RelationEditor({catalog,project,entry,done}:{catalog:Catalog;project:Project;entry:Item;done:()=>void}){
 const relations=catalog.relations[entry.kind]||{};const [relation,setRelation]=useState('');const [keyword,setKeyword]=useState('');const [target,setTarget]=useState('');const term=useDebounced(keyword,250);
 const candidates=useQuery({queryKey:[...queryBase,project.id,'linkCandidates',term],queryFn:()=>hub.objects(project.id,'',term,0,100),enabled:!!relation});
 const allowed=relations[relation]||[];
 const mutation=useMutation({mutationFn:()=>hub.link(project.id,entry.id,{target_id:target,relation,revision:entry.revision}),onSuccess:done});
 return <Flex vertical gap={8}>
  {mutation.error&&<Alert type="error" title="关联未保存" description={errText(mutation.error)}/>}
  <Select placeholder="关联方式" value={relation||undefined} onChange={v=>{setRelation(v);setTarget('')}} options={Object.keys(relations).map(v=>({value:v,label:relationLabel[v]||v}))}/>
  <Select showSearch={{filterOption:false,onSearch:setKeyword}} loading={candidates.isFetching} disabled={!relation} placeholder="搜索本课题对象" value={target||undefined} onChange={setTarget}
   options={(candidates.data?.items||[]).filter(o=>o.id!==entry.id&&allowed.includes(o.kind)).map(o=>({value:o.id,label:o.title+' · '+o.code}))}/>
  <Button type="primary" disabled={!target||!relation} loading={mutation.isPending} onClick={()=>mutation.mutate()}>建立版本关联</Button>
 </Flex>;
}

function SeedReferences({entry,project,writable,update}:{entry:Item;project:Project;writable:boolean;update:(job:()=>Promise<unknown>)=>void}){
 const [show,setShow]=useState(false),[q,setQ]=useState(''),[selected,setSelected]=useState<number|undefined>(undefined),term=useDebounced(q,250);
 const seeds=useQuery({queryKey:['seed','research-link',term],queryFn:()=>datatableApi.seedRows({page:1,size:50,search:term}),enabled:show});
 return <Card size="small" title="种质来源 · 原种子台账" extra={writable?<Button size="small" onClick={()=>setShow(v=>!v)}>关联种子来源</Button>:null}>
  <Flex vertical gap={8}><Typography.Text type="secondary">引用现有种质材料编号与附加时的品系、批次，不复制种子库存。详细信息和出入库仍在原种子工作台。</Typography.Text>
  {show&&<><Select value={selected} placeholder="搜索种子名称或品系" showSearch={{filterOption:false,onSearch:setQ}} onChange={setSelected} loading={seeds.isFetching} options={(seeds.data?.results||[]).map(r=>({value:r.id,label:String(r['名称']||'材料')+' · '+String(r['品种/材料']||'')+' · '+String(r['批次']||'')}))}/>{seeds.error&&<Alert type="warning" title="种子台账暂不可用" description={errText(seeds.error)}/>}<Button disabled={!selected} onClick={()=>{if(selected)update(()=>hub.seed(project.id,entry.id,{row_id:selected,revision:entry.revision}));setShow(false)}}>保存种子引用</Button></>}
  {(entry.seeds||[]).map(s=><Flex key={s.seed_row_id} align="center" wrap gap={6}><Link to={'/seeds?row='+s.seed_row_id}>{s.label}</Link><Tag>{s.material||'无品系标识'}</Tag><Typography.Text type="secondary">{s.batch||'未登记批次'}</Typography.Text>{writable&&<Button danger size="small" onClick={()=>update(()=>hub.seed(project.id,entry.id,{row_id:s.seed_row_id,revision:entry.revision},true))}>解除引用</Button>}</Flex>)}
  {!entry.seeds?.length&&!show&&<Typography.Text type="secondary">暂无种质引用</Typography.Text>}</Flex></Card>
}
function ObjectDetail({project,catalog,members,entry,close,follow}:{project:Project;catalog:Catalog;members:Member[];entry:Item;close:()=>void;follow:(id:string)=>void}){
 const {message,modal}=App.useApp();const refresh=useRefreshHub();const {me}=useAuth();
 const [edit,setEdit]=useState(false),[linkOpen,setLinkOpen]=useState(false),[history,setHistory]=useState(false),[files,setFiles]=useState(false),[qr,setQr]=useState(false);
 const [state,setState]=useState(''),[note,setNote]=useState('');
 const writable=canEdit(project.role,project.status);
 const recordEditable=writable&&!['archived','approved','accepted','ready','submitted','published','consumed'].includes(entry.state)&&!(entry.kind==='sample'&&entry.state==='stored');
 const allowed=(catalog.transitions[entry.kind]?.[entry.state]||[]).filter(target=>entry.state==='submitted'?(canReview(project.role)||(entry.kind==='handover'&&target==='accepted')):writable);
 const cfg=catalog.kinds[entry.kind];
 const update=useMutation({mutationFn:(job:()=>Promise<unknown>)=>job(),onSuccess:()=>{refresh();setState('');setNote('');message.success('已更新课题记录')},onError:e=>message.error(errText(e))});
 function saveState(){update.mutate(()=>hub.state(project.id,entry.id,{revision:entry.revision,state,note}));}
 const fileHref=(f:{source:string;path:string})=>'/files?'+new URLSearchParams({source:f.source,dir:f.path.split('/').slice(0,-1).join('/'),focus:f.path,...(f.source==='users'&&f.path.split('/')[0]!==me?.email?.split('@')[0]?{scope:'shared'}:{})});
 return <>
 <Drawer title={cfg.label+' · '+entry.title} open onClose={close} size="large" extra={<Space wrap>{entry.kind==='sample'&&<Button onClick={()=>setQr(true)}>样本标签</Button>}{recordEditable&&<Button type="primary" onClick={()=>setEdit(true)}>编辑</Button>}</Space>}>
 <Flex vertical gap={16}>
  <Flex align="center" wrap gap={8}><Typography.Text code copyable>{entry.code}</Typography.Text><StateTag catalog={catalog} state={entry.state}/><Tag>v{entry.revision}</Tag><Typography.Text type="secondary">记录者：<Person id={entry.owner}/></Typography.Text></Flex>
  <Descriptions size="small" column={1} bordered items={[...cfg.fields.filter(f=>entry.payload[f.key]!==undefined).map(f=>({key:f.key,label:f.label,children:f.mode==='steps'&&Array.isArray(entry.payload[f.key])?<StepsView steps={entry.payload[f.key] as WorkflowStep[]}/>:<Typography.Text style={text}>{String(entry.payload[f.key])}{f.unit?' '+f.unit:''}</Typography.Text>})),{key:'assigned',label:'负责人',children:<Person id={entry.assigned_to}/>},{key:'due',label:'计划日期',children:entry.due_date||'—'}]}/>
  {entry.kind==='action'&&typeof entry.payload.source==='string'&&/^组会 \d{4}-W\d{2}$/.test(entry.payload.source)&&<Link to={'/meetings?week='+encodeURIComponent(entry.payload.source.slice(3))}>返回原组会周</Link>}
  {allowed.length>0&&<Card size="small" title="状态与审阅"><Flex vertical gap={8}>
   <Select value={state||undefined} placeholder="选择下一状态" options={allowed.map(v=>({value:v,label:stateLabel(catalog,v)}))} onChange={setState}/>
   <Input.TextArea aria-label="流转说明" placeholder="流转/退回说明" value={note} onChange={e=>setNote(e.target.value)} maxLength={1200} rows={2}/>
   <Button type="primary" disabled={!state} loading={update.isPending} onClick={saveState}>确认流转</Button>
   {entry.state==='submitted'&&<Typography.Text type="secondary">提交者不能审阅自己的版本，退回需要原因。</Typography.Text>}
  </Flex></Card>}
  <Card size="small" title="研究对象关联" extra={recordEditable&&Object.keys(catalog.relations[entry.kind]||{}).length>0?<Button size="small" icon={<LinkOutlined/>} onClick={()=>setLinkOpen(v=>!v)}>关联对象</Button>:null}>
   <Flex vertical gap={8}>{linkOpen&&<RelationEditor catalog={catalog} project={project} entry={entry} done={()=>{refresh();setLinkOpen(false)}}/>}
   {(entry.links||[]).map(l=><Flex key={l.relation+l.target_id} align="center" justify="space-between" wrap gap={8}><div style={text}><Tag>{relationLabel[l.relation]}</Tag><Button type="link" style={{padding:0,height:'auto',whiteSpace:'normal',textAlign:'left'}} onClick={()=>follow(l.target_id)}>{l.title}</Button> <Tag>v{l.target_revision}{l.target_revision!==l.current_revision?' · 已有新版':''}</Tag></div>{recordEditable&&<Button size="small" danger onClick={()=>modal.confirm({title:'移除关联？',content:'保留原版本历史，仅移除当前版本引用。',onOk:()=>update.mutateAsync(()=>hub.link(project.id,entry.id,{target_id:l.target_id,relation:l.relation,revision:entry.revision},true))})}>解除</Button>}</Flex>)}
   {!entry.links?.length&&!linkOpen&&<Typography.Text type="secondary">暂无对象关联。可将样本、数据集、参考版本等连成可追溯链。</Typography.Text>}
   </Flex>
  </Card>
  {['sample','dataset','reference','sop','observation','sequencing','result','action','handover'].includes(entry.kind)&&<Card size="small" title="文件引用" extra={recordEditable?<Button size="small" onClick={()=>setFiles(true)}>关联现有文件</Button>:null}>
   <Typography.Paragraph type="secondary">仅保存引用与附加时的元数据，不复制、自动授权或自动校验原文件；原权限由文件空间判断。</Typography.Paragraph>
   {(entry.files||[]).map(f=><Flex key={f.file_id} gap={8} wrap align="center"><Link to={fileHref(f)} style={text}>{f.path}</Link><Typography.Text type="secondary"><Time value={f.modified}/></Typography.Text>{recordEditable&&<Button danger size="small" onClick={()=>update.mutate(()=>hub.file(project.id,entry.id,{file_id:f.file_id,revision:entry.revision},true))}>移除引用</Button>}</Flex>)}
   {!entry.files?.length&&<Typography.Text type="secondary">尚无文件引用</Typography.Text>}
  </Card>}
  {["sample","breeding"].includes(entry.kind)&&<SeedReferences entry={entry} project={project} writable={recordEditable} update={job=>update.mutate(job)}/>}
  {entry.kind==="workflow"&&<WorkflowPanel project={project} entry={entry} catalog={catalog} follow={follow}/>}
  {update.error&&<Alert type="error" title="操作未完成" description={errText(update.error)}/>}
  <Card size="small" title="历史版本" extra={<Button size="small" aria-label="查看对象历史" onClick={()=>setHistory(v=>!v)}>{history?'收起':'展开'}</Button>}>{history&&<History cache={[project.id,entry.id]} fetch={before=>hub.history(project.id,entry.id,before)}/>}</Card>
 </Flex>
 </Drawer>
 {edit&&<ObjectEditor pid={project.id} kind={entry.kind} catalog={catalog} members={members} entry={entry} close={()=>setEdit(false)} saved={()=>setEdit(false)}/>}
 <FileStoragePickerModal open={files} onClose={()=>setFiles(false)} title="选中需要引用的原始文件" onSelectEntry={f=>{setFiles(false);modal.confirm({title:'关联文件元数据？',content:'课题成员可看到此文件路径、附加时大小及日期；不会改变原文件权限。',onOk:()=>update.mutateAsync(()=>hub.file(project.id,entry.id,{file_id:f.id,revision:entry.revision}))})}}/>
 <Modal title="样本编号与二维码" open={qr} onCancel={()=>setQr(false)} footer={<Button onClick={()=>setQr(false)}>关闭</Button>}><Flex vertical align="center" gap={12}><QRCode value={entry.code} size={192}/><Typography.Text strong copyable>{entry.code}</Typography.Text><Typography.Text type="secondary">二维码只包含样本编号，不暴露位置和课题数据。可在课题搜索编号定位。</Typography.Text></Flex></Modal>
 </>
}

export default function ObjectPanel({project,catalog,members,kind,openObject,id,closeObject,meetingWeek,dismissPrefill}:Props){
 const [keyword,setKeyword]=useState(''),[page,setPage]=useState(1),[create,setCreate]=useState(false),[view,setView]=useState('list');
 const term=useDebounced(keyword,250);
 const list=useQuery({queryKey:[...queryBase,project.id,'objects',kind,term,page],queryFn:()=>hub.objects(project.id,kind,term,(page-1)*30,30),enabled:view!=='slots'});
 const storage=useQuery({queryKey:[...queryBase,project.id,'storage'],queryFn:()=>hub.storage(project.id),enabled:kind==='sample'&&view==='slots'});
 const detail=useQuery({queryKey:[...queryBase,project.id,'object',id],queryFn:()=>hub.object(project.id,id!),enabled:!!id});
 const slots=useMemo(()=>{
  const grouped=new Map<string,NonNullable<typeof storage.data>['items']>();
  const filter=keyword.trim().toLowerCase();
  for(const slot of storage.data?.items||[]){
   if(filter&&![slot.slot,slot.title,slot.code].some(v=>v.toLowerCase().includes(filter)))continue;
   const box=slot.slot.split('/').slice(0,2).join(' / '),existing=grouped.get(box);
   if(existing)existing.push(slot);else grouped.set(box,[slot]);
  }
  return [...grouped];
 },[storage.data,keyword]);
 return <Flex vertical gap={12}>
  <Flex gap={8} align="center" wrap><Input.Search aria-label="搜索课题对象" placeholder="名称、编号、字段" value={keyword} allowClear onChange={e=>{setKeyword(e.target.value);setPage(1)}} style={{flex:1,minWidth:180}}/>{canEdit(project.role,project.status)&&<Button type="primary" icon={<PlusOutlined/>} onClick={()=>setCreate(true)}>登记{catalog.kinds[kind].label}</Button>}</Flex>
  {kind==='sample'&&<Segmented value={view} onChange={v=>setView(String(v))} options={[{value:'list',label:'样本列表'},{value:'slots',label:'存放位置'}]}/>}
  {kind==='sample'&&view==='slots'?<Load loading={storage.isLoading} error={storage.error} retry={()=>void storage.refetch()}>
  <Typography.Text type="secondary">本课题已入库 {storage.data?.total||0} 份样本；其他课题的样本不在此展示。位置重复登记会被拒绝。</Typography.Text>
  {(storage.data?.total||0)>1000&&<Alert type="info" title="仅显示前 1000 个已入库位置；请从列表检索具体编号。"/>}
  {slots.length>0?slots.map(([box,items])=><Card key={box} size="small" title={box}><div style={{display:'grid',gridTemplateColumns:'repeat(auto-fill,minmax(95px,1fr))',gap:8}}>{items.map(x=><Button key={x.id} style={{height:'auto',whiteSpace:'normal',padding:7}} onClick={()=>openObject(x.id)}><Flex vertical gap={3}><strong>{x.slot.split('/').at(-1)}</strong><span style={{overflowWrap:'anywhere',fontSize:12}}>{x.title}</span></Flex></Button>)}</div></Card>):<Empty description={keyword?'没有匹配的存放位置':'尚无已入库样本'}/>}
  </Load>:<Load loading={list.isLoading} error={list.error} retry={()=>void list.refetch()}>
   {list.data?.items.length?<Card size="small" styles={{body:{padding:'4px 14px'}}}>{list.data.items.map(item=><Flex key={item.id} align="center" justify="space-between" wrap gap={8} style={{padding:'12px 0',borderBottom:'1px solid var(--ant-color-border-secondary,#e5e7eb)'}}>
    <div style={{flex:'1 1 180px',minWidth:0}}><Button type="link" style={{padding:0,height:'auto',lineHeight:1.5,whiteSpace:'normal',textAlign:'left'}} onClick={()=>openObject(item.id)}>{item.title}</Button><div><Typography.Text code style={text}>{item.code}</Typography.Text></div></div>
    <Flex align="center" gap={6} wrap><StateTag catalog={catalog} state={item.state}/><Tag>v{item.revision}</Tag>{item.due_date&&<Typography.Text type="secondary">{item.due_date}</Typography.Text>}{item.kind==='sample'&&item.state==='stored'&&<Typography.Text type="secondary">{String(item.payload.slot||'')}</Typography.Text>}</Flex>
   </Flex>)}</Card>:<Empty description={keyword?'没有匹配对象':'尚未登记'+catalog.kinds[kind].label}/>}
   {(list.data?.total||0)>30&&<Pagination size="small" pageSize={30} current={page} total={list.data?.total} onChange={setPage} showSizeChanger={false}/>}
  </Load> }
  {meetingWeek&&!canEdit(project.role,project.status)&&<Alert type="warning" title="当前课题无行动项编辑权，请选择可编辑课题"/>}
  {(create||meetingWeek)&&canEdit(project.role,project.status)&&<ObjectEditor pid={project.id} kind={kind} catalog={catalog} members={members} prefill={meetingWeek?{source:'组会 '+meetingWeek}:undefined} close={()=>{setCreate(false);if(meetingWeek)dismissPrefill?.()}} saved={oid=>{setCreate(false);openObject(oid)}}/>}
  {id&&(detail.data?<ObjectDetail key={id} project={project} catalog={catalog} members={members} entry={detail.data} close={closeObject} follow={openObject}/>:<Drawer title="课题对象" open size="large" onClose={closeObject}>{detail.error?<Failure error={detail.error} retry={()=>void detail.refetch()}/>:<Typography.Text>正在读取记录…</Typography.Text>}</Drawer>)}
 </Flex>;
}
