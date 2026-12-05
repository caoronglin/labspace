import { useQuery } from '@tanstack/react-query';
import {
  Alert,
  Button,
  Card,
  Col,
  Descriptions,
  Progress,
  Row,
  Space,
  Statistic,
  Tag,
  Typography,
} from 'antd';
import { ReloadOutlined } from '@ant-design/icons';
import { api } from '../../services/api';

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

export default function AdminOverviewPage() {
  const overviewQuery = useQuery({
    queryKey: ['admin', 'overview'],
    queryFn: () => api.adminOverview(),
  });

  const data = overviewQuery.data;
  const memory = data?.system.memory;
  const disk = data?.system.disk;

  return (
    <div className="bio-page">
      <div className="bio-page-header">
        <div>
          <h2 className="bio-page-title">系统概览</h2>
          <p className="bio-page-subtitle">
            平台运行状态与资源占用，数据来自服务器实时采集
            {data?.generatedAt
              ? ` · 更新时间 ${new Date(data.generatedAt).toLocaleString('zh-CN')}`
              : ''}
          </p>
        </div>
        <Button
          icon={<ReloadOutlined />}
          onClick={() => void overviewQuery.refetch()}
          loading={overviewQuery.isFetching}
        >
          刷新
        </Button>
      </div>

      <Row gutter={[16, 16]} className="bio-stat-row">
        <Col xs={12} md={6}>
          <Card size="small">
            <Statistic title="注册用户数" value={data?.users.total ?? 0} />
          </Card>
        </Col>
        <Col xs={12} md={6}>
          <Card size="small">
            <Statistic title="活跃学生数" value={data?.users.activeStudents ?? 0} />
          </Card>
        </Col>
        <Col xs={12} md={6}>
          <Card size="small">
            <Statistic
              title="活动终端会话 / 上限"
              value={data?.terminal.activeSessions ?? 0}
              suffix={data ? `/ ${data.terminal.maxSessions}` : undefined}
            />
          </Card>
        </Col>
        <Col xs={12} md={6}>
          <Card size="small">
            <Statistic title="课程数" value={data?.courses.total ?? 0} />
          </Card>
        </Col>
        <Col xs={12} md={6}>
          <Card size="small">
            <Statistic title="活跃作业数" value={data?.courses.activeAssignments ?? 0} />
          </Card>
        </Col>
        <Col xs={12} md={6}>
          <Card size="small">
            <Statistic title="待审阅提交数" value={data?.submissions.pending ?? 0} />
          </Card>
        </Col>
        <Col xs={12} md={6}>
          <Card size="small">
            <Statistic title="工作区总数" value={data?.workspace.count ?? 0} />
          </Card>
        </Col>
        <Col xs={12} md={6}>
          <Card size="small">
            <Statistic
              title="工作区占用空间"
              value={data?.workspace.usedText ?? '-'}
              styles={{ content: { fontSize: 22 } }}
            />
          </Card>
        </Col>
      </Row>

      <Row gutter={[16, 16]}>
        <Col xs={24} lg={12}>
          <Card size="small" title="系统资源">
            <Space orientation="vertical">
              <div>
                <Typography.Text>CPU 占用</Typography.Text>
                <Progress
                  percent={percent(data?.system.cpuPercent)}
                  status="active"
                  format={(p) => `${p}%`}
                />
                <Typography.Text type="secondary" className="bio-muted">
                  CPU 核数：{data?.system.cpuCores ?? '-'}
                </Typography.Text>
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
                <Typography.Text type="secondary" className="bio-muted">
                  挂载点：{disk?.path ?? '-'}
                </Typography.Text>
              </div>
              <Descriptions
                size="small"
                column={1}
                items={[
                  { key: 'kernel', label: '内核版本', children: data?.system.kernel ?? '-' },
                  {
                    key: 'memory-available',
                    label: '可用内存',
                    children: bytesText(memory?.availableBytes),
                  },
                  {
                    key: 'disk-free',
                    label: '可用磁盘',
                    children: bytesText(disk?.freeBytes),
                  },
                ]}
              />
            </Space>
          </Card>
        </Col>

        <Col xs={24} lg={12}>
          <Card size="small" title="运行环境">
            <Descriptions
              size="small"
              column={1}
              items={[
                { key: 'id', label: '环境 ID', children: data?.environment.id ?? '-' },
                { key: 'version', label: '版本', children: data?.environment.version ?? '-' },
                {
                  key: 'path',
                  label: '路径',
                  children: (
                    <span className="bio-mono">{data?.environment.path ?? '-'}</span>
                  ),
                },
              ]}
            />
          </Card>
        </Col>
      </Row>

      {(data?.system.failedUnits?.length ?? 0) > 0 && (
        <Alert
          type="error"
          showIcon
          title="存在失败的 systemd 单元"
          description={
            <ul style={{ margin: 0, paddingLeft: 18 }}>
              {data?.system.failedUnits.map((unit) => (
                <li key={unit} className="bio-mono">
                  {unit}
                </li>
              ))}
            </ul>
          }
        />
      )}

      {overviewQuery.isError && (
        <Alert type="error" showIcon title="概览数据加载失败" description={overviewQuery.error.message} />
      )}

      {overviewQuery.isLoading && (
        <Card size="small">
          <Typography.Text type="secondary">正在加载系统概览…</Typography.Text>
        </Card>
      )}

      <Typography.Text type="secondary" className="bio-muted">
        终端运行时会话：{data?.terminal.runtimeSessions ?? '-'}
      </Typography.Text>

      {data?.terminal.runtimeSessions !== undefined && data.terminal.runtimeSessions === 0 && (
        <Tag color="default">当前无运行时会话进程</Tag>
      )}
    </div>
  );
}
