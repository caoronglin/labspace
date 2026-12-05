import { useQuery } from '@tanstack/react-query';
import { Alert, Card, Space, Table, Tag, Tooltip, Typography } from 'antd';
import type { TableColumnsType } from 'antd';
import { api } from '../../services/api';

type EnvironmentRow = {
  id: string;
  environmentId: string;
  version: string;
  path: string;
  manifestChecksum?: string;
  packages?: string[];
  status: string;
  installedBy?: string;
  createdAt?: string | null;
};

type ProfileRow = {
  key: string;
  name: string;
  cpuQuota: string;
  memoryMax: string;
  memorySwapMax: string;
  tasksMax: number;
  workspaceQuotaBytes: number;
  isDefault: boolean;
  description?: string;
};

function statusTag(status: string) {
  if (status === 'ready' || status === 'active' || status === 'installed') {
    return <Tag color="green">就绪</Tag>;
  }
  if (status === 'building' || status === 'updating') return <Tag color="processing">构建中</Tag>;
  if (status === 'failed' || status === 'error') return <Tag color="red">失败</Tag>;
  return <Tag>{status || '-'}</Tag>;
}

function quotaText(bytes: number): string {
  if (!Number.isFinite(bytes)) return '-';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let v = bytes;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i += 1;
  }
  return `${v.toFixed(1)} ${units[i]}`;
}

export default function AdminEnvironmentsPage() {
  const environmentsQuery = useQuery({
    queryKey: ['admin', 'environments'],
    queryFn: () => api.adminEnvironments(),
  });
  const profilesQuery = useQuery({
    queryKey: ['admin', 'resource-profiles'],
    queryFn: () => api.adminResourceProfiles(),
  });

  const envColumns: TableColumnsType<EnvironmentRow> = [
    {
      title: '环境 ID',
      dataIndex: 'environmentId',
      width: 200,
      render: (v: string) => <span className="bio-mono">{v || '-'}</span>,
    },
    { title: '版本', dataIndex: 'version', width: 130, render: (v: string) => v || '-' },
    {
      title: '路径',
      dataIndex: 'path',
      ellipsis: true,
      render: (v: string) => <span className="bio-mono">{v || '-'}</span>,
    },
    {
      title: '包数量',
      dataIndex: 'packages',
      width: 100,
      align: 'right',
      render: (v?: string[]) => (v ? v.length : '-'),
    },
    {
      title: '状态',
      dataIndex: 'status',
      width: 100,
      render: (v: string) => statusTag(v),
    },
    {
      title: '安装人',
      dataIndex: 'installedBy',
      width: 140,
      render: (v?: string) => v || '-',
    },
    {
      title: '创建时间',
      dataIndex: 'createdAt',
      width: 180,
      render: (v?: string | null) => (
        <span className="bio-mono">{v ? new Date(v).toLocaleString('zh-CN') : '-'}</span>
      ),
    },
  ];

  const profileColumns: TableColumnsType<ProfileRow> = [
    { title: '资源档名称', dataIndex: 'name', width: 180 },
    {
      title: '标识',
      dataIndex: 'key',
      width: 150,
      render: (v: string) => <span className="bio-mono">{v || '-'}</span>,
    },
    {
      title: 'CPUQuota',
      dataIndex: 'cpuQuota',
      width: 140,
      render: (v: string) => <span className="bio-mono">{v || '-'}</span>,
    },
    {
      title: 'MemoryMax',
      dataIndex: 'memoryMax',
      width: 140,
      render: (v: string) => <span className="bio-mono">{v || '-'}</span>,
    },
    {
      title: 'MemorySwapMax',
      dataIndex: 'memorySwapMax',
      width: 160,
      render: (v: string) => <span className="bio-mono">{v || '-'}</span>,
    },
    {
      title: 'TasksMax',
      dataIndex: 'tasksMax',
      width: 110,
      align: 'right',
    },
    {
      title: '工作区配额',
      dataIndex: 'workspaceQuotaBytes',
      width: 140,
      align: 'right',
      render: (v: number) => quotaText(v),
    },
    {
      title: '默认',
      dataIndex: 'isDefault',
      width: 90,
      render: (v: boolean) => (v ? <Tag color="blue">默认</Tag> : '-'),
    },
    {
      title: '说明',
      dataIndex: 'description',
      ellipsis: true,
      render: (v?: string) => v || '-',
    },
  ];

  return (
    <div className="bio-page">
      <div className="bio-page-header">
        <div>
          <h2 className="bio-page-title">Mamba 环境</h2>
          <p className="bio-page-subtitle">全平台共享的计算环境与终端资源档</p>
        </div>
      </div>

      <Alert
        type="warning"
        showIcon
        title="环境为全平台共享，学生不可修改"
        description="Mamba 环境由服务器统一构建，所有课程与实验共用同一套软件栈。学生与教师仅能在终端中使用已安装的包，不能安装、升级或删除任何包；只有管理员可以在服务器侧更新环境版本与软件包。资源档（CPU/内存/任务数上限）同样由管理员统一定义。"
      />

      <Card size="small" title="已安装环境">
        <Table<EnvironmentRow>
          rowKey="id"
          size="small"
          loading={environmentsQuery.isLoading}
          columns={envColumns}
          dataSource={environmentsQuery.data?.items ?? []}
          pagination={false}
          scroll={{ x: 1000 }}
          expandable={{
            rowExpandable: (record) => (record.packages?.length ?? 0) > 0,
            expandedRowRender: (record) => (
              <Space size={4} wrap>
                {record.packages?.map((pkg) => (
                  <Tag key={pkg} className="bio-mono">
                    {pkg}
                  </Tag>
                ))}
              </Space>
            ),
          }}
        />
      </Card>

      <Card size="small" title="资源档">
        <Table<ProfileRow>
          rowKey="key"
          size="small"
          loading={profilesQuery.isLoading}
          columns={profileColumns}
          dataSource={profilesQuery.data?.items ?? []}
          pagination={false}
          scroll={{ x: 1200 }}
        />
      </Card>

      <Typography.Text type="secondary" className="bio-muted">
        <Tooltip title="环境更新需管理员在服务器侧执行，平台不提供在线重建入口以避免环境漂移。">
          环境清单校验和仅在服务器侧记录，平台页面只做只读展示。
        </Tooltip>
      </Typography.Text>
    </div>
  );
}
