import {useState} from 'react';
import {Alert,App,Button,Card,Flex,Form,Input,InputNumber,Modal,Progress,Select,Tag,Typography,type FormInstance} from 'antd';
import {useMutation,useQuery} from '@tanstack/react-query';
import dayjs from 'dayjs';
import {errText} from '../../utils/err';
import {hub,type Item,type Catalog,type Project,type WorkflowStep} from './api';
import {Load,StateTag,canEdit,queryBase,useRefreshHub} from './common';

/** Ordered dependencies are intentionally limited to earlier steps at creation.
 * Deletion renumbers the remaining labels with explicit confirmation.
 */
export function WorkflowFields({form}:{form:FormInstance}){
 const {modal}=App.useApp();
 return <Form.List name={['payload','steps']} rules={[{validator:async(_,rows)=>{if(!rows?.length)throw new Error('至少保留一步')}}]}>
 {(list,{add,remove},meta)=><Flex vertical gap={10}>
  {list.map((field,index)=><Card key={field.key} size="small" title={'步骤 '+(index+1)} extra={list.length>1?<Button size="small" danger onClick={()=>modal.confirm({title:'移除步骤及依赖引用？',content:'后续步骤会重新编号，并移除此步骤的依赖引用。请核对新的步骤关系。',onOk:()=>{const all=(form.getFieldValue(['payload','steps'])||[]) as WorkflowStep[];const updated=all.filter((_,i)=>i!==index).map(s=>({...s,depends_on:(s.depends_on||[]).filter(n=>n!==index+1).map(n=>n>index+1?n-1:n)}));remove(index);form.setFieldValue(['payload','steps'],updated)}})}>删除步骤</Button>:null}>
   <Form.Item name={[field.name,'title']} label="步骤名称" rules={[{required:true,max:160}]}><Input maxLength={160}/></Form.Item>
   <Form.Item name={[field.name,'criterion']} label="验收条件" rules={[{required:true,max:3000}]}><Input.TextArea rows={2} maxLength={3000}/></Form.Item>
   <Form.Item name={[field.name,'due_after']} label="运行后第几天完成（选填）"><InputNumber min={0} max={3650} precision={0} style={{width:'100%'}}/></Form.Item>
   {index>0&&<Form.Item name={[field.name,'depends_on']} label="前置步骤"><Select mode="multiple" placeholder="无则允许独立完成" options={Array.from({length:index},(_,i)=>({value:i+1,label:'步骤 '+(i+1)}))}/></Form.Item>}
  </Card>)}
  <Form.ErrorList errors={meta.errors}/><Button block disabled={list.length>=25} onClick={()=>add({title:'',criterion:'',depends_on:[]})}>添加执行步骤</Button>
 </Flex>}
 </Form.List>
}
export function StepsView({steps}:{steps:WorkflowStep[]}){
 return <Flex vertical gap={8}>{steps.map((s,i)=><div key={i} style={{borderBottom:'1px solid var(--ant-color-border-secondary,#e5e7eb)',paddingBottom:8,overflowWrap:'anywhere'}}><Typography.Text strong>{i+1}. {s.title}</Typography.Text><Typography.Paragraph style={{margin:'3px 0',whiteSpace:'pre-wrap'}}>{s.criterion}</Typography.Paragraph><Flex gap={4} wrap>{s.depends_on?.map(n=><Tag key={n}>前置 {n}</Tag>)}{s.due_after!=null&&<Tag>第 {s.due_after} 天</Tag>}</Flex></div>)}</Flex>
}
export default function WorkflowPanel({project,entry,catalog,follow}:{project:Project;entry:Item;catalog:Catalog;follow:(id:string)=>void}){
 const [form]=Form.useForm<{title:string;started_on:string}>(),[open,setOpen]=useState(false),[key,setKey]=useState(''),refresh=useRefreshHub(),{message}=App.useApp();
 const runs=useQuery({queryKey:[...queryBase,project.id,'workflowRuns',entry.id],queryFn:()=>hub.runs(project.id,entry.id)});
 const create=useMutation({mutationFn:(v:{title:string;started_on:string})=>hub.run(project.id,entry.id,{...v,run_key:key,revision:entry.revision}),onSuccess:()=>{refresh();setOpen(false);message.success('已生成本课题行动项')},onError:e=>message.error(errText(e))});
 return <Card size="small" title="工作流运行记录" extra={entry.state==='ready'&&canEdit(project.role,project.status)?<Button type="primary" size="small" onClick={()=>{form.resetFields();setKey(Array.from(crypto.getRandomValues(new Uint8Array(16)),v=>v.toString(16).padStart(2,"0")).join(""));setOpen(true)}}>运行模板</Button>:null}>
 <Flex vertical gap={10}><Typography.Text type="secondary">生成实际课题行动项与依赖；不执行脚本或远程命令。前置步骤未完成，不能开始后续步骤。</Typography.Text>
 <Load loading={runs.isLoading} error={runs.error} retry={()=>void runs.refetch()}>{runs.data?.items?.length?runs.data.items.map(r=>{const complete=r.steps.filter(s=>s.state==='done').length;return <Card key={r.id} size="small"><Flex vertical gap={7}><Flex align="center" wrap gap={8}><Typography.Text strong>{r.title}</Typography.Text><Tag>模板 v{r.template_revision}</Tag><Tag>{r.started_on}</Tag></Flex><Progress size="small" percent={Math.round(100*complete/Math.max(1,r.steps.length))}/>{r.steps.map(s=><Flex gap={6} wrap align="center" justify="space-between" key={s.id}><Button type="link" style={{padding:0,whiteSpace:'normal',height:'auto',textAlign:'left'}} onClick={()=>follow(s.id)}>{s.step_no}. {s.title}</Button><Flex gap={4} wrap><StateTag catalog={catalog} state={s.state}/>{s.prerequisites.length>0&&<Tag>需 {s.prerequisites.join('、')}</Tag>}</Flex></Flex>)}</Flex></Card>}):<Typography.Text type="secondary">尚未从此模板生成运行</Typography.Text>}</Load></Flex>
 <Modal title="按此版本生成工作流行动" open={open} onCancel={()=>setOpen(false)} onOk={()=>form.submit()} confirmLoading={create.isPending} destroyOnHidden><Alert showIcon type="info" title="只新增本课题行动项，不会执行工具、发送外部消息或改变已有记录。" style={{marginBottom:12}}/><Form form={form} layout="vertical" initialValues={{title:entry.title,started_on:dayjs().format('YYYY-MM-DD')}} onFinish={v=>create.mutate(v)}><Form.Item name="title" label="运行名称" rules={[{required:true,max:160}]}><Input maxLength={160}/></Form.Item><Form.Item name="started_on" label="开始日期" rules={[{required:true}]}><Input type="date"/></Form.Item></Form>{create.error&&<Alert type="warning" title={errText(create.error)}/>}</Modal>
 </Card>
}
