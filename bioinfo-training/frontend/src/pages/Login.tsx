import { Alert, Button, Card, Space, Spin, Typography } from 'antd';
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
          <Typography.Paragraph type="secondary" style={{ marginBottom: 20 }}>
            平台面向实验室学生与教师，覆盖生物信息学课程教学、实践实验、数据集管理与在线作业批阅。
            所有账号由实验室统一身份认证系统签发，请使用平台分配的账号登录。
          </Typography.Paragraph>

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

          <Alert
            type="info"
            showIcon
            style={{ marginTop: 18 }}
            title="提示"
            description="登录后将跳转到个人工作台；如需退出，请使用右上角用户菜单中的「退出登录」。"
          />
        </Card>

        <Typography.Paragraph type="secondary" style={{ marginTop: 16, textAlign: 'center', fontSize: 12 }}>
          生物信息学实习实训平台 · 实验室教学与实训环境
        </Typography.Paragraph>
      </div>
    </div>
  );
}
