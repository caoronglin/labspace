import { useQuery } from '@tanstack/react-query';
import { Card, Col, Progress, Row, Space, Statistic, Table, Tag, Typography } from 'antd';
import type { TableColumnsType } from 'antd';
import { api } from '../../services/api';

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

function percent(value: number | undefined): number {
  if (value === undefined || Number.isNaN(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

function bytesText(value: number | undefined): string {
  if (value === undefined) return '-';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let v = value;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i += 1;
  }
  return `${v.toFixed(1)} ${units[i]}`;
}

export default function AdminResourcesPage() {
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

  const overview = overviewQuery.data;
  const memory = overview?.system.memory;
  const disk = overview?.system.disk;
  const capacity = capacityQuery.data;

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
      render: (v: number) => bytesText(v),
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
          <h2 className="bio-page-title">资源监控</h2>
          <p className="bio-page-subtitle">服务器 CPU / 内存 / 磁盘占用与终端容量</p>
        </div>
      </div>

      <Row gutter={[16, 16]} className="bio-stat-row">
        <Col xs={12} md={6}>
          <Card size="small">
            <Statistic title="CPU 总数" value={capacity?.totalCpus ?? overview?.system.cpuCores ?? 0} />
          </Card>
        </Col>
        <Col xs={12} md={6}>
          <Card size="small">
            <Statistic
              title="内存总量"
              value={capacity?.totalMemoryMb ?? 0}
              suffix="MB"
            />
          </Card>
        </Col>
        <Col xs={12} md={6}>
          <Card size="small">
            <Statistic
              title="保留内存"
              value={capacity?.reservedMemoryMb ?? 0}
              suffix="MB"
            />
          </Card>
        </Col>
        <Col xs={12} md={6}>
          <Card size="small">
            <Statistic
              title="已用内存"
              value={bytesText(memory?.usedBytes)}
              valueStyle={{ fontSize: 22 }}
            />
          </Card>
        </Col>
        <Col xs={12} md={6}>
          <Card size="small">
            <Statistic title="最大并发会话" value={capacity?.maxSessions ?? 0} />
          </Card>
        </Col>
        <Col xs={12} md={6}>
          <Card size="small">
            <Statistic title="空闲超时（分钟）" value={capacity?.idleTimeoutMinutes ?? 0} />
          </Card>
        </Col>
      </Row>

      <Row gutter={[16, 16]}>
        <Col xs={24} lg={12}>
          <Card size="small" title="系统占用">
            <Space direction="vertical" size={16} style={{ width: '100%' }}>
              <div>
                <Typography.Text>CPU 占用</Typography.Text>
                <Progress
                  percent={percent(overview?.system.cpuPercent)}
                  status="active"
                  format={(p) => `${p}%`}
                />
              </div>
              <div>
                <Typography.Text>
                  内存 {bytesText(memory?.usedBytes)} / {bytesText(memory?.totalBytes)}
                </Typography.Text>
                <Progress
                  percent={percent(memory?.usedPercent)}
                  status="active"
                  format={(p) => `${p}%`}
                />
              </div>
              <div>
                <Typography.Text>
                  磁盘 {bytesText(disk?.usedBytes)} / {bytesText(disk?.totalBytes)}
                </Typography.Text>
                <Progress
                  percent={percent(disk?.usedPercent)}
                  status="active"
                  format={(p) => `${p}%`}
                />
              </div>
            </Space>
          </Card>
        </Col>

        <Col xs={24} lg={12}>
          <Card size="small" title="工作区存储用量">
            <Space direction="vertical" size={12} style={{ width: '100%' }}>
              <Statistic
                title="工作区总数"
                value={overview?.workspace.count ?? 0}
                suffix="个"
              />
              <Statistic
                title="占用空间"
                value={overview?.workspace.usedText ?? '-'}
                valueStyle={{ fontSize: 22 }}
              />
              <Typography.Text type="secondary" className="bio-muted">
                已用字节数：{overview?.workspace.usedBytes ?? '-'}
              </Typography.Text>
            </Space>
          </Card>
        </Col>
      </Row>

      <Card size="small" title="资源档">
        <Table<ProfileRow>
          rowKey="key"
          size="small"
          loading={profilesQuery.isLoading}
          columns={profileColumns}
          dataSource={profilesQuery.data?.items ?? []}
          pagination={false}
          scroll={{ x: 1100 }}
        />
      </Card>
    </div>
  );
}
