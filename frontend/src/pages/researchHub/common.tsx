import {useState,type ReactNode} from 'react';
import {Alert,Button,Card,Collapse,Descriptions,Flex,Skeleton,Tag,Typography} from 'antd';
import {useQuery,useQueryClient} from '@tanstack/react-query';
import {errText} from '../../utils/err';
import {usePeopleMap,resolveDisplayName} from '../../utils/displayName';
import type {Catalog,Role,Version} from './api';
export const roleLabel:Record<Role,string>={owner:'负责人',editor:'可编辑',reviewer:'审阅员',viewer:'只读'};
export const relationLabel:Record<string,string>={derived_from:'来源于',uses:'使用',measures:'记录对象',fulfills:'完成目标',contains:'包含'};
export function stateLabel(cat:Catalog,state:string){return cat.states[state]||state;}
export const canEdit=(role:Role,status:string)=>['owner','editor'].includes(role)&&status!=='archived';
export const canReview=(role:Role)=>['owner','reviewer'].includes(role);
export const queryBase=['research-hub'] as const;
export function useRefreshHub(){const qc=useQueryClient();return ()=>{void qc.invalidateQueries({queryKey:queryBase});void qc.invalidateQueries({queryKey:['workbench-projects']});void qc.invalidateQueries({queryKey:['labops','entries']});};}
export function Person({id}:{id?:string|null}){const people=usePeopleMap();return <>{id?resolveDisplayName(id,people):'未指派'}</>;}
export function Failure({error,retry}:{error:unknown;retry:()=>void}){return <Alert type="error" showIcon title="暂时无法加载" description={errText(error)} action={<Button onClick={retry}>重试</Button>}/>;}
export function Load({loading,error,retry,children}:{loading:boolean;error:unknown;retry:()=>void;children:ReactNode}){return error?<Failure error={error} retry={retry}/>:loading?<Card><Skeleton active/></Card>:<>{children}</>;}
export function StateTag({catalog,state}:{catalog:Catalog;state:string}){const color=['done','ready','stored','approved','published','accepted','received'].includes(state)?'green':state==='archived'?'default':state==='submitted'?'gold':'blue';return <Tag color={color}>{stateLabel(catalog,state)}</Tag>;}
export function Time({value}:{value?:string}){return <>{value?new Date(value).toLocaleString('zh-CN',{hour12:false}):'—'}</>;}
export function History({cache,fetch}:{cache:string[];fetch:(before?:number)=>Promise<{items:Version[]}>}){
 const [before,setBefore]=useState<number|undefined>(undefined);
 const history=useQuery({queryKey:[...queryBase,...cache,'history',before??'newest'],queryFn:()=>fetch(before)});
 const data=history.data?.items||[];
 return <Load loading={history.isLoading} error={history.error} retry={()=>void history.refetch()}>
 <Flex vertical gap={8}>
 {data.length?<Collapse size="small" items={data.map(v=>({key:String(v.revision),label:<Flex align="center" wrap gap={8}><Tag>v{v.revision}</Tag><Person id={v.actor}/><Typography.Text type="secondary"><Time value={v.changed_at}/></Typography.Text></Flex>,children:<Flex vertical gap={6}>
 <Typography.Text type="secondary">{v.action.startsWith('state:')?'状态流转':v.action.startsWith('eln_state:')?'记录审阅':v.action.includes('link')?'关联变更':'版本快照'}</Typography.Text>
 <Descriptions size="small" column={1} items={Object.entries(v.snapshot).filter(([k])=>['title','status','state','payload','content','links','files','tags','research_revision','objects','seeds','transition_note'].includes(k)).map(([k,val])=>({key:k,label:({title:'名称',status:'状态',state:'状态',payload:'字段',content:'内容',links:'关联',files:'文件引用',tags:'标签',research_revision:'版本',objects:'研究对象',seeds:'种质引用',transition_note:'流转意见'} as Record<string,string>)[k],children:typeof val==='string'?val:<pre style={{whiteSpace:'pre-wrap',wordBreak:'break-all',margin:0,fontSize:12}}>{JSON.stringify(val,null,2)}</pre>}))}/>
 </Flex>}))}/>:<Typography.Text type="secondary">没有更早的版本。</Typography.Text>}
 <Flex gap={8}>{before&&<Button onClick={()=>setBefore(undefined)}>返回最新</Button>}{data.length===30&&<Button onClick={()=>setBefore(data.at(-1)!.revision)}>更早历史</Button>}</Flex>
 </Flex></Load>
}
