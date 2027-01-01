import { Alert, App, Button, Card, Flex, Switch, Typography } from 'antd';
import {useMutation,useQueryClient} from '@tanstack/react-query';
import {useAuth} from '../../app/AuthContext';
import {api} from '../../services/api';
export default function FeatureSettings(){
 const {me,labOperationsEnabled,featureLoading,featureError}=useAuth(),qc=useQueryClient(),{message,modal}=App.useApp();
 const key=['platform-features',me?.id];
 const update=useMutation({mutationFn:api.updateLabOperations,
    onSuccess:data=>{qc.setQueryData(key,data);void qc.invalidateQueries({queryKey:['lab-management']});message.success(data.labOperations?'实验室运营已启用':'实验室运营已暂停');},
    onError:error=>message.error(error instanceof Error?error.message:'未能保存设置')
 });
 function change(enabled:boolean){
   if(enabled){update.mutate(enabled);return;}
   modal.confirm({title:'暂停实验室运营？',content:'所有账户将无法继续预约、登记库存、审批或查看运营记录。历史数据不会删除。',okText:'暂停运营',cancelText:'保留启用',centered:true,onOk:()=>update.mutateAsync(false)});
 }
 return <Card size="small" title="功能开关"><Flex align="center" gap={16} wrap>
   <div style={{flex:1,minWidth:180}}><Typography.Text strong>实验室运营</Typography.Text><Typography.Paragraph type="secondary" style={{margin:'4px 0 0'}}>预约、物资、经费、排班和运营通知。暂停时保留所有历史，不影响个人工作台、科研课题和独立的多维表格。</Typography.Paragraph></div>
   <Switch aria-label="实验室运营" checked={labOperationsEnabled} onChange={change} loading={featureLoading||update.isPending} disabled={featureError}/>
 </Flex>{featureError&&<Alert style={{marginTop:12}} type="error" showIcon title="未读取到开关状态" action={<Button onClick={()=>void qc.invalidateQueries({queryKey:key})}>重试</Button>}/>}</Card>;
}
