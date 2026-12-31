import { useDeferredValue, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button, Card, Input, Select, Space, Table, Tooltip, Typography } from 'antd';
import type { TableColumnsType } from 'antd';
import { DownloadOutlined, SearchOutlined } from '@ant-design/icons';
import { api } from '../../services/api';
import { activityActionText, activityTargetText } from '../../app/labels';

interface AuditRow {
  id: string;
  createdAt?: string | null;
  actor?: string | null;
  action?: string | null;
  targetType?: string | null;
  targetId?: string | null;
  detail?: unknown;
  ipAddress?: string | null;
}

function detailText(detail: unknown): string {
  if (detail === undefined || detail === null) return '-';
  if (typeof detail === 'string') return detail || '-';
  try {
    return JSON.stringify(detail);
  } catch {
    return String(detail);
  }
}

function csvCell(value: unknown): string {
  const text = value === undefined || value === null ? '' : String(value);
  return `"${text.replace(/"/g, '""')}"`;
}

export default function AdminAuditPage() {
  const [action, setAction] = useState('');
  const [limit, setLimit] = useState(100);
  const deferredAction = useDeferredValue(action);

  const auditQuery = useQuery({
    queryKey: ['admin', 'audit', deferredAction, limit],
    queryFn: () => api.adminAudit({ action: deferredAction || undefined, limit }),
  });

  const rows = (auditQuery.data?.items ?? []) as unknown as AuditRow[];

  const columns: TableColumnsType<AuditRow> = [
    {
      title: '时间',
      dataIndex: 'createdAt',
      width: 180,
      render: (v?: string | null) => (
        <span className="bio-mono">{v ? new Date(v).toLocaleString('zh-CN') : '-'}</span>
      ),
    },
    {
      title: '操作者',
      dataIndex: 'actor',
      width: 150,
      render: (v?: string | null) => <span className="bio-mono">{v || '-'}</span>,
    },
    {
      title: '动作',
      dataIndex: 'action',
      width: 180,
      render: (v?: string | null) => (
        <Tooltip title={v || undefined}>
          <span>{v ? activityActionText(v) : '-'}</span>
        </Tooltip>
      ),
    },
    {
      title: '目标类型',
      dataIndex: 'targetType',
      width: 140,
      render: (v?: string | null) => {
        const label = activityTargetText(v);
        return label ? (
          <Tooltip title={v || undefined}>
            <span>{label}</span>
          </Tooltip>
        ) : (
          <span>-</span>
        );
      },
    },
    {
      title: '目标 ID',
      dataIndex: 'targetId',
      width: 200,
      render: (v?: string | null) => <span className="bio-mono">{v || '-'}</span>,
    },
    {
      title: '详情',
      dataIndex: 'detail',
      ellipsis: true,
      render: (v: unknown) => (
        <Tooltip title={detailText(v)}>
          <span className="bio-mono">{detailText(v)}</span>
        </Tooltip>
      ),
    },
    {
      title: '来源 IP',
      dataIndex: 'ipAddress',
      width: 140,
      render: (v?: string | null) => <span className="bio-mono">{v || '-'}</span>,
    },
  ];

  const exportCsv = () => {
    const header = ['时间', '操作者', '动作', '目标类型', '目标 ID', '详情', '来源 IP'];
    const lines = rows.map((row) =>
      [
        row.createdAt ?? '',
        row.actor ?? '',
        row.action ?? '',
        row.targetType ?? '',
        row.targetId ?? '',
        detailText(row.detail),
        row.ipAddress ?? '',
      ]
        .map(csvCell)
        .join(','),
    );
    // BOM 保证 Excel 正确识别 UTF-8 中文
    const blob = new Blob([`﻿${[header.map(csvCell).join(','), ...lines].join('\n')}`], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `audit-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '')}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="bio-page">
      <div className="bio-page-header">
        <div>
          <h1 className="bio-page-title">审计日志</h1>
        </div>
      </div>

      <Card size="small">
        <Space style={{ marginBottom: 12 }} wrap>
          <Input
            allowClear
            prefix={<SearchOutlined />}
            placeholder="按动作关键词筛选，例如 user.suspend"
            value={action}
            onChange={(e) => setAction(e.target.value)}
            style={{ width: 320 }}
          />
          <Select
            value={limit}
            onChange={(v) => setLimit(v)}
            style={{ width: 140 }}
            options={[
              { value: 50, label: '最近 50 条' },
              { value: 100, label: '最近 100 条' },
              { value: 200, label: '最近 200 条' },
              { value: 500, label: '最近 500 条' },
            ]}
          />
          <Button onClick={() => void auditQuery.refetch()} loading={auditQuery.isFetching}>
            刷新
          </Button>
          <Button
            icon={<DownloadOutlined />}
            onClick={exportCsv}
            disabled={rows.length === 0}
          >
            导出 CSV
          </Button>
        </Space>

        <Table<AuditRow>
          rowKey="id"
          size="small"
          loading={auditQuery.isLoading}
          columns={columns}
          dataSource={rows}
          pagination={{ pageSize: 20, showTotal: (total) => `共 ${total} 条` }}
          scroll={{ x: 1300 }}
        />

        <Typography.Text type="secondary" className="bio-muted">
          导出内容为当前筛选条件下的查询结果。
        </Typography.Text>
      </Card>
    </div>
  );
}
