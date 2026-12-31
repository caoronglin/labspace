import {App,Button,Card,Empty,Flex,Typography} from 'antd';
import {useQuery,useMutation} from '@tanstack/react-query';
import {Link} from 'react-router-dom';
import {ops} from './api';
import {Load,SmallNote,Time,opsKey,useOpsRefresh} from './common';
import {errText} from '../../utils/err';
export const noticeQuery={queryKey:[...opsKey,'notices'],queryFn:ops.notices,staleTime:60000,retry:false} as const;
export default function Notices({compact=false}:{compact?:boolean}){
 const q=useQuery(noticeQuery),refresh=useOpsRefresh(),{message}=App.useApp();
 const mark=useMutation({mutationFn:ops.mark,onSuccess:refresh,onError:e=>message.error(errText(e))});
 const list=(q.data?.items||[]).slice(0,compact?5:100);
 return <Load loading={q.isLoading} error={q.error} retry={()=>void q.refetch()}><Flex vertical gap={10}>
 <Flex justify="space-between" wrap gap={8} align="center"><Typography.Text strong>{q.data?.unread||0} 条未读站内通知</Typography.Text>{!!q.data?.unread&&<Button size="small" onClick={()=>mark.mutate(undefined)}>全部标为已读</Button>}</Flex>
 {!list.length?<Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无事务通知"/>:list.map(n=><Card key={n.id} size="small" styles={{body:{padding:10}}}><Flex justify="space-between" wrap gap={8}><div style={{minWidth:0,flex:'1 1 120px'}}><Typography.Text strong={!n.read_at} style={{overflowWrap:'anywhere'}}>{n.title}</Typography.Text>{n.body&&<div><SmallNote>{n.body}</SmallNote></div>}<SmallNote><Time value={n.created_at}/></SmallNote></div><Flex wrap align="center" gap={4}>{n.location.startsWith('/lab-management')&&<Link to={n.location}>查看事项</Link>}{!n.read_at&&<Button size="small" type="text" onClick={()=>mark.mutate(n.id)}>已读</Button>}</Flex></Flex></Card>)}
 {compact&&<Link to="/lab-management?tab=notices">查看全部站内通知</Link>}
 </Flex></Load>;
}
