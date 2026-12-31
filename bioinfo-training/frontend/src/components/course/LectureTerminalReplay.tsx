import {useEffect,useState} from 'react';
import {Alert,Button,Flex,Modal,Typography} from 'antd';
import {CodeOutlined,DownloadOutlined,PlayCircleOutlined} from '@ant-design/icons';
import recordings from '../../data/lectureRecordings.json';
type DemoKey=keyof typeof recordings;
function useReducedMotion(){
 const [reduce,setReduce]=useState(()=>window.matchMedia('(prefers-reduced-motion: reduce)').matches);
 useEffect(()=>{const m=window.matchMedia('(prefers-reduced-motion: reduce)');const update=()=>setReduce(m.matches);m.addEventListener('change',update);return()=>m.removeEventListener('change',update)},[]);
 return reduce;
}
async function downloadSource(){
 const {default:demoSource}=await import('../../data/lecture_demo.py?raw');
 const link=document.createElement('a'),url=URL.createObjectURL(new Blob([demoSource],{type:'text/x-python;charset=utf-8'}));
 link.href=url;link.download='lecture_demo.py';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
export default function TerminalReplay({demo}:{demo:DemoKey}){
 const record=recordings[demo], [variant,setVariant]=useState(0),[phase,setPhase]=useState<'idle'|'typing'|'ready'|'done'>('idle'),[typed,setTyped]=useState(''),[compare,setCompare]=useState(false);
 const run=record.stages[variant],reduce=useReducedMotion();
 useEffect(()=>{
  if(phase!=='typing')return;
  if(reduce){setTyped(run.command);setPhase('ready');return}
  let count=0;const timer=window.setInterval(()=>{count+=2;setTyped(run.command.slice(0,count));if(count>=run.command.length){clearInterval(timer);setPhase('ready')}},28);
  return()=>clearInterval(timer)
 },[phase,run.command,reduce]);
 const choose=(i:number)=>{setVariant(i);setTyped('');setPhase('idle')};
 return <Flex vertical gap={12}>
  <Alert type="info" showIcon title="教学模拟：真实录制输出，离线重放" description="下方 Python 3 脚本用小型合成数据计算；不是服务器 Shell，也不是完整商业/科研软件。可下载同一脚本独立复现。"/>
  <Flex gap={8} wrap align="center" justify="space-between">
   <div role="group" aria-label="选择演示参数"><Button type={variant===0?'primary':'default'} onClick={()=>choose(0)}>基准参数</Button> <Button type={variant===1?'primary':'default'} onClick={()=>choose(1)}>对照参数</Button></div>
   <Button icon={<DownloadOutlined/>} onClick={downloadSource}>下载复现脚本</Button>
  </Flex>
  <div className="bio-lecture-terminal" aria-label="演示终端">
    <header><span><CodeOutlined/> 教学终端</span><span>Python 3 · 合成示例</span></header>
    <div className="bio-lecture-terminal-body">
     <div className="bio-lecture-command"><span aria-hidden="true">student:~/lesson$ </span><code aria-label="输入的命令">{typed||' '}</code>{phase==='typing'&&<span className="bio-lecture-cursor" aria-hidden="true"/>}</div>
     {phase==='done'&&<div aria-live="polite"><pre>{run.stdout}</pre>{run.stderr&&<pre>{run.stderr}</pre>}<div className="bio-lecture-exit">进程退出 {run.exit}</div></div>}
     {phase==='idle'&&<Typography.Text type="secondary">点击下方按钮观看命令键入，再按回车查看真实结果。</Typography.Text>}
    </div>
  </div>
  <Flex wrap gap={8}>
   <Button type="primary" icon={<PlayCircleOutlined/>} disabled={phase==='typing'} onClick={()=>{setTyped('');setPhase('typing')}}>{phase==='idle'?'敲入命令':'重新演示'}</Button>
   {phase==='typing'&&<Button onClick={()=>{setTyped(run.command);setPhase('ready')}}>跳过键入</Button>}
   <Button type={phase==='ready'?'primary':'default'} disabled={phase!=='ready'} onClick={()=>setPhase('done')}>回车运行</Button>
   <Button onClick={()=>setCompare(true)} disabled={phase!=='done'}>查看结果对比</Button>
  </Flex>
  <Typography.Text type="secondary">{record.boundary}</Typography.Text>
  <Modal title="两组参数的真实输出" width={850} open={compare} footer={<Button onClick={()=>setCompare(false)}>关闭</Button>} onCancel={()=>setCompare(false)}>
   <div className="bio-lecture-compare">{record.stages.map((s,i)=><section key={s.command}><Typography.Text strong>{i===0?'基准':'对照'} · exit {s.exit}</Typography.Text><code>{s.command}</code><pre>{s.stdout}</pre></section>)}</div>
   <Typography.Paragraph type="secondary" style={{marginTop:12}}>{record.boundary}</Typography.Paragraph>
  </Modal>
 </Flex>;
}
