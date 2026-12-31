import {useState} from 'react';
import {Alert,App,Button,Card,Col,Drawer,Empty,Flex,Form,Input,Progress,Row,Segmented,Select,Statistic,Tag,Typography} from 'antd';
import {ArrowLeftOutlined,PlusOutlined,RightOutlined} from '@ant-design/icons';
import {useQuery,useMutation} from '@tanstack/react-query';
import {Link,useNavigate,useSearchParams} from 'react-router-dom';
import {handoffToAgent} from '../utils/agentHandoff';
import PageShell from '../components/PageShell';
import {api} from '../services/api';
import {errText} from '../utils/err';
import {hub,type Catalog,type Summary,type Role} from './researchHub/api';
import {Load,Person,StateTag,Time,queryBase,roleLabel,useRefreshHub} from './researchHub/common';
import ObjectPanel from './researchHub/ObjectPanel';
import ElnPanel from './researchHub/ElnPanel';

const groupTabs=['总览','计划与行动','实验与样本','数据与计算','文献与成果','教学与知识','成员与权限'];
const statusLabel:Record<string,string>={active:'进行中',paused:'暂停',done:'完成',archived:'归档'};
function ProjectCreate({close,done}:{close:()=>void;done:(id:string)=>void}){
 const [form]=Form.useForm<{name:string;description:string;due_date?:string}>(),refresh=useRefreshHub();
 const save=useMutation({mutationFn:(v:{name:string;description:string;due_date?:string})=>hub.createProject({...v,description:v.description||'',due_date:v.due_date||null}),onSuccess:p=>{refresh();done(p.id)}});
 return <Drawer title="建立科研课题" size="large" open onClose={close} extra={<Button type="primary" loading={save.isPending} onClick={()=>form.submit()}>创建课题</Button>}>
 <Flex vertical gap={14}><Alert showIcon type="info" title="创建后默认只有你能访问" description="课题同时出现在个人工作台，可随后邀请组员。共享权限不会自动开放个人文件。"/>
 {save.error&&<Alert type="error" title="创建失败" description={errText(save.error)}/>}
 <Form form={form} layout="vertical" onFinish={(v)=>save.mutate(v)}>
 <Form.Item label="课题名称" name="name" rules={[{required:true,whitespace:true,max:160}]}><Input maxLength={160}/></Form.Item>
 <Form.Item label="研究问题与目标" name="description"><Input.TextArea rows={5} maxLength={4000}/></Form.Item>
 <Form.Item label="预计截止日期" name="due_date"><Input type="date"/></Form.Item>
 </Form></Flex></Drawer>
}
function ProjectOverview({summary,catalog,showKind,showObject}:{summary:Summary;catalog:Catalog;showKind:(kind:string)=>void;showObject:(id:string)=>void}){
 const milestone=summary.counts.filter(c=>c.kind==='milestone'&&c.state!=='archived'),total=milestone.reduce((n,r)=>n+r.n,0),done=milestone.find(c=>c.state==='done')?.n||0;
 const sum=(kind:string)=>summary.counts.filter(c=>c.kind===kind&&c.state!=='archived').reduce((n,r)=>n+r.n,0);
 const pending=summary.counts.filter(c=>c.state==='submitted').reduce((n,c)=>n+c.n,0);
 return <Flex vertical gap={14}>
 <Row gutter={[12,12]}>
 <Col xs={12} md={6}><Card size="small"><Statistic title="样本" value={sum('sample')}/><Button type="link" size="small" style={{padding:0}} onClick={()=>showKind('sample')}>查看样本</Button></Card></Col>
 <Col xs={12} md={6}><Card size="small"><Statistic title="数据集" value={sum('dataset')}/><Button type="link" size="small" style={{padding:0}} onClick={()=>showKind('dataset')}>查看数据</Button></Card></Col>
 <Col xs={12} md={6}><Card size="small"><Statistic title="共享实验记录" value={sum('eln')}/><Button type="link" size="small" style={{padding:0}} onClick={()=>showKind('eln')}>查看记录</Button></Card></Col>
 <Col xs={12} md={6}><Card size="small"><Statistic title="待审阅条目" value={pending}/><Typography.Text type="secondary">含实验记录、SOP、成果</Typography.Text></Card></Col>
 </Row>
 <Card size="small" title="课题实际进展">
 <Flex vertical gap={8}><Typography.Text strong>已完成里程碑 {done} / {total}</Typography.Text><Progress percent={total?Math.round(done*100/total):0} showInfo={!!total}/>{!total&&<Typography.Text type="secondary">未设置里程碑，不推测科研完成度。</Typography.Text>}<Button block onClick={()=>showKind('milestone')}>里程碑与验收目标</Button></Flex>
 </Card>
 <Card size="small" title="接下来需要处理"><Flex vertical gap={8}>
 {summary.next_steps.length?summary.next_steps.map(s=><Flex key={s.id} justify="space-between" wrap gap={8} align="center"><Button type="link" style={{padding:0,whiteSpace:'normal',height:'auto'}} onClick={()=>showObject(s.id)}>{s.title}</Button><Flex gap={8} align="center" wrap><StateTag catalog={catalog} state={s.state}/><Typography.Text type="secondary">{s.due_date||'未定日期'}</Typography.Text><Person id={s.assigned_to}/></Flex></Flex>):<Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="没有未完成的共享行动项"/>}
 <Button onClick={()=>showKind('action')}>行动项</Button></Flex>
 </Card>
 <Card size="small" title="团队动态"><Flex vertical gap={10}>{summary.timeline.length?summary.timeline.map(e=><Flex key={e.id} justify="space-between" gap={8} wrap><div style={{minWidth:0,overflowWrap:'anywhere'}}><Typography.Text strong><Person id={e.actor}/></Typography.Text> · {e.message}</div><Typography.Text type="secondary"><Time value={e.created_at}/></Typography.Text></Flex>):<Typography.Text type="secondary">暂无动态</Typography.Text>}</Flex></Card>
 </Flex>
}
function Members({summary}:{summary:Summary}){
 const {project,members}=summary,refresh=useRefreshHub(),{message,modal}=App.useApp();
 const people=useQuery({queryKey:['people'],queryFn:api.people,staleTime:300000});
 const [uid,setUid]=useState(''),[role,setRole]=useState<Exclude<Role,'owner'>>('viewer');
 const save=useMutation({mutationFn:({id,role:next}:{id:string;role?:Exclude<Role,'owner'>})=>hub.member(project.id,id,next),onSuccess:()=>{refresh();setUid('');message.success('已保存课题成员权限')},onError:e=>message.error(errText(e))});
 return <Card size="small" title="课题成员与访问范围">
 <Flex vertical gap={14}><Alert type="info" showIcon title="共享范围仅限本课题" description="可编辑成员可建记录，审阅员独立审核，只读成员不能修改。撤回课题权不自动修改文件、模型或 SSH 权限。"/>
 {project.role==='owner'&&project.status!=='archived'&&<Flex wrap gap={8}><Select placeholder="选择实验室成员" style={{flex:1,minWidth:180}} showSearch={{optionFilterProp:"label"}} value={uid||undefined} onChange={setUid} loading={people.isFetching} options={(people.data?.people||[]).filter(p=>!members.some(m=>m.member_id===p.id)).map(p=>({value:p.id,label:p.displayName||p.name}))}/><Select value={role} onChange={setRole} options={['viewer','editor','reviewer'].map(r=>({value:r as Exclude<Role,'owner'>,label:roleLabel[r as Role]}))}/><Button type="primary" disabled={!uid} loading={save.isPending} onClick={()=>modal.confirm({title:'授予课题访问权限？',content:'成员可读取本课题的共享元数据和记录历史，不获得其他课题的权限。',onOk:()=>save.mutateAsync({id:uid,role})})}>添加成员</Button></Flex>}
 {people.error&&project.role==='owner'&&<Alert type="warning" title="人员目录暂不可用" description={errText(people.error)} action={<Button onClick={()=>void people.refetch()}>重试</Button>}/>}
 {members.map(m=><Flex key={m.member_id} justify="space-between" wrap gap={8} align="center"><Typography.Text strong><Person id={m.member_id}/></Typography.Text><Flex align="center" gap={8} wrap>{m.role!=='owner'&&project.role==='owner'&&project.status!=='archived'?<Select size="small" value={m.role} onChange={r=>save.mutate({id:m.member_id,role:r as Exclude<Role,'owner'>})} options={(['viewer','editor','reviewer'] as const).map(r=>({value:r,label:roleLabel[r]}))}/>:<Tag>{roleLabel[m.role]}</Tag>}{m.role!=='owner'&&project.role==='owner'&&<Button danger size="small" onClick={()=>modal.confirm({title:'撤回课题访问？',content:'其已有历史贡献保留，之后不能读取或修改共享记录。',okButtonProps:{danger:true},onOk:()=>save.mutateAsync({id:m.member_id})})}>移除</Button>}</Flex></Flex>)}
 </Flex>
 </Card>
}

