import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Alert, App, Button, Flex, Result, Spin, Tooltip, Typography } from 'antd';
import {
  ArrowLeftOutlined,
  BulbOutlined,
  ExportOutlined,
  ReloadOutlined,
  SafetyCertificateOutlined,
} from '@ant-design/icons';
import { api } from '../services/api.ts';
import { sameHostUrl } from '../utils/safeNavigate.ts';
import { useThemeMode } from '../theme/ThemeContext';
import { LabSpaceBrandIcon } from '../components/BrandIcons';

/**
 * 一键登录中转页（与主登录页共用全屏视觉壳）。
 *
 * 1. 读取当前访问入口主机（内网 IP 或 Tailscale IP）；
 * 2. 调用后端同步目标服务的 OIDC issuer / 回调地址；
 * 3. 跳转至服务登录入口，凭借门户已有会话免密进入。
 */
export default function SsoLoginPage() {
  const { serviceId = '' } = useParams();
  const navigate = useNavigate();
  const { message } = App.useApp();
  const { resolved, setMode } = useThemeMode();
  const [state, setState] = useState<'running' | 'done' | 'error'>('running');
  const [detail, setDetail] = useState('');
  const [loginUrl, setLoginUrl] = useState('');
  const [attempt, setAttempt] = useState(0);

  const retry = useCallback(() => {
    setState('running');
    setDetail('');
    setAttempt((n) => n + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await api.ssoPrepare(serviceId);
        if (cancelled) return;
        const target = sameHostUrl(res.loginUrl);
        if (!target) throw new Error('服务返回的登录地址不受信任，已取消跳转');
        setLoginUrl(target);
        setState('done');
        window.location.replace(target);
      } catch (err) {
        if (cancelled) return;
        const text = err instanceof Error ? err.message : String(err);
        setDetail(text);
        setState('error');
        message.error('一键登录准备失败');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [serviceId, attempt, message]);

  return (
    <div className="d509-auth-shell">
      <div className="d509-auth-topbar">
        <Flex align="center" gap={10}>
          <LabSpaceBrandIcon size={30} />
          <Typography.Text strong style={{ fontSize: 14.5 }}>
            D509 实验室工作台 · 单点登录中转
          </Typography.Text>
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

      <Flex align="center" justify="center" style={{ flex: 1, padding: '24px 16px 56px' }}>
        <section className="d509-auth-card" style={{ maxWidth: 520, width: '100%' }}>
          {state === 'running' ? (
            <Flex vertical align="center" gap={16} style={{ padding: '24px 8px', textAlign: 'center' }}>
              <Spin size="large" />
              <Flex vertical gap={4}>
                <Typography.Title level={4} style={{ margin: 0 }}>
                  正在建立 OIDC 单点登录会话
                </Typography.Title>
                <Typography.Text type="secondary" style={{ fontSize: 13 }}>
                  正在按当前访问入口同步「{serviceId || '目标服务'}」的回调地址，如触发容器配置热更新通常需要 10~30 秒。
                </Typography.Text>
              </Flex>
              <Flex align="center" gap={6} style={{ marginTop: 4 }}>
                <SafetyCertificateOutlined style={{ color: 'var(--d509-brand)' }} />
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  仅允许同源可信目标跳转，自动拦截开放重定向
                </Typography.Text>
              </Flex>
            </Flex>
          ) : null}

          {state === 'done' ? (
            <Result
              status="success"
              title="认证就绪，正在前往目标服务"
              subTitle="若浏览器未自动跳转，请点击下方按钮继续。"
              extra={
                <Flex gap={10} justify="center" wrap>
                  <Button type="primary" icon={<ExportOutlined />} href={loginUrl}>
                    立即前往
                  </Button>
                  <Button icon={<ArrowLeftOutlined />} onClick={() => navigate(-1)}>
                    返回上一页
                  </Button>
                </Flex>
              }
            />
          ) : null}

          {state === 'error' ? (
            <Flex vertical gap={16}>
              <Result
                status="warning"
                title="一键登录准备失败"
                subTitle={detail}
                style={{ paddingBottom: 8 }}
                extra={
                  <Flex gap={10} justify="center" wrap>
                    <Button type="primary" icon={<ReloadOutlined />} onClick={retry}>
                      重新尝试
                    </Button>
                    <Button icon={<ArrowLeftOutlined />} onClick={() => navigate(-1)}>
                      返回上一页
                    </Button>
                  </Flex>
                }
              />
              <Alert
                type="info"
                showIcon
                title="备用登录方式"
                description="你可以直接在新标签页打开该服务的地址，使用对应的实验室账号或服务本地口令登录。"
              />
            </Flex>
          ) : null}
        </section>
      </Flex>
    </div>
  );
}
