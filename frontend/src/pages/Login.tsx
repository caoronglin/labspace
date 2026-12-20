import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Flex, Form, Input, Tag, Tooltip, Typography } from 'antd';
import {
  BulbOutlined,
  ExperimentOutlined,
  FileTextOutlined,
  LockOutlined,
  LoginOutlined,
  RobotOutlined,
  SafetyCertificateOutlined,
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

const HIGHLIGHTS = [
  {
    icon: <ExperimentOutlined />,
    title: '23 项零 JVM 生信引擎',
    desc: 'Golang 并发加速 · 质粒 / 测序 / 共线性',
  },
  {
    icon: <SafetyCertificateOutlined />,
    title: 'SHA-256 去重与加密存储',
    desc: 'AES-256-GCM 落盘 · 跨工具解密直传',
  },
  {
    icon: <RobotOutlined />,
    title: 'AI 科研副驾与文献库',
    desc: '全站上下文感知 · 精准引用与图谱联动',
  },
  {
    icon: <FileTextOutlined />,
    title: '实训课程与 LaTeX 协作',
    desc: 'Bioinformatics 3123214 · 出版级绘图',
  },
];

/**
 * 门户登录页（全屏分栏科研工作台视觉，明暗与自定义主色自适应）。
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
        const data = await res.json().catch(() => ({}));
        setFormError(String(data.detail || '登录失败，请检查账号或口令'));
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
    <div className="d509-auth-shell">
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

      <div className="d509-auth-grid">
        {/* 左侧品牌与能力展示区（桌面端显示） */}
        <section className="d509-auth-showcase" aria-label="平台能力概览">
          <svg
            className="d509-auth-helix-bg"
            viewBox="0 0 360 360"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M40 30 C 140 90, 220 150, 320 210 M40 210 C 140 150, 220 90, 320 30"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            />
            <path
              d="M40 130 C 140 190, 220 250, 320 310 M40 310 C 140 250, 220 190, 320 130"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeDasharray="5 6"
              strokeLinecap="round"
            />
            <circle cx="95" cy="65" r="5" fill="currentColor" />
            <circle cx="180" cy="120" r="6" fill="currentColor" />
            <circle cx="265" cy="175" r="5" fill="currentColor" />
            <circle cx="180" cy="220" r="5" fill="currentColor" />
          </svg>

          <Flex vertical gap={20} style={{ position: 'relative', zIndex: 1 }}>
            <Flex align="center" gap={12}>
              <LabSpaceBrandIcon size={44} />
              <Flex vertical gap={2}>
                <Typography.Text
                  style={{
                    fontSize: 12,
                    fontWeight: 600,
                    letterSpacing: '0.08em',
                    textTransform: 'uppercase',
                    color: 'var(--d509-brand)',
                  }}
                >
                  LabSpace · D509 Research Portal
                </Typography.Text>
                <Typography.Title
                  level={1}
                  style={{ margin: 0, fontSize: 28, lineHeight: 1.25, letterSpacing: '-0.4px' }}
                >
                  一处登录，贯通全流程科研工作台
                </Typography.Title>
              </Flex>
            </Flex>

            <Typography.Paragraph
              type="secondary"
              style={{ margin: 0, fontSize: 14, lineHeight: 1.7, maxWidth: '46ch' }}
            >
              聚合生信并发计算、加密去重存储、AI 科研副驾、文献检索与出版级绘图，所有敏感实验数据不出实验室私网。
            </Typography.Paragraph>

            <div className="d509-auth-features">
              {HIGHLIGHTS.map((item) => (
                <div key={item.title} className="d509-auth-feature-card">
                  <span className="d509-auth-feature-icon">{item.icon}</span>
                  <Flex vertical gap={2} style={{ minWidth: 0 }}>
                    <Typography.Text strong style={{ fontSize: 13.5 }}>
                      {item.title}
                    </Typography.Text>
                    <Typography.Text type="secondary" style={{ fontSize: 12, lineHeight: 1.45 }}>
                      {item.desc}
                    </Typography.Text>
                  </Flex>
                </div>
              ))}
            </div>
          </Flex>
        </section>

        {/* 右侧登录卡片 */}
        <section className="d509-auth-card" aria-label="账号登录">
          <Flex vertical gap={6} style={{ marginBottom: 22 }}>
            <Flex align="center" gap={10} className="d509-auth-mobile-brand">
              <LabSpaceBrandIcon size={36} />
              <Typography.Text strong style={{ fontSize: 15 }}>
                D509 实验室工作台
              </Typography.Text>
            </Flex>
            <Typography.Title level={2} style={{ margin: 0, fontSize: 22, lineHeight: 1.3 }}>
              欢迎回来
            </Typography.Title>
            <Typography.Text type="secondary" style={{ fontSize: 13.5 }}>
              使用实验室统一账号登录，首次登录将引导修改初始口令。
            </Typography.Text>
          </Flex>

          {error ? (
            <Alert
              type="error"
              showIcon
              title="登录未完成"
              description={
                <Flex vertical gap={4}>
                  <Typography.Text>{error}</Typography.Text>
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    常见原因：账号不在实验室组织内、账号已停用或授权超时，请联系管理员核对后重试。
                  </Typography.Text>
                </Flex>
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
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              无需单独注册 · OIDC 统一认证
            </Typography.Text>
          </Flex>
        </section>
      </div>
    </div>
  );
}