export default function ResearchHub(){
 const [params,setParams]=useSearchParams();const navigate=useNavigate();
 const meetingWeek=params.get('meetingWeek')||'';
 const pid=params.get('project')||'',kind=params.get('kind')||'',objectId=params.get('object')||undefined,elnId=params.get('eln')||undefined;
 const refresh=useRefreshHub();const {message,modal}=App.useApp();const [create,setCreate]=useState(false);
 const catalog=useQuery({queryKey:[...queryBase,'catalog'],queryFn:hub.catalog,staleTime:600000});
 const list=useQuery({queryKey:[...queryBase,'projects'],queryFn:hub.projects});
 const summary=useQuery({queryKey:[...queryBase,pid,'summary'],queryFn:()=>hub.summary(pid),enabled:!!pid});
 const enable=useMutation({mutationFn:hub.enable,onSuccess:p=>{refresh();setParams({project:p.id});message.success('已启用课题（默认私有）')},onError:e=>message.error(errText(e))});
 const selectProject=(id?:string)=>setParams(id?{project:id,...(/^\d{4}-W\d{2}$/.test(meetingWeek)?{kind:'action',meetingWeek,create:'1'}:{})}:meetingWeek?{meetingWeek}:{});
 const showKind=(k:string)=>setParams(k?{project:pid,kind:k}:{project:pid});
 const showObject=(oid:string)=>setParams({project:pid,kind:kind&&catalog.data?.kinds[kind]?kind:'sample',object:oid});
 const showEln=(eid:string)=>setParams({project:pid,kind:'eln',eln:eid});
 const group=kind==='members'?'成员与权限':kind==='eln'?'实验与样本':catalog.data?.kinds[kind]?.group||'总览';
 const privateProject=list.data?.items.find(p=>p.id===pid&&!p.enabled);
 return <PageShell title="科研课题" description="以课题为中心组织研究计划、实验记录、样本、数据、成果和组员协作。" extra={<Flex gap={8} wrap><Link to="/research"><Button>个人课题资料</Button></Link><Button type="primary" icon={<PlusOutlined/>} onClick={()=>setCreate(true)}>新建课题</Button></Flex>}>
 {!pid?<Load loading={list.isLoading} error={list.error} retry={()=>void list.refetch()}>
 <Flex vertical gap={12}>{/^\d{4}-W\d{2}$/.test(meetingWeek)&&<Alert showIcon type="info" title={'从 '+meetingWeek+' 组会建立课题行动项'} description="选择已有科研课题，填写行动项负责人和完成条件；不自动抄写文件或生成任务。"/>}{list.data?.items.length?list.data.items.map(p=><Card key={p.id} size="small">
 <Flex gap={12} wrap justify="space-between" align="start"><div style={{flex:'1 1 240px',minWidth:0}}><Flex wrap align="center" gap={6}><Typography.Title level={5} style={{margin:0,overflowWrap:'anywhere'}}>{p.name}</Typography.Title><Tag color={p.enabled?'blue':'default'}>{p.enabled?'科研课题':'个人项目'}</Tag><Tag>{roleLabel[p.role]}</Tag></Flex>
 <Typography.Paragraph ellipsis={{rows:2,expandable:true}} type="secondary" style={{margin:'8px 0'}}>{p.description||'尚未填写目标'}</Typography.Paragraph><Typography.Text type="secondary">{statusLabel[p.status]||p.status} · {p.due_date||'未设截止日期'}</Typography.Text></div>
 {p.enabled?<Button icon={<RightOutlined/>} onClick={()=>selectProject(p.id)}>打开课题</Button>:<Button disabled={p.status==='archived'} loading={enable.isPending} onClick={()=>enable.mutate(p.id)}>启用科研课题</Button>}</Flex></Card>):<Empty description="还没有研究课题"><Button type="primary" onClick={()=>setCreate(true)}>创建第一个课题</Button></Empty>}</Flex>
 </Load>:privateProject?<Card><Alert showIcon title="这是已有的个人项目" description="可以直接启用为科研课题，保留原 ID 和工作台记录。"/><Flex gap={10} style={{marginTop:12}}><Button onClick={()=>selectProject()}>返回</Button><Button type="primary" disabled={privateProject.status==='archived'} onClick={()=>enable.mutate(pid)}>启用科研课题</Button></Flex></Card>:<Load loading={summary.isLoading||catalog.isLoading} error={summary.error||catalog.error} retry={()=>{void summary.refetch();void catalog.refetch()}}>
 {summary.data&&catalog.data&&<Flex vertical gap={14}>
 <Card size="small"><Flex gap={10} wrap align="start" justify="space-between"><div style={{flex:'1 1 220px',minWidth:0}}><Button type="text" icon={<ArrowLeftOutlined/>} onClick={()=>selectProject()} style={{paddingInline:0}}>全部课题</Button><Typography.Title level={4} style={{margin:'4px 0',overflowWrap:'anywhere'}}>{summary.data.project.name}</Typography.Title><Typography.Paragraph type="secondary" style={{overflowWrap:'anywhere',margin:'6px 0'}}>{summary.data.project.description}</Typography.Paragraph><Flex align="center" wrap gap={4}><Tag>{roleLabel[summary.data.project.role]}</Tag><Tag>{statusLabel[summary.data.project.status]||summary.data.project.status}</Tag><Typography.Text type="secondary">负责人：<Person id={summary.data.project.user_id}/></Typography.Text></Flex></div>
 <Flex gap={6} wrap><Link to="/workbench"><Button>个人工作台</Button></Link><Button onClick={()=>navigate(handoffToAgent({source:'research-hub',title:summary.data!.project.name,prompt:`请通过只读 lab_research_record 读取课题 ${pid} 的进展、待办和可见研究记录。先区分事实与建议，不修改共享数据。`}))}>交给 Agent 讨论</Button></Flex>
 </Flex></Card>
 <div style={{maxWidth:'100%',overflowX:'auto',paddingBottom:3}}><Segmented value={group} options={groupTabs} onChange={g=>{const next=String(g);const k=Object.entries(catalog.data!.kinds).find(([,x])=>x.group===next)?.[0];showKind(next==='总览'?'':next==='成员与权限'?'members':next==='实验与样本'?'sample':k||'')}}/></div>
 {group==='总览'?<ProjectOverview summary={summary.data} catalog={catalog.data} showKind={showKind} showObject={showObject}/>:kind==='members'?<Members summary={summary.data}/>:<>
 <Flex wrap gap={6}>{group==='数据与计算'&&<Link to="/ssh?tab=slurm"><Button size="small">HPC 作业</Button></Link>}{Object.entries(catalog.data.kinds).filter(([,cfg])=>cfg.group===group).map(([key,cfg])=><Button key={key} type={kind===key?'primary':'default'} size="small" onClick={()=>showKind(key)}>{cfg.label}</Button>)}{group==='实验与样本'&&<Button size="small" type={kind==='eln'?'primary':'default'} onClick={()=>showKind('eln')}>实验记录 ELN</Button>}</Flex>
 {kind==='eln'?<ElnPanel project={summary.data.project} catalog={catalog.data} id={elnId} open={showEln} close={()=>showKind('eln')} openObject={showObject}/>:catalog.data.kinds[kind]&&<ObjectPanel key={kind} project={summary.data.project} catalog={catalog.data} members={summary.data.members} kind={kind} openObject={showObject} id={objectId} closeObject={()=>showKind(kind)} meetingWeek={kind==='action'&&params.get('create')==='1'?meetingWeek:undefined} dismissPrefill={()=>showKind(kind)}/>}
 </>}
 {kind==='members'&&summary.data.project.role==='owner'&&summary.data.project.status!=='archived'&&<Flex justify="end"><Button type="text" danger onClick={()=>modal.confirm({title:'归档此科研课题？',content:'保留数据、成员的读取和所有版本历史，关闭后续编辑。',okButtonProps:{danger:true},onOk:async()=>{await hub.archive(pid);refresh();message.success('已归档课题')}})}>归档课题</Button></Flex>}
 {summary.data.project.status==='archived'&&<Alert type="info" title="已归档：共享记录只读，历史仍可查"/>}
 </Flex>}
 </Load>}
 {create&&<ProjectCreate close={()=>setCreate(false)} done={id=>{setCreate(false);selectProject(id)}}/>}
 </PageShell>;
}
