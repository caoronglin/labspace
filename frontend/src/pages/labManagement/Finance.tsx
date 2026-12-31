import {useState} from 'react';
import {Alert,Button,Card,Empty,Flex,Row,Col,Progress,Segmented,Tag,Typography} from 'antd';
import {useQuery} from '@tanstack/react-query';
import {useAuth} from '../../app/AuthContext';
import {ops} from './api';
import {BadgeState,Load,OpsForm,Person,SmallNote,labToday,opsKey,useProjectOptions,type Dialog} from './common';
const yuan=(n:number|undefined)=>Number(n||0).toLocaleString('zh-CN',{style:'currency',currency:'CNY',minimumFractionDigits:2});
export default function Finance(){
 const [tab,setTab]=useState('requests'),[form,setForm]=useState<Dialog|null>(null);const {me}=useAuth(),projects=useProjectOptions();
 const budgets=useQuery({queryKey:[...opsKey,'budgets'],queryFn:ops.budgets}),requests=useQuery({queryKey:[...opsKey,'purchases'],queryFn:ops.procurements});
 const manage=!!budgets.data?.canManage,accounts=budgets.data?.items||[];
 function createPurchase(){setForm({title:'登记采购/报销申请',description:'这里只登记申请、审批和凭证，不下单、不支付、不提交外部报销。',initial:{request_type:'purchase'},fields:[{key:'request_type',label:'申请类别',mode:'select',required:true,options:[{value:'purchase',label:'采购申请'},{value:'reimbursement',label:'报销申请'}]},{key:'budget_id',label:'经费账户',mode:'select',required:true,options:accounts.filter(a=>a.active).map(a=>({value:a.id,label:a.name+' · '+a.fiscal_year}))},{key:'title',label:'采购事由',required:true},{key:'amount',label:'预计金额（人民币元）',mode:'money',min:0.01,required:true},{key:'purpose',label:'详细用途',mode:'long',required:true},{key:'due_date',label:'需用日期',mode:'date'}],submit:ops.procure});}
 return <Load loading={budgets.isLoading||requests.isLoading} error={budgets.error||requests.error} retry={()=>{void budgets.refetch();void requests.refetch()}}>
 <Flex vertical gap={12}><Alert showIcon type="info" title="经费管理是内部记录与审批" description="没有自动付款或对外采购；批准后的金额计入承诺费用，实际付款凭证由管理员核对后登记。"/>
 <Flex wrap align="center" justify="space-between" gap={8}><Segmented value={tab} onChange={v=>setTab(String(v))} options={[{value:'requests',label:'采购与报销'},{value:'budgets',label:'经费账户'}]}/><Button type="primary" disabled={!accounts.some(a=>a.active)} onClick={createPurchase}>发起采购/报销申请</Button></Flex>
 {tab==='budgets'?<>
 {manage&&<Button onClick={()=>setForm({title:'建立经费账户',fields:[{key:'name',label:'账户名称',required:true},{key:'ceiling',label:'年度预算（元）',mode:'money',min:0,required:true},{key:'fiscal_year',label:'年度',mode:'number',min:2000,max:2200,required:true},{key:'project_id',label:'限定课题（空为实验室公共账户）',mode:'select',options:projects}],initial:{fiscal_year:Number(labToday().slice(0,4))},submit:v=>ops.budget(v)})}>新增账户</Button>}
 {accounts.length?accounts.map(a=><Card key={a.id} size="small"><Flex vertical gap={10}><Flex wrap justify="space-between" align="center"><Typography.Text strong>{a.name} · {a.fiscal_year}</Typography.Text><Tag>{a.active?'启用':'停用'}</Tag></Flex>{manage&&<><Row gutter={[8,8]}>{[['预算',a.ceiling],['已承诺',a.committed],['已登记',a.recorded],['可用',Number(a.ceiling||0)-Number(a.committed||0)]].map(([name,v])=><Col xs={12} md={6} key={String(name)}><SmallNote>{name}</SmallNote><div><Typography.Text strong>{budgets.isFetching?'核对中…':yuan(Number(v))}</Typography.Text></div></Col>)}</Row><Progress percent={a.ceiling?Math.min(100,Math.round(Number(a.committed||0)*100/Number(a.ceiling))):0}/><Button onClick={()=>setForm({title:'调整经费账户',description:'不能把额度降至已承诺/入账金额之下。',fields:[{key:'name',label:'账户名称',required:true},{key:'ceiling',label:'预算金额（元）',mode:'money',min:0,required:true},{key:'active',label:'允许新申请',mode:'toggle'}],initial:{name:a.name,ceiling:a.ceiling||0,active:a.active},submit:v=>ops.budget(v,a.id)})}>调整额度或状态</Button></>}</Flex></Card>):<Empty description="暂无可用经费账户"/>}
 </>:<>
 {(requests.data?.items||[]).length?requests.data!.items.map(r=><Card key={r.id} size="small"><Flex vertical gap={8}><Flex justify="space-between" wrap gap={8}><Typography.Text strong>{r.title}</Typography.Text><Flex gap={4}><Tag>{r.request_type==='reimbursement'?'报销':'采购'}</Tag><BadgeState value={r.state}/></Flex></Flex><Typography.Text strong>{yuan(Number(r.amount))}</Typography.Text><SmallNote>{r.budget_name} · <Person id={r.owner}/> {r.due_date?' · 需用 '+r.due_date:''}</SmallNote><Typography.Text style={{overflowWrap:'anywhere'}}>{r.purpose}</Typography.Text>{r.feedback&&<SmallNote>{r.feedback}</SmallNote>}{r.invoice_ref&&<SmallNote>账目凭证：{r.invoice_ref}</SmallNote>}
 <Flex gap={8} wrap>{r.state==='pending'&&manage&&r.owner!==me?.id&&<>{['approved','rejected'].map(s=><Button key={s} size="small" type={s==='approved'?'primary':'default'} onClick={()=>setForm({title:s==='approved'?'批准采购预算':'退回采购申请',description:s==='approved'?'批准将占用相应预算额度，不产生任何外部订单。':undefined,fields:[{key:'feedback',label:'审批意见',mode:'long',required:s==='rejected'}],submit:v=>ops.purchaseState(r.id,{...v,state:s})})}>{s==='approved'?'批准':'退回'}</Button>)}</>}
 {r.state==='approved'&&manage&&<Button size="small" type="primary" onClick={()=>setForm({title:'登记实际凭证',fields:[{key:'invoice_ref',label:'账目或凭证编号',required:true},{key:'feedback',label:'核对说明',mode:'long'}],submit:v=>ops.purchaseState(r.id,{...v,state:'recorded'})})}>登记凭证</Button>}
 {(r.state==='pending'&&(manage||r.owner===me?.id)||r.state==='approved'&&manage)&&<Button size="small" danger onClick={()=>setForm({title:'撤回申请',fields:[{key:'feedback',label:'取消原因',mode:'long',required:true}],submit:v=>ops.purchaseState(r.id,{...v,state:'cancelled'})})}>撤回</Button>}</Flex>
 </Flex></Card>):<Empty description="暂无采购申请"/>}
 </>}
 {form&&<OpsForm dialog={form} close={()=>setForm(null)}/>}
 </Flex></Load>;
}
