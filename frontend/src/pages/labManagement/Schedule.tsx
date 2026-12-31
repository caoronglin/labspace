import {useState} from 'react';
import {Alert,Button,Card,Empty,Flex,Tag,Typography} from 'antd';
import {useQuery} from '@tanstack/react-query';
import dayjs from 'dayjs';
import {Link} from 'react-router-dom';
import {meetingApi} from '../../services/labspaces';
import {ops} from './api';
import {BadgeState,Load,OpsForm,Person,SmallNote,labToday,opsKey,options,useMembers,type Dialog} from './common';
function monday(){const d=dayjs(labToday());return d.subtract((d.day()+6)%7,'day').format('YYYY-MM-DD');}
function isoWeek(s:string){
 const d=new Date(s+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+4-(d.getUTCDay()||7));const start=new Date(Date.UTC(d.getUTCFullYear(),0,1));return d.getUTCFullYear()+'-W'+String(Math.ceil((((d.getTime()-start.getTime())/86400000)+1)/7)).padStart(2,'0');
}
const labDate=(date:string)=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(date));
export default function Schedule(){
 const [week,setWeek]=useState(monday),[form,setForm]=useState<Dialog|null>(null);
 const end=dayjs(week).add(6,'day').format('YYYY-MM-DD'),people=useMembers();
 const calendar=useQuery({queryKey:[...opsKey,'calendar',week],queryFn:()=>ops.calendar(week,end)}),duties=useQuery({queryKey:[...opsKey,'duties'],queryFn:ops.duties});
 const meetings=useQuery({queryKey:['meetings','weeks'],queryFn:meetingApi.weeks,staleTime:60000});
 const weekRecord=meetings.data?.weeks.find(w=>w.yearWeek===isoWeek(week));
 return <Flex vertical gap={12}>
 <Card size="small" title="实验室周历 · Asia/Shanghai" extra={<Flex gap={6} wrap><Button size="small" onClick={()=>setWeek(w=>dayjs(w).subtract(7,'day').format('YYYY-MM-DD'))}>上一周</Button><Button size="small" onClick={()=>setWeek(monday())}>本周</Button><Button size="small" onClick={()=>setWeek(w=>dayjs(w).add(7,'day').format('YYYY-MM-DD'))}>下一周</Button></Flex>}>
 <Flex gap={8} vertical><Typography.Text strong>{week} 至 {end}</Typography.Text>
 <SmallNote>合并已有预约、课题截止日期、个人任务与实验室事务。只显示本人或经权限允许的记录。</SmallNote>
 {weekRecord&&<Link to={'/meetings?week='+encodeURIComponent(weekRecord.yearWeek)}>本周组会资料已归档（{weekRecord.fileCount} 个文件；未登记具体会议时间）</Link>}
 <Load loading={calendar.isLoading} error={calendar.error} retry={()=>void calendar.refetch()}>
 {calendar.data?.truncated&&<Alert type="info" title="本周事件过多，部分列表已限量；可从对应工作区查看完整记录。"/>}
 <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,150px),1fr))',gap:8}}>
 {Array.from({length:7},(_,i)=>dayjs(week).add(i,'day').format('YYYY-MM-DD')).map((d,i)=>{
  const c=calendar.data,booking=c?.bookings.filter(x=>labDate(x.start_at)<=d&&labDate(x.end_at)>=d)||[],research=c?.research.filter(x=>x.due_date===d)||[],personal=c?.personal.filter(x=>x.due_date===d)||[],lab=c?.duties.filter(x=>x.due_date===d)||[];
  return <Card key={d} size="small" title={<Flex justify="space-between" wrap gap={4}><strong>周{'一二三四五六日'[i]}</strong><Typography.Text type={d===labToday()?'success':'secondary'}>{d.slice(5)}</Typography.Text></Flex>}><Flex vertical gap={8}>
   {booking.map(x=><div key={x.id} style={{overflowWrap:'anywhere'}}><Link to="/lab-management?tab=resources">{x.name}</Link><div><SmallNote>{new Date(x.start_at).toLocaleTimeString('zh-CN',{timeZone:'Asia/Shanghai',hour:'2-digit',minute:'2-digit'})} 开始</SmallNote></div></div>)}
   {research.map(x=><Link key={x.id} to={'/research-hub?'+new URLSearchParams({project:x.project_id,kind:x.kind,object:x.id})} style={{overflowWrap:'anywhere'}}>{x.title}</Link>)}
   {personal.map(x=><Link key={x.id} to="/workbench" style={{overflowWrap:'anywhere'}}>{x.title}</Link>)}
   {lab.map(x=><div key={x.id}><Tag color="orange">事务</Tag>{x.title}</div>)}
   {!(booking.length+research.length+personal.length+lab.length)&&<SmallNote>无事件</SmallNote>}
  </Flex></Card>
 })}
 </div></Load></Flex></Card>
 <Card size="small" title="实验室事务" extra={duties.data?.canManage?<Button size="small" type="primary" onClick={()=>setForm({title:'安排实验室事务',fields:[{key:'title',label:'事务名称',required:true},{key:'category',label:'类别',mode:'select',options:options(['cleaning','safety','equipment','onboarding','other']),required:true},{key:'assigned_to',label:'负责人',mode:'select',required:true,options:people},{key:'due_date',label:'截止日期',mode:'date',required:true},{key:'description',label:'要求与说明',mode:'long'}],initial:{category:'other',due_date:labToday()},submit:ops.duty})}>安排事务</Button>:null}>
 <Load loading={duties.isLoading} error={duties.error} retry={()=>void duties.refetch()}>{duties.data?.items.length?<Flex vertical gap={12}>{duties.data.items.map(d=><Flex key={d.id} justify="space-between" wrap align="center" gap={8} style={{borderBottom:'1px solid var(--ant-color-border-secondary,#e5e7eb)',paddingBottom:10}}><div style={{flex:'1 1 200px',minWidth:0}}><Typography.Text strong>{d.title}</Typography.Text> <BadgeState value={d.category}/><BadgeState value={d.state}/><div><SmallNote>{d.due_date} · <Person id={d.assigned_to}/></SmallNote></div><SmallNote>{d.description||d.feedback}</SmallNote></div><Flex wrap gap={6}>{d.state==='open'&&<Button size="small" type="primary" onClick={()=>setForm({title:'完成事务',fields:[{key:'feedback',label:'完成情况',mode:'long',required:true}],submit:v=>ops.dutyState(d.id,{...v,state:'done'})})}>记录完成</Button>}{duties.data!.canManage&&d.state==='open'&&<Button size="small" danger onClick={()=>setForm({title:'取消事务',fields:[{key:'feedback',label:'说明',mode:'long',required:true}],submit:v=>ops.dutyState(d.id,{...v,state:'cancelled'})})}>取消</Button>}{duties.data!.canManage&&d.state==='done'&&<Button size="small" onClick={()=>setForm({title:"重新安排事务",fields:[{key:"feedback",label:"补充说明",mode:"long"}],submit:v=>ops.dutyState(d.id,{...v,state:"open"})})}>重新打开</Button>}</Flex></Flex>)}</Flex>:<Empty description="暂无事务安排"/>}</Load>
 </Card>
 {form&&<OpsForm dialog={form} close={()=>setForm(null)}/>}
 </Flex>
}
