import { useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { App, Button, Card, Popconfirm, Space, Statistic, Table, Tag } from 'antd';
import type { TableColumnsType } from 'antd';
import { ReloadOutlined } from '@ant-design/icons';
import { api } from '../../services/api';
import { resourceProfileText } from '../../app/labels';

interface TerminalRow {
  id: string;
  status?: string;
  resourceProfile?: string | null;
  unitName?: string | null;
  cgroupPath?: string | null;
  pid?: number | null;
  cwd?: string | null;
  clientCount?: number;
  startedAt?: string | null;
  lastActivityAt?: string | null;
  stoppedAt?: string | null;
  exitReason?: string | null;
  user?: string | null;
  displayName?: string | null;
}

function statusTag(status?: string) {
  if (status === 'running') return <Tag color="green">运行中</Tag>;
  if (status === 'starting') return <Tag color="processing">启动中</Tag>;
  if (status === 'stopped' || status === 'exited') return <Tag>已结束</Tag>;
  if (status === 'failed') return <Tag color="red">异常</Tag>;
  return <Tag>{status || '-'}</Tag>;
}

export default function AdminTerminalsPage() {
  const { message } = App.useApp();
  const queryClient = useQueryClient();

  const sessionsQuery = useQuery({
    queryKey: ['admin', 'terminal-sessions'],
    queryFn: () => api.adminTerminalSessions(),
  });
  const capacityQuery = useQuery({
    queryKey: ['terminal', 'capacity'],
    queryFn: () => api.terminalCapacity(),
  });

  const stopMutation = useMutation({
    mutationFn: (id: string) => api.adminStopTerminalSession(id),
    onSuccess: () => {
      message.success('会话已强制停止');
      void queryClient.invalidateQueries({ queryKey: ['admin', 'terminal-sessions'] });
      void queryClient.invalidateQueries({ queryKey: ['terminal', 'capacity'] });
    },
    onError: (error: Error) => message.error(error.message),
  });

  const rows = useMemo<TerminalRow[]>(
    () => (sessionsQuery.data?.items ?? []) as unknown as TerminalRow[],
    [sessionsQuery.data],
  );

  const columns: TableColumnsType<TerminalRow> = [
    {
      title: '会话 ID',
      dataIndex: 'id',
      width: 200,
      render: (v: string) => <span className="bio-mono">{v || '-'}</span>,
    },
    {
      title: '用户',
      key: 'user',
      width: 160,
      render: (_: unknown, row: TerminalRow) => row.displayName || row.user || '-',
    },
    {
      title: '状态',
      dataIndex: 'status',
      width: 100,
      render: (v?: string) => statusTag(v),
    },
    {
      title: '资源档',
      dataIndex: 'resourceProfile',
      width: 130,
      render: (v?: string | null) => (v ? <Tag color={v === 'advanced' ? 'orange' : 'blue'}>{resourceProfileText(v)}</Tag> : '-'),
    },
    {
      title: 'systemd 单元',
      dataIndex: 'unitName',
      width: 220,
      render: (v?: string | null) => <span className="bio-mono">{v || '-'}</span>,
    },
    {
      title: 'cgroup 路径',
      dataIndex: 'cgroupPath',
      width: 260,
      render: (v?: string | null) => <span className="bio-mono">{v || '-'}</span>,
    },
    {
      title: 'PID',
      dataIndex: 'pid',
      width: 90,
      align: 'right',
      render: (v?: number | null) => v ?? '-',
    },
    {
      title: '客户端数',
      dataIndex: 'clientCount',
      width: 100,
      align: 'right',
      render: (v?: number) => v ?? '-',
    },
    {
      title: '启动时间',
      dataIndex: 'startedAt',
      width: 180,
      render: (v?: string | null) => (
        <span className="bio-mono">{v ? new Date(v).toLocaleString('zh-CN') : '-'}</span>
      ),
    },
    {
      title: '最后活动',
      dataIndex: 'lastActivityAt',
      width: 180,
      render: (v?: string | null) => (
        <span className="bio-mono">{v ? new Date(v).toLocaleString('zh-CN') : '-'}</span>
      ),
    },
    {
      title: '操作',
      key: 'actions',
      width: 120,
      render: (_: unknown, row: TerminalRow) => (
        <Popconfirm
          title="强制停止该终端会话"
          description="会话内的所有进程将被终止，操作不可撤销。确认强制停止？"
          okText="确认停止"
          cancelText="取消"
          onConfirm={() => stopMutation.mutate(row.id)}
        >
          <Button size="small" danger loading={stopMutation.isPending}>
            强制停止
          </Button>
        </Popconfirm>
      ),
    },
  ];

  const capacity = capacityQuery.data;

  return (
    <div className="bio-page">
      <div className="bio-page-header">
        <div>
          <h1 className="bio-page-title">终端会话</h1>
        </div>
        <Button
          icon={<ReloadOutlined />}
          onClick={() => void sessionsQuery.refetch()}
          loading={sessionsQuery.isFetching}
        >
          刷新
        </Button>
      </div>

      <Card size="small">
        <Space size={32} wrap>
          <Statistic
            title="活动会话 / 上限"
            value={capacity?.activeSessions ?? 0}
            suffix={capacity ? `/ ${capacity.maxSessions}` : undefined}
          />
          <Statistic title="每用户最大会话" value={capacity?.maxSessionsPerUser ?? 0} />
          <Statistic title="空闲超时（分钟）" value={capacity?.idleTimeoutMinutes ?? 0} />
        </Space>
      </Card>

      <Card size="small" title="会话列表">
        <Table<TerminalRow>
          rowKey="id"
          size="small"
          loading={sessionsQuery.isLoading}
          columns={columns}
          dataSource={rows}
          pagination={rows.length > 10 ? { pageSize: 10 } : false}
          scroll={{ x: 1800 }}
        />
      </Card>
    </div>
  );
}
