import {useState} from 'react';
import {Alert,App,Button,Card,Drawer,Empty,Flex,Input,Segmented,Tag,Typography} from 'antd';
import {useQuery,useMutation} from '@tanstack/react-query';
import {errText} from '../../utils/err';
import {ops,type Resource} from './api';
import {BadgeState,Load,OpsForm,Person,SmallNote,Time,opsKey,options,useMembers,useOpsRefresh,useProjectOptions,type Dialog,type Field} from './common';
const configFields:Field[]=[{key:'name',label:'资源名称',required:true},{key:'kind',label:'分类',mode:'select',required:true,options:options(['instrument','room','workstation','compute','other'])},{key:'location',label:'位置'},{key:'description',label:'资源说明',mode:'long'},{key:'capacity',label:'可容纳人数',mode:'number',min:1,max:1000,required:true,hint:'一个资源时段只接受一次预约，容量不是并行预约数。'},{key:'requires_training',label:'必须具有培训资格',mode:'toggle'},{key:'verified',label:'已核实真实资源',mode:'toggle'},{key:'active',label:'启用预约',mode:'toggle'}];
function Detail({resource,manage,close,setForm}:{resource:Resource;manage:boolean;close:()=>void;setForm:(s:Dialog)=>void}){
 const [tab,setTab]=useState('bookings');const {modal,message}=App.useApp();const refresh=useOpsRefresh();
 const projects=useProjectOptions(),people=useMembers();
 const bookings=useQuery({queryKey:[...opsKey,'bookings',resource.id],queryFn:()=>ops.bookings(resource.id)});
 const maintenance=useQuery({queryKey:[...opsKey,'maintenance',resource.id],queryFn:()=>ops.maintenance(resource.id)});
 const quals=useQuery({queryKey:[...opsKey,'qualifications',resource.id],queryFn:()=>ops.qualifications(resource.id),enabled:manage&&tab==='qual'});
 const run=useMutation({mutationFn:(save:()=>Promise<unknown>)=>save(),onSuccess:()=>{refresh();message.success('已更新')},onError:e=>message.error(errText(e))});
 const book=()=>setForm({title:'预约 · '+resource.name,description:'时段以你的设备本地时间输入，系统保存绝对时间。如存在已有预约或维护将拒绝提交。',fields:[{key:'start_at',label:'开始时间',mode:'datetime',required:true},{key:'end_at',label:'结束时间',mode:'datetime',required:true},{key:'purpose',label:'预约用途',mode:'long',required:true},{key:'research_project_id',label:'关联共享课题（可选）',mode:'select',options:projects}],submit:v=>ops.book({...v,resource_id:resource.id})});
 return <Drawer title={resource.name} open onClose={close} size="large">
 <Flex vertical gap={12}><Typography.Text>{resource.location||'未登记位置'}</Typography.Text><Flex wrap gap={6}><Tag color={resource.verified?'green':'gold'}>{resource.verified?'已核实':'待管理员核实'}</Tag>{resource.requires_training&&<Tag color={resource.qualified?'green':'orange'}>{resource.qualified?'本人已有资格':'本人需要培训资格'}</Tag>}</Flex>
 <Button block type="primary" disabled={!resource.active||!resource.verified||(resource.requires_training&&!resource.qualified)} onClick={book}>申请预约</Button>
 <Segmented value={tab} onChange={v=>setTab(String(v))} options={[{value:'bookings',label:'预约时段'},{value:'maintenance',label:'维修保养'},...(manage?[{value:'qual',label:'培训资格'}]:[])]}/>
 {tab==='bookings'?<Load loading={bookings.isLoading} error={bookings.error} retry={()=>void bookings.refetch()}>
 <SmallNote>显示近 30 天与未来 180 天时段；其他人的私人事由与审批内容不对普通成员公开。</SmallNote>
 {(bookings.data?.items||[]).length?bookings.data!.items.map(b=><Card size="small" key={b.id}><Flex vertical gap={6}><Flex wrap justify="space-between" align="center"><BadgeState value={b.status}/>{b.mine&&<Tag color="blue">我的预约</Tag>}</Flex><Typography.Text><Time value={b.start_at}/> 至 <Time value={b.end_at}/></Typography.Text>{b.owner&&<SmallNote>预约人：<Person id={b.owner}/></SmallNote>}{b.purpose&&<Typography.Paragraph style={{margin:0,overflowWrap:'anywhere'}}>{b.purpose}</Typography.Paragraph>}{b.feedback&&<SmallNote>{b.feedback}</SmallNote>}<Flex wrap gap={8}>
 {b.status==='pending'&&b.canManage&&<><Button size="small" type="primary" onClick={()=>run.mutate(()=>ops.bookingState(b.id,'approved'))}>批准预约</Button><Button size="small" onClick={()=>setForm({title:'拒绝预约',fields:[{key:'feedback',label:'反馈',mode:'long'}],submit:v=>ops.bookingState(b.id,'rejected',String(v.feedback||''))})}>拒绝</Button></>}
 {['approved','pending'].includes(b.status)&&(b.mine||b.canManage)&&new Date(b.end_at)>new Date()&&<Button size="small" danger onClick={()=>modal.confirm({title:'取消该时段预约？',onOk:()=>run.mutateAsync(()=>ops.bookingState(b.id,'cancelled'))})}>取消预约</Button>}
 </Flex></Flex></Card>):<Empty description="无预约记录"/>}</Load>:tab==='maintenance'?<Load loading={maintenance.isLoading} error={maintenance.error} retry={()=>void maintenance.refetch()}>
 {manage&&<Button onClick={()=>setForm({title:'登记资源维护',description:'与已有预约重叠的维护不能直接覆盖，应先协调已预约人员。',fields:[{key:'start_at',label:'开始时间',mode:'datetime',required:true},{key:'end_at',label:'结束时间',mode:'datetime',required:true},{key:'reason',label:'维护与故障说明',mode:'long',required:true}],submit:v=>ops.maintain(resource.id,v)})}>添加维护时段</Button>}
 {(maintenance.data?.items||[]).length?maintenance.data!.items.map(m=><Card key={m.id} size="small"><Flex vertical gap={6}><BadgeState value={m.state}/><Typography.Text><Time value={m.start_at}/> 至 <Time value={m.end_at}/></Typography.Text><Typography.Paragraph style={{margin:0}}>{m.reason}</Typography.Paragraph>{manage&&m.state==='scheduled'&&<Flex gap={8} wrap><Button size="small" disabled={new Date(m.start_at)>new Date()} onClick={()=>run.mutate(()=>ops.maintainState(resource.id,m.id,'completed'))}>维护完成</Button><Button size="small" onClick={()=>run.mutate(()=>ops.maintainState(resource.id,m.id,'cancelled'))}>取消维护</Button></Flex>}</Flex></Card>):<Empty description="暂无维护时段"/>}</Load>:<Load loading={quals.isLoading} error={quals.error} retry={()=>void quals.refetch()}>
 <Button onClick={()=>setForm({title:'核验并登记培训资格',description:'依据实际培训与考核记录授予，而非自动通过。',fields:[{key:'user',label:'受训成员',mode:'select',required:true,options:people},{key:'valid_until',label:'有效期至（空为长期）',mode:'date'},{key:'evidence',label:'培训记录或核验依据',mode:'long',required:true}],submit:v=>ops.qualify(resource.id,String(v.user),{valid_until:v.valid_until,evidence:v.evidence})})}>授予资格</Button>
 {(quals.data?.items||[]).map(q=><Card key={q.user_id} size="small"><Flex justify="space-between" gap={6} wrap><Person id={q.user_id}/><Tag>{q.valid_until||'长期'}</Tag><Button danger size="small" onClick={()=>modal.confirm({title:'撤回培训资格？',content:resource.requires_training?'此人将无法预约该资源，尚未开始的此设备预约会取消，记录与站内通知保留。':'资格记录会被收回。',onOk:()=>run.mutateAsync(()=>ops.qualify(resource.id,q.user_id))})}>撤回资格</Button></Flex><SmallNote>{q.evidence}</SmallNote></Card>)}
 </Load>}
 {run.error&&<Alert type="error" title="操作未完成" description={errText(run.error)}/>}
 </Flex></Drawer>
}
export default function Resources(){
 const query=useQuery({queryKey:[...opsKey,'resources'],queryFn:ops.resources});
 const [selected,setSelected]=useState(''),[form,setForm]=useState<Dialog|null>(null),[q,setQ]=useState('');
 const rows=query.data?.items||[],visible=rows.filter(r=>[r.name,r.location,r.kind].some(v=>v.toLowerCase().includes(q.trim().toLowerCase()))),manage=!!query.data?.canManage,resource=rows.find(r=>r.id===selected);
 function configure(r?:Resource){setForm({title:r?'修改并核实资源':'登记真实资源',description:'现有未核实资源不会假装可预约。请确认名称、位置及实际培训要求。',fields:configFields,initial:r?{...r}:{kind:'instrument',capacity:1,verified:true,active:true,requires_training:false},submit:v=>ops.resource(v,r?.id)});}
 return <Load loading={query.isLoading} error={query.error} retry={()=>void query.refetch()}>
 <Flex vertical gap={12}><Flex gap={8} wrap align="center" justify="space-between"><SmallNote>统一时段冲突检测、维护和培训资格。</SmallNote>{manage&&<Button type="primary" onClick={()=>configure()}>登记资源</Button>}</Flex>
 <Input.Search aria-label="搜索仪器资源" placeholder="搜索资源名称、位置或类型" value={q} onChange={e=>setQ(e.target.value)} allowClear/>
 {visible.length?visible.map(r=><Card key={r.id} size="small"><Flex wrap justify="space-between" align="center" gap={10}><div style={{flex:'1 1 180px',minWidth:0}}><Typography.Title level={5} style={{margin:'0 0 6px',overflowWrap:'anywhere'}}>{r.name}</Typography.Title><Flex wrap gap={6}><BadgeState value={r.kind}/><Tag color={r.verified?'green':'gold'}>{r.verified?'已核实':'待核实'}</Tag>{!r.active&&<Tag>停用</Tag>}{r.requires_training&&<Tag>需资格</Tag>}</Flex><SmallNote>{r.location||'未登记位置'} · {r.upcoming} 项未来已批准预约</SmallNote></div><Flex gap={8} wrap>{manage&&<Button onClick={()=>configure(r)}>资源设置</Button>}<Button type="primary" onClick={()=>setSelected(r.id)}>预约与维护</Button></Flex></Flex></Card>):<Empty description={q?'没有匹配资源':'尚无已登记资源；不会在此生成示例设备'}/>}
 {resource&&<Detail resource={resource} manage={manage} close={()=>setSelected('')} setForm={setForm}/>}
 {form&&<OpsForm dialog={form} close={()=>setForm(null)}/>}
 </Flex></Load>
}
