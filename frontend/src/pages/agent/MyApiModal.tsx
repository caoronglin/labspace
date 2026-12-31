import { useMemo, useState } from 'react';
import {
  Alert,
  App,
  Button,
  Card,
  Checkbox,
  Empty,
  Flex,
  Form,
  Input,
  Modal,
  Popconfirm,
  Space,
  Tag,
  Typography,
} from 'antd';
import {
  ApiOutlined,
  CheckCircleOutlined,
  DeleteOutlined,
  EditOutlined,
  PlusOutlined,
  ReloadOutlined,
} from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type AgentMyApi } from '../../services/api';

interface MyApiForm {
  label: string;
  base_url: string;
  api_key: string;
  model: string;
  clear_api_key?: boolean;
}

export default function MyApiModal({
  open,
  onClose,
  onPick,
}: {
  open: boolean;
  onClose: () => void;
  onPick?: (modelId: string) => void;
}) {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [form] = Form.useForm<MyApiForm>();
  const clearKey=Form.useWatch("clear_api_key",form);
  const [editing, setEditing] = useState<AgentMyApi | null>(null);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<{ id: string; ok: boolean; detail: string } | null>(null);

  const listQ = useQuery({
    queryKey: ['agent-my-apis'],
    queryFn: api.agentMyApis,
    enabled: open,
  });
  const items = listQ.data?.items ?? [];

  const refresh = () => void qc.invalidateQueries({ queryKey: ['agent-my-apis'], exact: false });
  const refreshModels = () => void qc.invalidateQueries({ queryKey: ['agent-models'], exact: false });

  const saveMut = useMutation({
    mutationFn: (values: MyApiForm) =>
      editing
        ? api.agentMyApiUpdate(editing.id, values)
        : api.agentMyApiCreate(values),
    onSuccess: () => {
      message.success(editing ? '已更新自建 API' : '已添加自建 API，可在模型列表中选择');
      form.resetFields();
      setEditing(null);
      refresh();
      refreshModels();
    },
    onError: (err: Error) => message.error(err.message),
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => api.agentMyApiDelete(id),
    onSuccess: () => {
      message.success('已删除自建 API');
      refresh();
      refreshModels();
    },
    onError: (err: Error) => message.error(err.message),
  });

  const testMut = useMutation({
    mutationFn: (id: string) => api.agentMyApiTest(id),
    onSuccess: (res, id) => {
      setTestResult({
        id,
        ok: res.ok,
        detail: res.reply ? `${res.reply}（${res.elapsed}s）` : `连通正常（${res.elapsed}s）`,
      });
    },
    onError: (err: Error, id) => setTestResult({ id, ok: false, detail: err.message }),
  });

  const openEdit = (item: AgentMyApi) => {
    setEditing(item);
    form.setFieldsValue({
      label: item.label,
      base_url: item.base_url,
      api_key: '',
      model: item.model,
      clear_api_key: false,
    });
  };

  const close = () => {
    setEditing(null);
    form.resetFields();
    setTestResult(null);
    onClose();
  };

  const hint = useMemo(
    () =>
      '接入 OpenAI Chat Completions 兼容接口。密钥按账号加密，不回显；平台中转限制网络目标和调用量。公网须使用 HTTPS，内网模型由管理员允许具体服务地址。',
    [],
  );

  return (
    <Modal
      open={open}
      onCancel={close}
      footer={<Button type="primary" onClick={close}>完成</Button>}
      width={720}
      destroyOnHidden
      title={
        <Space size={8}>
          <ApiOutlined style={{ color: 'var(--ant-color-primary)' }} />
          <span>添加我的模型 API</span>
        </Space>
      }
    >
      <Flex vertical gap={14} style={{ marginTop: 12 }}>
        <Alert type="info" showIcon title={hint} />
        <Alert type="warning" showIcon title="自建模型会将本轮对话及所用工具 / 知识上下文发送至你指定的服务" description="请确认服务的隐私政策及保密要求；自建 API 不经过平台 Magpie 脱敏路由。测试只发送标准连通性问题。"/>

        <Card size="small" title={editing ? `编辑：${editing.label || editing.model}` : '新增 API'}>
          <Form
            form={form}
            layout="vertical"
            initialValues={{ label: '', base_url: '', api_key: '', model: '', clear_api_key:false }}
            onFinish={(values) => saveMut.mutate(values)}
          >
            <Flex gap={12} wrap>
              <Form.Item
                name="label"
                label="显示名称"
                style={{ flex: '1 1 180px' }}
              >
                <Input placeholder="例如：我的 DeepSeek / 本地 Ollama" maxLength={80} />
              </Form.Item>
              <Form.Item
                name="model"
                label="模型名称"
                rules={[{ required: true, message: '请输入模型名称' }]}
                style={{ flex: '1 1 180px' }}
              >
                <Input placeholder="例如：deepseek-chat / qwen2.5:14b" maxLength={160} />
              </Form.Item>
            </Flex>
            <Form.Item
              name="base_url"
              label="接口地址（Base URL）"
              rules={[
                { required: true, message: '请输入接口地址' },
                { pattern: /^https?:\/\//, message: '需以 http:// 或 https:// 开头' },
              ]}
            >
              <Input placeholder="https://api.example.com/v1" maxLength={500} />
            </Form.Item>
            <Form.Item
              name="api_key"
              label={editing ? 'API Key（留空表示保持原密钥）' : 'API Key（公开/本地服务可留空）'}
            >
              <Input.Password
                placeholder={editing?.api_key_set ? '已设置，留空不修改' : 'sk-…'}
                autoComplete="new-password" maxLength={4096} disabled={Boolean(clearKey)}
              />
            </Form.Item>
            {editing?.api_key_set&&<Form.Item name="clear_api_key" valuePropName="checked"><Checkbox>明确清除已保存的密钥</Checkbox></Form.Item>}
            {editing?.api_key_set&&<Typography.Paragraph type="secondary">修改接口地址须重新输入密钥，或明确清除旧密钥，防止把旧密钥发送给其他服务。</Typography.Paragraph>}
            <Flex justify="flex-end" gap={8}>
              {editing ? (
                <Button onClick={() => { setEditing(null); form.resetFields(); }}>取消编辑</Button>
              ) : null}
              <Button
                type="primary"
                htmlType="submit"
                icon={editing ? <CheckCircleOutlined /> : <PlusOutlined />}
                loading={saveMut.isPending}
              >
                {editing ? '保存修改' : '添加 API'}
              </Button>
            </Flex>
          </Form>
        </Card>

        <Card
          size="small"
          title={`已添加的 API（${items.length}）`}
          extra={
            <Button size="small" icon={<ReloadOutlined />} onClick={refresh} loading={listQ.isFetching}>
              刷新
            </Button>
          }
        >
          {listQ.isError?<Alert type="error" showIcon title="读取模型配置失败" description={(listQ.error as Error).message}/>:items.length === 0 ? (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="还没有添加自建 API" />
          ) : (
            <Flex vertical gap={8}>
              {items.map((item) => (
                <div key={item.id} className="d509-my-api-item">
                  <Flex justify="space-between" align="flex-start" gap={10} wrap>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <Space size={6} wrap>
                        <Typography.Text strong>{item.label || '自建 API'}</Typography.Text>
                        <Tag color="blue">{item.model}</Tag>
                        {item.api_key_set ? <Tag color="green">密钥已设置</Tag> : <Tag>无密钥</Tag>}
                      </Space>
                      <div className="d509-my-api-url" style={{overflowWrap:"anywhere"}}>{item.base_url}</div>
                      {testResult?.id === item.id ? (
                        <Typography.Text
                          type={testResult.ok ? 'success' : 'danger'}
                          style={{ fontSize: 12 }}
                        >
                          {testResult.ok ? '连通正常：' : '测试失败：'}
                          {testResult.detail}
                        </Typography.Text>
                      ) : null}
                    </div>
                    <Space size={4} wrap>
                      {onPick ? (
                        <Button
                          size="small"
                          type="primary"
                          ghost
                          onClick={() => {
                            onPick(item.model_id);
                            close();
                          }}
                        >
                          使用
                        </Button>
                      ) : null}
                      <Button
                        size="small"
                        loading={testMut.isPending && testingId === item.id}
                        onClick={() => {
                          setTestingId(item.id);
                          testMut.mutate(item.id);
                        }}
                      >
                        测试
                      </Button>
                      <Button size="small" icon={<EditOutlined />} onClick={() => openEdit(item)}>
                        编辑
                      </Button>
                      <Popconfirm
                        title="删除这个 API？"
                        description="仅删除你的配置，不影响已有对话历史。"
                        okText="删除"
                        cancelText="取消"
                        okButtonProps={{ danger: true }}
                        onConfirm={() => deleteMut.mutate(item.id)}
                      >
                        <Button size="small" danger icon={<DeleteOutlined />} />
                      </Popconfirm>
                    </Space>
                  </Flex>
                </div>
              ))}
            </Flex>
          )}
        </Card>
      </Flex>
    </Modal>
  );
}
