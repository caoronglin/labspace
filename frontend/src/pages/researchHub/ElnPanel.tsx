import {useState} from 'react';
import {Alert,App,Button,Card,Descriptions,Drawer,Empty,Flex,Form,Input,Select,Tag,Typography} from 'antd';
import {useMutation,useQuery} from '@tanstack/react-query';
import dayjs from 'dayjs';
import {errText} from '../../utils/err';
import {hub,type Catalog,type Eln,type Project} from './api';
import {History,Load,Person,StateTag,canEdit,canReview,queryBase,stateLabel,useRefreshHub} from './common';
import {useDebounced} from '../../hooks/useDebounced';

const general=[{key:'purpose',label:'研究目的'},{key:'materials',label:'关联材料与数据'},{key:'steps',label:'操作记录'},{key:'results',label:'结果（含失败与异常）'},{key:'conclusion',label:'结论与下一步'}];
function elnFields(entry?:Eln){const fields=new Map((entry?.research_template_snapshot?.fields||general).map(f=>[f.key,f.label]));Object.keys(entry?.content||{}).forEach(k=>{if(!fields.has(k))fields.set(k,k)});return [...fields].map(([key,label])=>({key,label}));}
type ElnForm={title:string;entry_date:string;content:Record<string,string>;tags:string[]};

