import { useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  App,
  Button,
  Card,
  Descriptions,
  Empty,
  Skeleton,
  Space,
  Statistic,
  Tag,
  Typography,
} from 'antd';
import { CheckOutlined, ReloadOutlined } from '@ant-design/icons';
import { api } from '../../services/api';

function levelTag(level: string) {
  if (level === 'error' || level === 'danger') return <Tag color="red">{level}</Tag>;
  if (level === 'warning' || level === 'warn') return <Tag color="orange">{level}</Tag>;
  if (level === 'success') return <Tag color="green">{level}</Tag>;
  return <Tag color="blue">{level || 'info'}</Tag>;
}

export default function AdminSettingsPage() {
  const { message } = App.useApp();
  const queryClient = useQueryClient();

  const overviewQuery = useQuery({
    queryKey: ['admin', 'overview'],
    queryFn: () => api.adminOverview(),
  });
  const capacityQuery = useQuery({
    queryKey: ['terminal', 'capacity'],
    queryFn: () => api.terminalCapacity(),
  });
  const profilesQuery = useQuery({
    queryKey: ['admin', 'resource-profiles'],
    queryFn: () => api.adminResourceProfiles(),
  });
  const notificationsQuery = useQuery({
    queryKey: ['admin', 'notifications'],
    queryFn: () => api.adminNotifications(),
  });

  const readMutation = useMutation({
    mutationFn: (ids: string[]) => api.markNotificationsRead(ids),
    onSuccess: () => {
      message.success('通知已标记为已读');
      void queryClient.invalidateQueries({ queryKey: ['admin', 'notifications'] });
    },
    onError: (error: Error) => message.error(error.message),
  });

  const notifications = notificationsQuery.data?.items ?? [];
  const unreadIds = useMemo(
    () => notifications.filter((n) => !n.isRead).map((n) => n.id),
    [notifications],
  );
  const defaultProfile = useMemo(
    () => profilesQuery.data?.items.find((p) => p.isDefault),
    [profilesQuery.data],
  );

  const overview = overviewQuery.data;
  const capacity = capacityQuery.data;

  return (
    <div className="bio-page">
      <div className="bio-page-header">
        <div>
          <h2 className="bio-page-title">系统设置</h2>
          <p className="bio-page-subtitle">平台运行参数（只读）与通知管理</p>
        </div>
        <Button
          icon={<ReloadOutlined />}
          onClick={() => {
            void overviewQuery.refetch();
            void capacityQuery.refetch();
            void profilesQuery.refetch();
            void notificationsQuery.refetch();
          }}
        >
          刷新
        </Button>
      </div>

      <Alert
        type="warning"
        showIcon
        title="安全边界"
        description={
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            <li>
              学生工作区仅按 UID 做目录隔离，<strong>不等于安全隔离</strong>；同 UID 下的进程之间仍可能互相影响。
            </li>
            <li>平台不暴露任意 systemd 操作入口，系统单元只能由管理员在服务器侧维护。</li>
            <li>平台不暴露 Docker API，不提供容器编排或镜像管理能力。</li>
            <li>学生账号无 sudo 权限，无法提权安装软件或修改系统配置。</li>
          </ul>
        }
      />

      <Card size="small" title="平台参数（只读）">
        <Descriptions
          size="small"
          column={{ xs: 1, md: 2 }}
          bordered
          items={[
            {
              key: 'maxSessions',
              label: '最大并发会话',
              children: capacity?.maxSessions ?? '-',
            },
            {
              key: 'idleTimeout',
              label: '空闲超时（分钟）',
              children: capacity?.idleTimeoutMinutes ?? '-',
            },
            {
              key: 'maxSessionsPerUser',
              label: '每用户最大会话',
              children: capacity?.maxSessionsPerUser ?? '-',
            },
            {
              key: 'totalCpus',
              label: '总 CPU 核数',
              children: capacity?.totalCpus ?? overview?.system.cpuCores ?? '-',
            },
            {
              key: 'totalMemory',
              label: '总内存（MB）',
              children: capacity?.totalMemoryMb ?? '-',
            },
            {
              key: 'reservedMemory',
              label: '保留内存（MB）',
              children: capacity?.reservedMemoryMb ?? '-',
            },
            {
              key: 'defaultProfile',
              label: '默认资源档',
              children: defaultProfile ? `${defaultProfile.name}（${defaultProfile.key}）` : '-',
            },
            {
              key: 'envVersion',
              label: '环境版本',
              children: overview?.environment.version ?? '-',
            },
            {
              key: 'envId',
              label: '环境 ID',
              children: overview?.environment.id ?? '-',
            },
            {
              key: 'envPath',
              label: '环境路径',
              children: <span className="bio-mono">{overview?.environment.path ?? '-'}</span>,
            },
            {
              key: 'kernel',
              label: '内核版本',
              children: <span className="bio-mono">{overview?.system.kernel ?? '-'}</span>,
            },
            {
              key: 'generatedAt',
              label: '数据更新时间',
              children: overview?.generatedAt
                ? new Date(overview.generatedAt).toLocaleString('zh-CN')
                : '-',
            },
          ]}
        />
        <Typography.Text type="secondary" className="bio-muted">
          以上参数由服务器配置决定，平台页面仅做只读展示，不可在线修改。
        </Typography.Text>
      </Card>

      <Card size="small" title="通知管理">
        <Space style={{ marginBottom: 12 }} wrap>
          <Statistic title="未读通知" value={unreadIds.length} />
          <Button
            icon={<CheckOutlined />}
            disabled={unreadIds.length === 0}
            loading={readMutation.isPending}
            onClick={() => readMutation.mutate(unreadIds)}
          >
            全部标记为已读
          </Button>
        </Space>

        {notificationsQuery.isLoading ? (
          <Skeleton active paragraph={{ rows: 3 }} />
        ) : notifications.length === 0 ? (
          <Empty description="暂无通知" />
        ) : (
          <Space orientation="vertical" size={8} style={{ width: '100%' }}>
            {notifications.map((item) => (
              <Card
                key={item.id}
                size="small"
                title={
                  <Space>
                    {levelTag(item.level)}
                    <span>{item.title}</span>
                  </Space>
                }
                extra={
                  item.isRead ? (
                    <Tag color="default">已读</Tag>
                  ) : (
                    <Button
                      type="link"
                      size="small"
                      loading={readMutation.isPending}
                      onClick={() => readMutation.mutate([item.id])}
                    >
                      标记已读
                    </Button>
                  )
                }
              >
                <Space orientation="vertical" size={0}>
                  {item.body ? <span>{item.body}</span> : null}
                  <span className="bio-mono bio-muted">
                    {item.createdAt
                      ? new Date(item.createdAt).toLocaleString('zh-CN')
                      : '-'}
                  </span>
                </Space>
              </Card>
            ))}
          </Space>
        )}
      </Card>
    </div>
  );
}
