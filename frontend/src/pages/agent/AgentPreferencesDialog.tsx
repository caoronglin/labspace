import {useMutation,useQuery} from '@tanstack/react-query';
import {Alert,App,Button,Flex,Form,Input,Modal,Skeleton,Typography} from 'antd';
import {api} from '../../services/api';
import {errText} from '../../utils/err';

export default function AgentPreferencesDialog({onClose}:{onClose:()=>void}){
  const {message}=App.useApp();
  const query=useQuery({queryKey:['agent','preferences'],queryFn:api.agentPreferences,retry:false});
  const save=useMutation({mutationFn:api.agentPreferencesUpdate,onSuccess:()=>{void query.refetch();message.success('已保存个人助手设置');onClose()},onError:e=>message.error(errText(e))});
  return <Modal open title="个性化科研助手" width={620} onCancel={onClose} footer={null}>
    <Flex vertical gap={16}>
      <Alert type="info" showIcon title="仅修改本人的 AgentScope 原生助手" description="你可以设定助手名称、工作习惯和科研背景。设置会用于后续对话，不会改变其他成员的助手、额度或工具权限。"/>
      {query.isLoading?<Skeleton active/>:query.isError?<Alert type="error" showIcon title="读取助手配置失败" description={errText(query.error)} action={<Button onClick={()=>void query.refetch()}>重试</Button>}/>:query.data&&
        <Form layout="vertical" initialValues={query.data} onFinish={values=>save.mutate(values)}>
          <Form.Item label="助手名称" name="name" rules={[{required:true,whitespace:true,message:'请填写助手名称'}]}><Input maxLength={80} showCount/></Form.Item>
          <Form.Item label="系统提示词" name="system_prompt"><Input.TextArea rows={8} maxLength={12000} showCount placeholder="例如：你是植物遗传学科研助手，回答注明数据来源，先说明实验依据和假设。"/></Form.Item>
          <Typography.Paragraph type="secondary">提示词不会授予额外文件权限，不包含终端或执行任意代码的能力。请勿填写 API 密钥、密码等秘密。</Typography.Paragraph>
          <Flex justify="end" gap={8} wrap><Button onClick={onClose}>取消</Button><Button type="primary" htmlType="submit" loading={save.isPending}>保存设置</Button></Flex>
        </Form>}
    </Flex>
  </Modal>
}
