import { Button, Card, Space, Spin, Typography } from 'antd';
import { ExperimentOutlined, LoginOutlined } from '@ant-design/icons';
import { Navigate } from 'react-router-dom';
import { api } from '../services/api';
import { useAuth } from '../app/AuthContext';

export default function LoginPage() {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div style={{ display: 'grid', placeItems: 'center', minHeight: '100vh' }}>
        <Spin size="large" description="正在检查登录状态…">
          <div style={{ padding: 40 }} />
        </Spin>
      </div>
    );
  }

  if (user) return <Navigate to="/dashboard" replace />;

  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'grid',
        placeItems: 'center',
        padding: 24,
        background: '#F5F7FA',
      }}
    >
      <div style={{ width: '100%', maxWidth: 460 }}>
        <Space align="center" size={10} style={{ marginBottom: 18 }}>
          <ExperimentOutlined style={{ fontSize: 26, color: '#1677FF' }} />
          <Typography.Text strong style={{ fontSize: 18 }}>
            生物信息学实习实训平台
          </Typography.Text>
        </Space>

        <Card>
          <Typography.Title level={4} style={{ marginTop: 0 }}>
            统一身份认证登录
          </Typography.Title>

          <Button
            type="primary"
            block
            size="large"
            icon={<LoginOutlined />}
            onClick={() => {
              window.location.href = api.loginUrl(window.location.pathname);
            }}
          >
            使用统一身份认证登录
          </Button>

        </Card>

      </div>
    </div>
  );
}
