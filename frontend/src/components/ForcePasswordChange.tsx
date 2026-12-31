/**
 * 强制改密弹窗（首次登录）。
 *
 * 服务端对「初始口令未改」的账号返回 428（除白名单外的接口全部拦下），
 * 所以这里必须**不可关闭**：不能点遮罩、不能按 ESC、不能点取消。
 * 改完口令后刷新 /api/me，标记消失，弹窗自动退场。
 */
import { useMemo, useState } from 'react';
import { Alert, App, Flex, Form, Input, Modal, Progress, Typography } from 'antd';
import { KeyOutlined, LockOutlined } from '@ant-design/icons';
import { api } from '../services/api';
import { errText } from '../utils/err';

const { Text } = Typography;

interface Props {
  /** 初始口令还没改时为 true。 */
  mustChange: boolean;
  /** 改密成功后调用，用来刷新 /api/me。 */
  onChanged: () => void;
}

function passwordStrength(pwd: string): { percent: number; label: string; color: string } {
  if (!pwd) return { percent: 0, label: '未输入', color: '#94a3b8' };
  let score = 0;
  if (pwd.length >= 10) score += 30;
  else if (pwd.length >= 6) score += 15;
  if (pwd.length >= 14) score += 15;
  if (/[a-z]/.test(pwd) && /[A-Z]/.test(pwd)) score += 20;
  else if (/[a-zA-Z]/.test(pwd)) score += 10;
  if (/\d/.test(pwd)) score += 15;
  if (/[^a-zA-Z0-9]/.test(pwd)) score += 20;
  const percent = Math.min(100, score);
  if (percent < 40) return { percent, label: '较弱', color: '#ef4444' };
  if (percent < 70) return { percent, label: '中等', color: '#f59e0b' };
  if (percent < 90) return { percent, label: '较强', color: '#10b981' };
  return { percent, label: '极强', color: '#16a34a' };
}

export default function ForcePasswordChange({ mustChange, onChanged }: Props) {
  const { message } = App.useApp();
  const [form] = Form.useForm<{ oldPassword: string; newPassword: string; confirm: string }>();
  const [saving, setSaving] = useState(false);
  const [newPwd, setNewPwd] = useState('');

  const strength = useMemo(() => passwordStrength(newPwd), [newPwd]);

  const submit = async () => {
    let values;
    try {
      values = await form.validateFields();
    } catch {
      return;
    }
    if (values.newPassword !== values.confirm) {
      message.error('两次输入的新口令不一致');
      return;
    }
    setSaving(true);
    try {
      await api.changeMyPassword(values.oldPassword, values.newPassword);
      message.success('口令已更新，现在可以正常使用工作台');
      form.resetFields();
      setNewPwd('');
      onChanged();
    } catch (e) {
      message.error(`改密失败：${errText(e)}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={mustChange}
      title={
        <Flex align="center" gap={8}>
          <KeyOutlined style={{ color: 'var(--d509-brand)' }} />
          <span>首次登录 · 请先修改初始口令</span>
        </Flex>
      }
      // 不可关闭：服务端已经用 428 挡住其它接口，这里必须与之一致。
      closable={false}
      mask={{ closable: false }}
      keyboard={false}
      onCancel={() => undefined}
      okText="保存新口令并进入工作台"
      cancelButtonProps={{ style: { display: 'none' } }}
      confirmLoading={saving}
      onOk={() => void submit()}
      width={460}
      destroyOnHidden
    >
      <Flex vertical gap={14} style={{ marginTop: 8 }}>
        <Alert
          type="warning"
          showIcon
          title="初始一次性口令需修改后方可使用工作台"
          description="新口令至少 10 位，建议混合大小写字母、数字与符号，且不能与当前口令相同。"
        />
        <Form form={form} layout="vertical" requiredMark={false} onFinish={() => void submit()}>
          <Form.Item
            name="oldPassword"
            label="当前初始口令"
            rules={[{ required: true, message: '请输入当前口令' }]}
          >
            <Input.Password
              size="large"
              prefix={<LockOutlined style={{ color: 'var(--d509-text-tertiary)' }} />}
              placeholder="请输入管理员发放的初始口令"
              autoComplete="current-password"
            />
          </Form.Item>
          <Form.Item
            name="newPassword"
            label="设置新口令"
            rules={[
              { required: true, message: '请输入新口令' },
              { min: 10, message: '新口令至少 10 位' },
            ]}
            style={{ marginBottom: 8 }}
          >
            <Input.Password
              size="large"
              prefix={<LockOutlined style={{ color: 'var(--d509-text-tertiary)' }} />}
              placeholder="至少 10 位，建议字母 + 数字 + 符号"
              autoComplete="new-password"
              onChange={(e) => setNewPwd(e.target.value)}
            />
          </Form.Item>
          {newPwd ? (
            <Flex align="center" gap={10} style={{ marginBottom: 14 }}>
              <Progress
                percent={strength.percent}
                showInfo={false}
                strokeColor={strength.color}
                size="small"
                style={{ flex: 1, margin: 0 }}
              />
              <Text style={{ fontSize: 12, color: strength.color, minWidth: 52, textAlign: 'right' }}>
                强度：{strength.label}
              </Text>
            </Flex>
          ) : null}
          <Form.Item
            name="confirm"
            label="确认新口令"
            dependencies={['newPassword']}
            rules={[
              { required: true, message: '请再输入一次新口令' },
              ({ getFieldValue }) => ({
                validator: (_rule, value) =>
                  !value || getFieldValue('newPassword') === value
                    ? Promise.resolve()
                    : Promise.reject(new Error('两次输入的口令不一致')),
              }),
            ]}
          >
            <Input.Password
              size="large"
              prefix={<LockOutlined style={{ color: 'var(--d509-text-tertiary)' }} />}
              placeholder="再输入一次新口令"
              autoComplete="new-password"
            />
          </Form.Item>
        </Form>
      </Flex>
    </Modal>
  );
}
