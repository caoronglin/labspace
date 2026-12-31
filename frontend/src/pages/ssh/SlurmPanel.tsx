import {useState} from 'react';
import {Alert,Button,Card,Empty,Flex,Segmented,Tag,Typography} from 'antd';
import {useQuery} from '@tanstack/react-query';
import {sshApi} from '../../services/ssh';
import type {SlurmJob} from '../../services/ssh-types';
import {errText} from '../../utils/err';

function Jobs({items,history}:{items:SlurmJob[];history:boolean}){
 if(!items.length)return <Empty description={history?'此查询期间没有返回本人历史作业':'没有返回本人排队或运行作业'}/>;
 return <Flex vertical gap={8}>{items.map(j=><Card size="small" key={j.id}>
 <Flex gap={8} wrap align="start" justify="space-between"><div style={{minWidth:0,flex:'1 1 160px',overflowWrap:'anywhere'}}><Typography.Text strong>{j.name||j.id}</Typography.Text><div><Typography.Text code copyable>{j.id}</Typography.Text> <Tag>{j.partition||'未知分区'}</Tag></div></div><Tag color={j.state.startsWith('RUNNING')?'blue':j.state.startsWith('FAILED')?'red':j.state.startsWith('COMPLETED')?'green':'default'}>{j.state}</Tag></Flex>
 <Flex gap={10} wrap style={{marginTop:8}}><Typography.Text type="secondary">已运行 {j.elapsed||'—'} / 限时 {j.timeLimit||'—'}</Typography.Text><Typography.Text>CPU {j.cpus??'—'} · 节点 {j.nodes??'—'}</Typography.Text>{j.exitCode&&<Typography.Text>退出码 {j.exitCode}</Typography.Text>}</Flex>
 {j.allocatedResources&&<Typography.Paragraph type="secondary" style={{fontSize:12,margin:8,overflowWrap:'anywhere'}}>已分配资源：{j.allocatedResources}</Typography.Paragraph>}
 </Card>)}</Flex>;
}
export default function SlurmPanel({sessionId}:{sessionId:string}){
 const [tab,setTab]=useState('queue');
 const q=useQuery({queryKey:['ssh-slurm',sessionId],queryFn:()=>sshApi.slurm(sessionId),enabled:false,retry:false,staleTime:60000});
 const s=q.data;
 return <Flex vertical gap={12}>
 <Alert showIcon type="info" title="本人 Slurm 作业 · 只读" description="使用当前已认证 SSH 会话查询，不提交、停止或干预任务。不连续轮询调度器；再次刷新至少间隔一分钟。"/>
 <Flex wrap gap={8} justify="space-between" align="center"><Typography.Text type="secondary">{s?('远端 '+(s.account||'账号未知')+' · '+new Date(s.checkedAt).toLocaleString('zh-CN')+(s.cached?' · 缓存快照':'')):'尚未读取调度器'}</Typography.Text><Button type="primary" loading={q.isFetching} onClick={()=>void q.refetch()}>{s?'刷新本人作业':'读取本人作业'}</Button></Flex>
 {q.error&&<Alert type="error" showIcon title="读取失败" description={errText(q.error)}/>}
 {s&&s.queueStatus!=='ok'?<Alert type="warning" showIcon title={s.queueStatus==='unsupported'?'未检测到可用 Slurm':'调度器暂不可用'} description={s.message}/>:s&&<>
 <Segmented value={tab} onChange={v=>setTab(String(v))} options={[{value:'queue',label:`排队/运行 · ${s.jobs.length}`},{value:'history',label:`作业历史 · ${s.history.length}`}]}/>
 {s.partial&&<Alert type="warning" title="返回内容已过滤或截断" description="仅展示已验证本人字段、最多 500 条，不显示身份不一致的结果。"/>}
 {tab==='history'&&s.accountingStatus!=='ok'?<Alert type="warning" showIcon title="会计记录不可用" description="不能把未配置或不可用的 sacct 显示成无历史作业。"/>:<Jobs items={tab==='history'?s.history:s.jobs} history={tab==='history'}/>}
 <Typography.Text type="secondary">{s.message} 日志文件及结果可从当前 SSH 文件目录访问；GPU 利用率和集群配额未提供时不推断。</Typography.Text></>}
 </Flex>
}
