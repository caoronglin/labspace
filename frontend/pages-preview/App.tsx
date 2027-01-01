import {Suspense,lazy,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {HashRouter,Routes,Route,Link} from 'react-router-dom';
import {QueryClient,QueryClientProvider,useQueryClient} from '@tanstack/react-query';
import {App as AntApp,Button,Card,Empty,Flex,Spin,Typography} from 'antd';
import {ThemeProvider} from '../src/theme/ThemeContext';
import {AuthProvider,useAuth} from '../src/app/AuthContext';
import {setPreviewOperations} from './fixtures.js';
import LabOperationsGate from '../src/components/LabOperationsGate';
import AppLayout from '../src/app/AppLayout';
import ErrorBoundary from '../src/components/ErrorBoundary';
import PageShell from '../src/components/PageShell';
import '../src/styles.css';import './preview.css';
const Home=lazy(()=>import('../src/pages/Home')),Hub=lazy(()=>import('../src/pages/ResearchHub')),Ops=lazy(()=>import('../src/pages/LabManagement')),Slurm=lazy(()=>import('../src/pages/ssh/SlurmPanel')),Training=lazy(()=>import('./Training')),Diagram=lazy(()=>import('./Diagram'));
const sections=[['/','首页'],['/research-hub','科研课题'],['/lab-management','实验室运营'],['/ssh','HPC'],['/agent','Agent'],['/bioinfo','互动实训'],['/drawio','流程图']];
function Notice(){const [visible,setVisible]=useState(false);const {labOperationsEnabled,me}=useAuth(),qc=useQueryClient();return <><nav aria-label="公开预览入口" className="demo-nav"><button type="button" onClick={()=>setVisible(x=>!x)} aria-expanded={visible}>只读预览 <span>· 合成数据</span></button>{sections.filter(([url])=>labOperationsEnabled||url!=='/lab-management').map(([url,name])=><Link key={url} to={url}>{name}</Link>)}</nav>{visible&&<aside className="demo-detail">这是 LabSpace 的公开样例。页面使用本地合成记录，不登录、不保存、不连接实验室；仅开放上面列出的模块。关闭此提示可继续浏览。 <Button size="small" onClick={()=>{setPreviewOperations(!labOperationsEnabled);qc.setQueryData(['platform-features',me?.id],{labOperations:!labOperationsEnabled});void qc.invalidateQueries({queryKey:['services']});void qc.invalidateQueries({queryKey:['services-health']});}}>{labOperationsEnabled?'结束运营模拟':'临时查看运营模块（模拟）'}</Button></aside>}</>}
function Disabled(){return <Card><Empty description="此入口依赖正式实验室服务，公开预览未开放。"><Link to="/"><Button>返回首页</Button></Link></Empty></Card>}
function Agent(){return <PageShell title="科研助手" description="公开样例：下方展示上下文交接的效果，不调用真实模型。"><Card title="课题上下文 · 示例对话"><Typography.Paragraph strong>我该从哪里核对这次数据的版本？</Typography.Paragraph><Typography.Paragraph>样例回复：先在课题中打开「叶片计数表」，查看版本历史，再对照实验记录中的样本编号。这里不执行分析、不读取文件，也不保存对话。</Typography.Paragraph><Link to="/research-hub?project=leaf-demo&kind=dataset&object=data-demo"><Button>查看示例数据记录</Button></Link></Card></PageShell>}
function Portal(){return <><Notice/><AppLayout loadingPage={<Spin/>} renderPage={location=><ErrorBoundary><Suspense fallback={<Spin/>}><Routes location={location}><Route index element={<Home/>}/><Route path="/research-hub" element={<Hub/>}/><Route path="/lab-management" element={<LabOperationsGate><Ops/></LabOperationsGate>}/><Route path="/ssh" element={<PageShell title="HPC 作业" description="模拟队列，页面不会连接 SSH 或集群。"><Slurm sessionId="demo"/></PageShell>}/><Route path="/agent" element={<Agent/>}/><Route path="/bioinfo" element={<Training/>}/><Route path="/drawio" element={<Diagram/>}/><Route path="*" element={<Disabled/>}/></Routes></Suspense></ErrorBoundary>}/></>}
const client=new QueryClient({defaultOptions:{queries:{retry:false,staleTime:30000,refetchOnWindowFocus:false}}});
createRoot(document.getElementById('root')!).render(<QueryClientProvider client={client}><AuthProvider><ThemeProvider><AntApp><HashRouter><Portal/></HashRouter></AntApp></ThemeProvider></AuthProvider></QueryClientProvider>);
