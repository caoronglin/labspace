import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Flex, Form, Input, Tag, Tooltip, Typography } from 'antd';
import {
  BulbOutlined,
  LockOutlined,
  LoginOutlined,
  UserOutlined,
} from '@ant-design/icons';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../app/AuthContext';
import { useThemeMode } from '../theme/ThemeContext';
import { LabSpaceBrandIcon } from '../components/BrandIcons';

/** 登录后只允许回到同源站内路径，避免开放重定向。 */
function safeBack(raw: string): string {
  const value = (raw || '').trim();
  if (!value || value.startsWith('//') || /[\\\n\r]/.test(value)) return '/';
  return value.startsWith('/') ? value.slice(0, 4096) : '/';
}

/**
 * 门户登录页：只保留居中的统一账号登录卡片（明暗与自定义主色自适应）。
 *
 * 身份认证收口于门户自身：账号口令由后端 bcrypt 校验，会话为门户自签 JWT，
 * 生信实训与下游工具通过门户 OIDC Provider 单点登录。
 */
export default function Login() {
  const { me, loading } = useAuth();
  const { resolved, setMode } = useThemeMode();
  const [params] = useSearchParams();
  const back = safeBack(params.get('back') ?? '');
  const error = params.get('error') ?? '';
  const navigated = useRef(false);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [health, setHealth] = useState<{ ok: boolean; version?: string } | null>(null);

  useEffect(() => {
    if (loading || !me?.authenticated || navigated.current) return;
    navigated.current = true;
    window.location.assign(back);
  }, [back, loading, me]);

  useEffect(() => {
    let active = true;
    fetch('/api/health')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (active && d?.status === 'ok') {
          setHealth({ ok: true, version: typeof d.version === 'string' ? d.version : undefined });
        }
      })
      .catch(() => {
        if (active) setHealth({ ok: false });
      });
    return () => {
      active = false;
    };
  }, []);

  const submitPassword = async () => {
    if (!username.trim() || !password) {
      setFormError('请输入账号与口令');
      return;
    }
    setSubmitting(true);
    setFormError('');
    try {
      const res = await fetch('/api/auth/login-direct', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: username.trim(), password }),
      });
      if (!res.ok) {
        let detail = '登录失败，请检查账号或口令';
        try {
          const data = (await res.json()) as { detail?: unknown };
          if (data.detail) detail = String(data.detail);
        } catch {
          /* 非 JSON 错误响应，沿用通用文案 */
        }
        setFormError(detail);
        return;
      }
      window.location.assign(back);
    } catch {
      setFormError('网络异常，请稍后再试');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="d509-auth-shell d509-auth-shell--centered">
      <div className="d509-auth-topbar">
        <Flex align="center" gap={10}>
          <LabSpaceBrandIcon size={30} />
          <Typography.Text strong style={{ fontSize: 14.5, letterSpacing: '-0.2px', whiteSpace: 'nowrap' }}>
            D509 实验室工作台
          </Typography.Text>
          {health?.version ? (
            <Tag variant="filled" className="d509-hide-mobile" style={{ margin: 0, fontSize: 11 }}>
              v{health.version}
            </Tag>
          ) : null}
        </Flex>
        <Tooltip title={resolved === 'dark' ? '切换浅色外观' : '切换深色外观'}>
          <Button
            type="text"
            icon={<BulbOutlined />}
            onClick={() => setMode(resolved === 'dark' ? 'light' : 'dark')}
          >
            {resolved === 'dark' ? '浅色模式' : '深色模式'}
          </Button>
        </Tooltip>
      </div>

      <div className="d509-auth-center">
        <section className="d509-auth-card" aria-label="账号登录" style={{ width: '100%', maxWidth: 430 }}>
          <Flex vertical gap={6} style={{ marginBottom: 22 }}>
            <Flex align="center" gap={10}>
              <LabSpaceBrandIcon size={36} />
              <Typography.Text strong style={{ fontSize: 15 }}>
                D509 实验室工作台
              </Typography.Text>
            </Flex>
            <Typography.Title level={2} style={{ margin: 0, fontSize: 22, lineHeight: 1.3 }}>
              欢迎回来
            </Typography.Title>
          </Flex>

          {error ? (
            <Alert
              type="error"
              showIcon
              title="登录未完成"
              description={
                <Typography.Text>{error}</Typography.Text>
              }
              style={{ marginBottom: 16 }}
            />
          ) : null}

          {back !== '/' ? (
            <Alert
              type="info"
              showIcon
              title="登录后自动返回目标页面"
              description={<Typography.Text code style={{ fontSize: 12 }}>{back}</Typography.Text>}
              style={{ marginBottom: 16 }}
            />
          ) : null}

          <Form layout="vertical" requiredMark={false} onFinish={() => void submitPassword()}>
            <Form.Item label="实验室账号" style={{ marginBottom: 14 }}>
              <Input
                id="username"
                size="large"
                allowClear
                autoFocus
                autoComplete="username"
                prefix={<UserOutlined style={{ color: 'var(--d509-text-tertiary)' }} />}
                placeholder="例如 student01 或姓名拼音"
                value={username}
                onChange={(e) => {
                  setUsername(e.target.value);
                  if (formError) setFormError('');
                }}
              />
            </Form.Item>

            <Form.Item label="登录口令" style={{ marginBottom: formError ? 10 : 18 }}>
              <Input.Password
                id="password"
                size="large"
                autoComplete="current-password"
                prefix={<LockOutlined style={{ color: 'var(--d509-text-tertiary)' }} />}
                placeholder="请输入登录口令"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (formError) setFormError('');
                }}
              />
            </Form.Item>

            {formError ? (
              <Alert
                type="error"
                showIcon
                title={formError}
                style={{ marginBottom: 16 }}
              />
            ) : null}

            <Button
              type="primary"
              htmlType="submit"
              block
              size="large"
              icon={<LoginOutlined />}
              loading={submitting}
              style={{ height: 44, fontWeight: 600 }}
            >
              登录工作台
            </Button>
          </Form>

          <Flex
            align="center"
            justify="space-between"
            wrap
            gap={8}
            style={{
              marginTop: 22,
              paddingTop: 16,
              borderTop: '1px solid var(--d509-border-soft)',
            }}
          >
            <Flex align="center" gap={6}>
              <span
                className={
                  health === null
                    ? 'd509-dot d509-dot-unknown'
                    : health.ok
                      ? 'd509-dot d509-dot-up d509-pulse'
                      : 'd509-dot d509-dot-down'
                }
              />
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                {health === null
                  ? '正在检测门户状态…'
                  : health.ok
                    ? '内网服务运行正常'
                    : '门户健康探针暂不可达'}
              </Typography.Text>
            </Flex>
          </Flex>
          <Flex align="center" justify="center" gap={16} style={{ marginTop: 12 }}>
            <Typography.Link href="/" style={{ fontSize: 12 }}>
              回到首页
            </Typography.Link>
            <Typography.Link href="/start" style={{ fontSize: 12 }}>
              服务状态
            </Typography.Link>
          </Flex>
        </section>
      </div>
    </div>
  );
}