function Editor({project,entry,close,done}:{project:Project;entry?:Eln;close:()=>void;done:(id:string)=>void}){
 const [form]=Form.useForm<ElnForm>();const {message}=App.useApp();const refresh=useRefreshHub();
 const save=useMutation({mutationFn:(v:ElnForm)=>{
   const body={...v,content:Object.fromEntries(Object.entries(v.content||{}).filter(([,val])=>typeof val==='string')),tags:v.tags||[]};
   return entry?hub.editEln(project.id,entry.id,{...body,revision:entry.research_revision}):hub.createEln(project.id,body);
 },onSuccess:e=>{refresh();message.success('已保存记录');done(e.id)},onError:e=>message.error(errText(e))});
 return <Drawer title={entry?'修订实验记录':'新建实验记录'} open size="large" onClose={close} extra={<Button type="primary" loading={save.isPending} onClick={()=>form.submit()}>保存草稿</Button>}>
  {save.error&&<Alert type="error" title="未保存" description={errText(save.error)} style={{marginBottom:12}}/>}
  <Form form={form} layout="vertical" onFinish={v=>save.mutate(v)} initialValues={entry?{title:entry.title,entry_date:entry.entry_date,content:Object.fromEntries(Object.entries(entry.content).map(([k,v])=>[k,typeof v==='string'?v:JSON.stringify(v)])),tags:entry.tags}:{entry_date:dayjs().format('YYYY-MM-DD'),content:{},tags:[]}}>
   <Form.Item name="title" label="记录名称" rules={[{required:true,whitespace:true,max:160}]}><Input maxLength={160}/></Form.Item>
   <Form.Item name="entry_date" label="实验记录日期" rules={[{required:true}]}><Input type="date"/></Form.Item>
   {elnFields(entry).map(f=><Form.Item key={f.key} name={['content',f.key]} label={f.label}><Input.TextArea maxLength={16000} rows={4}/></Form.Item>)}
   <Form.Item name="tags" label="标签"><Select mode="tags" tokenSeparators={[',','，']} options={[]} maxCount={12}/></Form.Item>
  </Form>
 </Drawer>
}
function RecordDetail({project,catalog,entry,close,openObject}:{project:Project;catalog:Catalog;entry:Eln;close:()=>void;openObject:(id:string)=>void}){
 const [edit,setEdit]=useState(false),[history,setHistory]=useState(false),[state,setState]=useState(''),[note,setNote]=useState(''),[attach,setAttach]=useState(false),[target,setTarget]=useState(''),[q,setQ]=useState('');
 const {message}=App.useApp(),refresh=useRefreshHub(),term=useDebounced(q,250);
 const options=useQuery({queryKey:[...queryBase,project.id,'elnLinks',term],queryFn:()=>hub.objects(project.id,'',term,0,100),enabled:attach});
 const change=useMutation({mutationFn:(job:()=>Promise<unknown>)=>job(),onSuccess:()=>{refresh();setState('');setNote('');setTarget('');message.success('已保存更新')},onError:e=>message.error(errText(e))});
 const writable=canEdit(project.role,project.status)&&entry.status==='draft';
 const states=(catalog.eln_transitions[entry.status]||[]).filter(()=>entry.status==='submitted'?canReview(project.role):canEdit(project.role,project.status));
 return <>
 <Drawer title={'实验记录 · '+entry.title} size="large" open onClose={close} extra={writable?<Button type="primary" onClick={()=>setEdit(true)}>修订记录</Button>:null}>
  <Flex vertical gap={14}>
   <Flex wrap align="center" gap={8}><StateTag catalog={catalog} state={entry.status}/><Tag>v{entry.research_revision}</Tag><span>{entry.entry_date}</span><span>记录者：<Person id={entry.owner}/></span></Flex>
   <Descriptions column={1} bordered size="small" items={elnFields(entry).map(f=>({key:f.key,label:f.label,children:<Typography.Paragraph style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere',margin:0}}>{typeof entry.content?.[f.key]==='string'?entry.content[f.key]||'—':JSON.stringify(entry.content?.[f.key])||'—'}</Typography.Paragraph>}))}/>
   {entry.research_reviewed_by&&<Alert type="success" title={<>该版本由 <Person id={entry.research_reviewed_by}/> 审阅</>}/>}
   {states.length>0&&<Card size="small" title="提交与审阅">
    <Flex vertical gap={8}><Select placeholder="选择下一状态" value={state||undefined} onChange={setState} options={states.map(s=>({value:s,label:stateLabel(catalog,s)}))}/><Input.TextArea rows={3} value={note} onChange={e=>setNote(e.target.value)} maxLength={1200} placeholder="审阅/修改意见"/><Button type="primary" disabled={!state} loading={change.isPending} onClick={()=>change.mutate(()=>hub.elnState(project.id,entry.id,{revision:entry.research_revision,state,note}))}>确认状态</Button><Typography.Text type="secondary">审阅者不能是记录者或提交者；所有版本保留，不以新数据覆写历史。</Typography.Text></Flex>
   </Card>}
   <Card size="small" title="关联样本、数据与研究对象" extra={writable?<Button size="small" onClick={()=>setAttach(v=>!v)}>选择对象</Button>:null}>
    <Flex vertical gap={8}>
    {attach&&<Flex gap={8} wrap><Select showSearch={{filterOption:false,onSearch:setQ}} value={target||undefined} onChange={setTarget} loading={options.isFetching} options={(options.data?.items||[]).map(i=>({value:i.id,label:i.title+' · '+i.code}))} placeholder="搜索课题对象" style={{flex:1,minWidth:150}}/><Button type="primary" disabled={!target} onClick={()=>change.mutate(()=>hub.elnLink(project.id,entry.id,{object_id:target,revision:entry.research_revision}))}>关联</Button></Flex>}
    {(entry.objects||[]).map(o=><Flex wrap align="center" gap={6} key={o.id}><Button type="link" onClick={()=>openObject(o.id)} style={{padding:0,whiteSpace:'normal',height:'auto'}}>{o.title}</Button><Typography.Text code>{o.code}</Typography.Text><Tag>v{o.object_revision}{o.current_revision!==o.object_revision?' · 已有新版':''}</Tag>{writable&&<Button size="small" onClick={()=>change.mutate(()=>hub.elnLink(project.id,entry.id,{object_id:o.id,revision:entry.research_revision},true))}>解除</Button>}</Flex>)}
    {!entry.objects?.length&&<Typography.Text type="secondary">暂无关联</Typography.Text>}</Flex>
   </Card>
   {change.error&&<Alert type="error" title="未保存" description={errText(change.error)}/>}
   <Card size="small" title="ELN 历史" extra={<Button size="small" onClick={()=>setHistory(v=>!v)}>{history?'收起':'展开'}</Button>}>{history&&<History cache={[project.id,entry.id,'eln']} fetch={before=>hub.elnHistory(project.id,entry.id,before)}/>}</Card>
  </Flex>
 </Drawer>
 {edit&&<Editor project={project} entry={entry} close={()=>setEdit(false)} done={()=>setEdit(false)}/>}
 </>
}
export default function ElnPanel({project,catalog,id,open,close,openObject}:{project:Project;catalog:Catalog;id?:string;open:(id:string)=>void;close:()=>void;openObject:(id:string)=>void}){
 const [create,setCreate]=useState(false),[adopt,setAdopt]=useState(false),[picked,setPicked]=useState('');
 const list=useQuery({queryKey:[...queryBase,project.id,'elns'],queryFn:()=>hub.elns(project.id)});
 const privateRecords=useQuery({queryKey:[...queryBase,'privateEln'],queryFn:hub.privateEln,enabled:adopt});
 const detail=useQuery({queryKey:[...queryBase,project.id,'eln',id],queryFn:()=>hub.eln(project.id,id!),enabled:!!id});
 const {message,modal}=App.useApp(),refresh=useRefreshHub();
 const attach=useMutation({mutationFn:()=>hub.adoptEln(project.id,picked),onSuccess:data=>{refresh();setAdopt(false);setPicked('');message.success('原记录已关联，无副本');open(data.id)},onError:e=>message.error(errText(e))});
 return <Flex vertical gap={12}>
 <Flex justify="space-between" align="center" wrap gap={8}><Typography.Text type="secondary">共享记录与个人工作台使用同一份 ELN；提交后按版本审阅。</Typography.Text>{canEdit(project.role,project.status)&&<Flex wrap gap={8}><Button onClick={()=>setAdopt(v=>!v)}>关联已有记录</Button><Button type="primary" onClick={()=>setCreate(true)}>新建实验记录</Button></Flex>}</Flex>
 {adopt&&<Card size="small" title="关联我的个人 ELN"><Alert type="info" showIcon title="该动作将原记录共享给本课题成员" description="保留个人原记录 ID、原版本和来源，不产生第二份内容。此前的已完成记录需重新审阅。" style={{marginBottom:10}}/><Flex gap={8} wrap><Select value={picked||undefined} onChange={setPicked} showSearch={{optionFilterProp:"label"}} loading={privateRecords.isFetching} options={(privateRecords.data?.items||[]).map(v=>({value:v.id,label:v.title+' · '+v.entry_date}))} style={{flex:1,minWidth:180}} placeholder="选择尚未关联课题的个人记录"/><Button type="primary" disabled={!picked} loading={attach.isPending} onClick={()=>modal.confirm({title:'将此记录共享到课题？',content:'课题成员可读记录及其版本历史。共享后请在课题内编辑。',onOk:()=>attach.mutateAsync()})}>关联并共享</Button></Flex>{privateRecords.error&&<Alert type="warning" title={errText(privateRecords.error)} action={<Button onClick={()=>void privateRecords.refetch()}>重试</Button>}/>}</Card>}
 <Load loading={list.isLoading} error={list.error} retry={()=>void list.refetch()}>
 {list.data?.items.length?<Card size="small" styles={{body:{padding:'4px 14px'}}}>{list.data.items.map(r=><Flex key={r.id} wrap justify="space-between" align="center" gap={8} style={{borderBottom:'1px solid var(--ant-color-border-secondary,#e5e7eb)',padding:'10px 0'}}><Button type="link" style={{padding:0,height:'auto',whiteSpace:'normal',textAlign:'left'}} onClick={()=>open(r.id)}>{r.title}</Button><Flex align="center" wrap gap={8}><StateTag catalog={catalog} state={r.status}/><Tag>v{r.research_revision}</Tag><span>{r.entry_date}</span><Person id={r.owner}/></Flex></Flex>)}</Card>:<Empty description="尚无共享实验记录"/>}
 </Load>
 {create&&<Editor project={project} close={()=>setCreate(false)} done={eid=>{setCreate(false);open(eid)}}/>}
 {id&&(detail.data?<RecordDetail key={id} project={project} catalog={catalog} entry={detail.data} close={close} openObject={oid=>{close();openObject(oid)}}/>:<Drawer title="实验记录" size="large" open onClose={close}><Load loading={detail.isLoading} error={detail.error} retry={()=>void detail.refetch()}>{null}</Load></Drawer>)}
 </Flex>
}
