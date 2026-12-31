import {useEffect,useMemo,useState,type ReactNode} from 'react';
import {Link,useNavigate} from 'react-router-dom';
import {Alert,Badge,Button,Card,Collapse,Empty,Flex,Input,Skeleton,Tag,Typography} from 'antd';
import {AimOutlined,ArrowRightOutlined,BarChartOutlined,BookOutlined,CalendarOutlined,DatabaseOutlined,ExperimentOutlined,FileTextOutlined,FolderOpenOutlined,PartitionOutlined,RobotOutlined,StarFilled,StarOutlined,ToolOutlined} from '@ant-design/icons';
import {useMutation,useQuery,useQueryClient} from '@tanstack/react-query';
import {api,type ServiceItem} from '../services/api';
import {serviceTarget} from '../utils/serviceRoute';
import {useAuth} from '../app/AuthContext';

const {Text,Title}=Typography;
type Task={title:string;hint:string;path:string;icon:ReactNode};
const groups:{title:string;description:string;items:Task[]}[]=[
 {title:'实验与分析',description:'从序列到可发表的实验结果',items:[
  {title:'生信分析工具',hint:'序列、测序质控、注释与统计',path:'/bio-tools?mode=catalog',icon:<ExperimentOutlined/>},
  {title:'质粒与克隆',hint:'质粒图谱、分子克隆、序列编辑',path:'/bio-tools?mode=plasmid',icon:<AimOutlined/>},
  {title:'基因组工作台',hint:'参考序列、注释与变异分析',path:'/genome-browser',icon:<DatabaseOutlined/>},
  {title:'科研绘图',hint:'导入数据、统计图表与成品导出',path:'/plot',icon:<BarChartOutlined/>},
 ]},
 {title:'数据与协作',description:'管理实验记录、文件与课题',items:[
  {title:'文件空间',hint:'个人文件、课题共享、在线预览',path:'/files',icon:<FolderOpenOutlined/>},
  {title:'多维表格',hint:'样本与库存、数据收集',path:'/lab',icon:<DatabaseOutlined/>},
  {title:'个人工作台',hint:'今日待办、项目、实验记录',path:'/workbench',icon:<CalendarOutlined/>},
  {title:'组会与课题',hint:'周汇报、授权材料与文件联动',path:'/meetings',icon:<FileTextOutlined/>},
 ]},
 {title:'文献与写作',description:'发现文献、组织知识、表达结果',items:[
  {title:'每日论文',hint:'订阅主题、追踪最新发表研究',path:'/literature?tab=daily',icon:<BookOutlined/>},
  {title:'AI 科研助手',hint:'个人对话、知识库与科研工具',path:'/agent',icon:<RobotOutlined/>},
  {title:'流程图设计',hint:'科研流程、实验方案与图形库',path:'/drawio',icon:<PartitionOutlined/>},
  {title:'文件工坊',hint:'图片、PDF、文档及音视频处理',path:'/snapotter',icon:<ToolOutlined/>},
 ]},
];
const categoryLabels:Record<string,string>={ai:'科研助手',research:'科研资源',files:'文件处理',learn:'实验教学',draw:'绘图与表达',dev:'开发与计算',tools:'实用服务'};
const groupFor=(s:ServiceItem)=>categoryLabels[s.category]||'其他服务';
function TaskLink({task}:{task:Task}){
 return <Link className="d509-home-task" to={task.path}><span className="d509-home-task-icon">{task.icon}</span><span><strong>{task.title}</strong><small>{task.hint}</small></span><ArrowRightOutlined className="d509-home-arrow"/></Link>;
}
export default function Home(){
 const {me}=useAuth(),navigate=useNavigate(),qc=useQueryClient();
 const [q,setQ]=useState(''),[debounced,setDebounced]=useState(''),[dailyOpen,setDailyOpen]=useState(false),[showImage,setShowImage]=useState(false),[allServices,setAllServices]=useState(false);
 useEffect(()=>{const t=window.setTimeout(()=>setDebounced(q.trim()),250);return()=>window.clearTimeout(t)},[q]);
 const services=useQuery({queryKey:['services'],queryFn:api.services,staleTime:120000,retry:false});
 const health=useQuery({queryKey:['services-health'],queryFn:api.servicesHealth,staleTime:120000,retry:false,enabled:Boolean(services.data?.services.length)});
 const favorites=useQuery({queryKey:['favorites'],queryFn:api.favorites,staleTime:60000,retry:false});
 const announcements=useQuery({queryKey:['announcements'],queryFn:api.announcements,staleTime:120000,retry:false});
 const work=useQuery({queryKey:['workbench-summary','home'],queryFn:api.workbenchSummary,staleTime:120000,retry:false});
 const saying=useQuery({queryKey:['daily-saying'],queryFn:api.saying,enabled:dailyOpen,staleTime:3600000,retry:false});
 const weather=useQuery({queryKey:['home-weather'],queryFn:()=>api.weather('',2),enabled:dailyOpen,staleTime:600000,retry:false});
 const suggest=useQuery({queryKey:['home-suggest',debounced],queryFn:()=>api.suggest(debounced,6),enabled:debounced.length>=2,staleTime:60000,retry:false});
 const favSet=new Set(favorites.data?.favorites??[]);
 const toggle=useMutation({mutationFn:({id,on}:{id:string;on:boolean})=>on?api.addFavorite(id):api.removeFavorite(id),onSuccess:()=>void qc.invalidateQueries({queryKey:['favorites']})});
 const all=useMemo(()=>{
  const states=new Map((health.data?.services??[]).map(s=>[s.id,s.health]));
  return (services.data?.services??[]).map(s=>({...s,health:states.get(s.id)??s.health}));
 },[services.data,health.data]);
 const grouped=useMemo(()=>{const m=new Map<string,ServiceItem[]>();for(const item of all){const k=groupFor(item);m.set(k,[...(m.get(k)??[]),item])}return [...m.entries()]},[all]);
 const pinned=all.filter(s=>favSet.has(s.id));
 const search=(term:string)=>{const v=term.trim();if(v)navigate('/search?q='+encodeURIComponent(v))};
 const serviceRow=(s:ServiceItem)=><div className="d509-home-service" key={s.id}>
  <Button type="text" block className="d509-home-service-open" onClick={()=>{void api.touchRecent(s.id).catch(()=>{});navigate(serviceTarget(s))}}><Flex gap={8} align="center"><Badge status={s.health?.status==='up'?'success':s.health?.status==='down'?'error':'default'}/><span>{s.name}</span><ArrowRightOutlined/></Flex></Button>
  <Button type="text" size="small" aria-label={(favSet.has(s.id)?'取消收藏 ':'收藏 ')+s.name} icon={favSet.has(s.id)?<StarFilled/>:<StarOutlined/>} onClick={()=>toggle.mutate({id:s.id,on:!favSet.has(s.id)})}/>
 </div>;
 const today=work.data?.today,stats=work.data?.stats;
 return <div className="d509-home-dashboard">
  <header className="d509-home-lead">
   <div><Tag color="blue">D509 · 实验室</Tag><Title level={2} style={{margin:'8px 0 4px'}}>你好，{me?.displayName||me?.name||'科研成员'}</Title><Text type="secondary">从今天的研究任务开始，所有工作保留在独立页签中。</Text></div>
   <div className="d509-home-search"><Input.Search aria-label="搜索科研功能" size="large" placeholder="搜索功能、论文、文件或命令…" value={q} onChange={e=>setQ(e.target.value)} onSearch={search} enterButton="搜索" allowClear/>
   {q.trim().length>=2&&debounced===q.trim()&&suggest.data?.suggestions?.length?<Flex wrap gap={5} className="d509-home-suggestions">{suggest.data.suggestions.slice(0,6).map(s=><Button key={s} size="small" type="text" onClick={()=>search(s)}>{s}</Button>)}</Flex>:null}</div>
  </header>
  <div className="d509-dashboard-grid">
   <div className="d509-home-actions" data-tour="quick">
    <Flex justify="space-between" align="center" wrap gap={8}><Title level={4} style={{margin:0}}>开始科研工作</Title><Button type="link" onClick={()=>navigate('/start')}>全部服务与统一搜索 <ArrowRightOutlined/></Button></Flex>
    {groups.map(group=><Card key={group.title} className="d509-task-group" size="small" title={group.title} extra={<Text type="secondary" className="d509-group-hint">{group.description}</Text>}>
      <div className="d509-task-link-grid">{group.items.map(task=><TaskLink key={task.path} task={task}/>)}</div>
    </Card>)}
    <Card size="small" title="应用服务" extra={<Button type="link" onClick={()=>setAllServices(v=>!v)}>{allServices?'收起':'全部 '+all.length+' 项'}</Button>}>
      {services.isLoading?<Skeleton active paragraph={{rows:2}}/>:services.isError?<Alert type="warning" title="服务目录暂不可用" action={<Button size="small" onClick={()=>void services.refetch()}>重试</Button>}/>:<>
      {pinned.length>0?<><Text strong>我的收藏</Text><div className="d509-home-service-grid">{pinned.map(serviceRow)}</div></>:null}
      {allServices||!pinned.length?<div className="d509-service-groups">{grouped.map(([label,items])=><div key={label}><Text strong>{label}</Text>{items.map(serviceRow)}</div>)}</div>:<Text type="secondary">按任务分组浏览全部服务；收藏常用应用后可快速打开。</Text>}
      {!all.length&&<Empty description="暂无已配置服务" image={Empty.PRESENTED_IMAGE_SIMPLE}/>}
      </>}
    </Card>
   </div>
   <aside className="d509-home-side">
    <Card size="small" title="今日任务" extra={<Link to="/workbench">打开工作台 <ArrowRightOutlined/></Link>}>
      {work.isLoading?<Skeleton active paragraph={{rows:1}}/>:work.isError?<Text type="secondary">暂时无法读取任务，请进入工作台查看。</Text>:<><div className="d509-home-metrics">{[['今日到期',today?.dueToday?.length??0],['已逾期',today?.overdue?.length??0],['进行中',stats?.activeTasks??0]].map(([label,value])=><div key={label}><strong>{value}</strong><small>{label}</small></div>)}</div>
      <div>{[...(today?.overdue??[]),...(today?.dueToday??[])].slice(0,3).map(item=><Link key={item.id} to="/workbench" className="d509-task-short">{item.title}</Link>)}</div>
      {!today?.overdue?.length&&!today?.dueToday?.length&&<Text type="secondary">今天没有到期任务。</Text>}</>}
    </Card>
    <Card size="small" title="实验室公告">
     {announcements.isLoading?<Skeleton active paragraph={{rows:1}}/>:announcements.isError?<Text type="secondary">公告暂不可用</Text>:announcements.data?.announcements.length?<Collapse ghost items={announcements.data.announcements.slice(0,5).map(a=>({key:a.id,label:a.title,children:<Text style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{a.content||'暂无补充内容'}</Text>}))}/>:<Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无公告"/>}
    </Card>
    <Card size="small" title="服务运行状态" extra={<Button type="link" onClick={()=>void health.refetch()} loading={health.isFetching}>刷新</Button>}>
     {health.isError?<Text type="secondary">服务状态暂不可用</Text>:<Flex gap={8} wrap><Tag color="success">{all.filter(s=>s.health?.status==='up').length} 在线</Tag><Tag color="error">{all.filter(s=>s.health?.status==='down').length} 不可用</Tag><Tag>{all.filter(s=>!s.health||!['up','down'].includes(s.health.status)).length} 未知</Tag></Flex>}
    </Card>
    <Card size="small" title="每日信息" extra={<Button type="link" onClick={()=>setDailyOpen(v=>!v)}>{dailyOpen?'收起':'查看'}</Button>}>
      {!dailyOpen?<Text type="secondary">每日诗词、天气和图片可按需查看。</Text>:<Flex vertical gap={10}>
       {saying.data?<Text>{saying.data.text} {saying.data.author?'· '+saying.data.author:''}</Text>:<Text type="secondary">诗词暂未获取</Text>}
       {weather.data?.current?<Text>当前天气 · {weather.data.current.temperature??'—'} °C</Text>:<Text type="secondary">天气暂未获取</Text>}
       <Button onClick={()=>setShowImage(v=>!v)}>{showImage?'隐藏每日图片':'显示每日图片'}</Button>
       {showImage&&<img className="d509-daily-photo" src="/api/background/daily" alt="每日图片" loading="lazy"/>}
      </Flex>}
    </Card>
   </aside>
  </div>
  <footer className="d509-home-footer"><Text type="secondary">D509 实验室 · 教学与科研一体化入口</Text><Link to="/help">使用帮助</Link></footer>
 </div>;
}
