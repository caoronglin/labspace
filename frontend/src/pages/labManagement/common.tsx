import {App,Alert,Button,Drawer,Flex,Form,Input,InputNumber,Select,Switch,Tag,Typography} from 'antd';
import {useMutation,useQuery,useQueryClient} from '@tanstack/react-query';
import {errText} from '../../utils/err';
import {api} from '../../services/api';
import {hub} from '../researchHub/api';
import {Load,Person,Time} from '../researchHub/common';
export {Load,Person,Time};
export const opsKey=['lab-management'] as const;
export const label:Record<string,string>={pending:'待审批',approved:'已批准',rejected:'未批准',cancelled:'已撤回',recorded:'已登记凭证',scheduled:'待维护',completed:'已完成',done:'已完成',open:'待处理',in:'入库',out:'出库',loss:'损耗',adjust:'调整',instrument:'仪器',room:'场地',compute:'计算资源',workstation:'工作站',other:'其他',cleaning:'值日',safety:'安全检查',equipment:'设备事务',onboarding:'入组培训',consumable:'耗材',reagent:'试剂',sample:'样本物料',plasmid:'质粒',strain:'菌株'};
export const labToday=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
export function BadgeState({value}:{value:string}){return <Tag color={['approved','done','completed','recorded'].includes(value)?'green':value==='pending'||value==='scheduled'?'gold':value==='rejected'?'red':undefined}>{label[value]||value}</Tag>;}
export function useManager(){const {data}=useQuery({queryKey:['me'],queryFn:api.me,staleTime:60000});return !!data?.roles?.some(r=>['lab-admin','lab-teacher'].includes(r));}
export function useOpsRefresh(){const qc=useQueryClient();return ()=>void qc.invalidateQueries({queryKey:opsKey});}
export function useMembers(){const {data}=useQuery({queryKey:['people'],queryFn:api.people,staleTime:300000});return (data?.people||[]).map(p=>({label:p.displayName||p.name,value:p.id}));}
export function useProjectOptions(){const {data}=useQuery({queryKey:['research-hub','projects'],queryFn:hub.projects});return (data?.items||[]).filter(p=>p.enabled&&['owner','editor'].includes(p.role)&&p.status!=='archived').map(p=>({label:p.name,value:p.id}));}
export type Option={label:string;value:string};
export type Field={key:string;label:string;mode?:'long'|'number'|'money'|'date'|'datetime'|'select'|'toggle';options?:Option[];required?:boolean;min?:number;max?:number;hint?:string};
export type Values=Record<string,string|number|boolean|undefined>;
export type Dialog={title:string;description?:string;fields:Field[];initial?:Values;submit:(body:Values)=>Promise<unknown>;done?:()=>void};
export function OpsForm({dialog,close}:{dialog:Dialog;close:()=>void}){
 const [form]=Form.useForm<Values>();const refresh=useOpsRefresh(),{message}=App.useApp();
 const run=useMutation({mutationFn:(v:Values)=>dialog.submit(Object.fromEntries(dialog.fields.filter(f=>v[f.key]!==undefined).map(f=>[f.key,f.mode==='datetime'&&v[f.key]?new Date(String(v[f.key])).toISOString():v[f.key]]))),onSuccess:()=>{refresh();message.success('已保存');dialog.done?.();close()},onError:e=>message.error(errText(e))});
 return <Drawer title={dialog.title} size="large" open onClose={close} extra={<Button type="primary" loading={run.isPending} onClick={()=>form.submit()}>确认保存</Button>}>
 <Flex vertical gap={12}>{dialog.description&&<Alert showIcon type="info" title={dialog.description}/>}
 {run.error&&<Alert type="error" title="未保存" description={errText(run.error)}/>}
 <Form form={form} layout="vertical" initialValues={dialog.initial||{}} onFinish={v=>run.mutate(v)}>
 {dialog.fields.map(f=><Form.Item key={f.key} label={f.label} name={f.key} extra={f.hint} valuePropName={f.mode==='toggle'?'checked':'value'} rules={f.required?[{required:true,message:'请填写'+f.label}]:[]}>
 {f.mode==='long'?<Input.TextArea rows={4} maxLength={2000}/>:f.mode==='select'?<Select options={f.options||[]} allowClear={!f.required} showSearch={{optionFilterProp:'label'}}/>:f.mode==='toggle'?<Switch/>:f.mode==='money'||f.mode==='number'?<InputNumber style={{width:'100%'}} min={f.min} max={f.max} precision={f.mode==='money'?2:undefined}/>:<Input type={f.mode==='date'?'date':f.mode==='datetime'?'datetime-local':'text'} maxLength={300}/>}
 </Form.Item>)}
 </Form></Flex></Drawer>
}
export const options=(keys:string[])=>keys.map(value=>({value,label:label[value]||value}));
export const textWrap={overflowWrap:'anywhere' as const,minWidth:0};
export function SmallNote({children}:{children:React.ReactNode}){return <Typography.Text type="secondary" style={{fontSize:12}}>{children}</Typography.Text>;}
