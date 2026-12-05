import { useDeferredValue, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  App,
  Button,
  Card,
  Form,
  Input,
  Modal,
  Popconfirm,
  Select,
  Space,
  Table,
  Tag,
} from 'antd';
import type { TableColumnsType } from 'antd';
import { SearchOutlined, TeamOutlined } from '@ant-design/icons';
import { api } from '../../services/api';

interface AdminUserRow {
  id: string;
  username?: string;
  displayName?: string;
  email?: string;
  primaryRole?: string;
  roles?: string[];
  status?: string;
  lastLoginAt?: string | null;
  createdAt?: string | null;
}

const roleOptions = [
  { value: 'administrator', label: '管理员' },
  { value: 'instructor', label: '教师' },
  { value: 'teaching_assistant', label: '助教' },
  { value: 'student', label: '学生' },
];

const roleLabels: Record<string, string> = {
  administrator: '管理员',
  instructor: '教师',
  teaching_assistant: '助教',
  student: '学生',
};

const roleColors: Record<string, string> = {
  administrator: 'red',
  instructor: 'blue',
  teaching_assistant: 'cyan',
  student: 'default',
};

function statusTag(status?: string) {
  if (status === 'active') return <Tag color="green">正常</Tag>;
  if (status === 'suspended') return <Tag color="orange">已停用</Tag>;
  if (status === 'disabled') return <Tag color="red">已禁用</Tag>;
  return <Tag>{status ?? '-'}</Tag>;
}

export default function AdminUsersPage() {
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const [keyword, setKeyword] = useState('');
  const deferredKeyword = useDeferredValue(keyword);
  const [role, setRole] = useState<string | undefined>(undefined);
  const [editing, setEditing] = useState<AdminUserRow | null>(null);
  const [roles, setRoles] = useState<string[]>([]);

  const usersQuery = useQuery({
    queryKey: ['admin', 'users', deferredKeyword, role ?? ''],
    queryFn: () => api.adminUsers({ keyword: deferredKeyword || undefined, role }),
  });

  const statusMutation = useMutation({
    mutationFn: (vars: { id: string; status: string }) =>
      api.adminSetUserStatus(vars.id, vars.status),
    onSuccess: () => {
      message.success('用户状态已更新');
      void queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
    },
    onError: (error: Error) => message.error(error.message),
  });

  const rolesMutation = useMutation({
    mutationFn: (vars: { id: string; roles: string[] }) =>
      api.adminSetUserRoles(vars.id, vars.roles),
    onSuccess: () => {
      message.success('用户角色已更新');
      setEditing(null);
      void queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
    },
    onError: (error: Error) => message.error(error.message),
  });

  const rows = (usersQuery.data?.items ?? []) as unknown as AdminUserRow[];

  const columns: TableColumnsType<AdminUserRow> = [
    {
      title: '用户名',
      dataIndex: 'username',
      width: 160,
      render: (v?: string) => <span className="bio-mono">{v ?? '-'}</span>,
    },
    { title: '显示名', dataIndex: 'displayName', width: 140, render: (v?: string) => v ?? '-' },
    {
      title: '邮箱',
      dataIndex: 'email',
      width: 220,
      render: (v?: string) => <span className="bio-mono">{v ?? '-'}</span>,
    },
    {
      title: '角色',
      dataIndex: 'roles',
      width: 220,
      render: (v: string[] | undefined, row: AdminUserRow) => {
        const list = v && v.length > 0 ? v : row.primaryRole ? [row.primaryRole] : [];
        if (list.length === 0) return '-';
        return (
          <Space size={4} wrap>
            {list.map((r) => (
              <Tag key={r} color={roleColors[r] ?? 'default'}>
                {roleLabels[r] ?? r}
              </Tag>
            ))}
          </Space>
        );
      },
    },
    {
      title: '状态',
      dataIndex: 'status',
      width: 100,
      render: (v?: string) => statusTag(v),
    },
    {
      title: '注册时间',
      dataIndex: 'createdAt',
      width: 180,
      render: (v?: string | null) => (
        <span className="bio-mono">{v ? new Date(v).toLocaleString('zh-CN') : '-'}</span>
      ),
    },
    {
      title: '最后登录',
      dataIndex: 'lastLoginAt',
      width: 180,
      render: (v?: string | null) => (
        <span className="bio-mono">{v ? new Date(v).toLocaleString('zh-CN') : '-'}</span>
      ),
    },
    {
      title: '操作',
      key: 'actions',
      width: 200,
      render: (_: unknown, row: AdminUserRow) => (
        <Space size={4}>
          {row.status === 'active' ? (
            <Popconfirm
              title="停用该用户"
              description="停用后该用户将无法登录平台。确认停用？"
              okText="确认停用"
              cancelText="取消"
              onConfirm={() =>
                statusMutation.mutate({ id: row.id, status: 'suspended' })
              }
            >
              <Button size="small" danger>
                停用
              </Button>
            </Popconfirm>
          ) : (
            <Popconfirm
              title="启用该用户"
              description="启用后该用户可重新登录平台。确认启用？"
              okText="确认启用"
              cancelText="取消"
              onConfirm={() => statusMutation.mutate({ id: row.id, status: 'active' })}
            >
              <Button size="small">启用</Button>
            </Popconfirm>
          )}
          <Button
            size="small"
            type="link"
            icon={<TeamOutlined />}
            onClick={() => {
              const list = row.roles && row.roles.length > 0 ? row.roles : row.primaryRole ? [row.primaryRole] : [];
              setRoles(list);
              setEditing(row);
            }}
          >
            修改角色
          </Button>
        </Space>
      ),
    },
  ];

  return (
    <div className="bio-page">
      <div className="bio-page-header">
        <div>
          <h2 className="bio-page-title">用户管理</h2>
          <p className="bio-page-subtitle">管理平台账号的启用状态与角色授权</p>
        </div>
      </div>

      <Card size="small">
        <Space style={{ marginBottom: 12 }} wrap>
          <Input
            allowClear
            prefix={<SearchOutlined />}
            placeholder="按用户名 / 显示名 / 邮箱搜索"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            style={{ width: 280 }}
          />
          <Select
            allowClear
            placeholder="按角色筛选"
            value={role}
            onChange={(v) => setRole(v)}
            options={roleOptions}
            style={{ width: 180 }}
          />
          <Button onClick={() => void usersQuery.refetch()} loading={usersQuery.isFetching}>
            刷新
          </Button>
        </Space>

        <Table<AdminUserRow>
          rowKey="id"
          size="small"
          loading={usersQuery.isLoading}
          columns={columns}
          dataSource={rows}
          pagination={{ pageSize: 10, showTotal: (total) => `共 ${total} 名用户` }}
        />
      </Card>

      <Modal
        title={editing ? `修改角色 · ${editing.displayName ?? editing.username ?? ''}` : '修改角色'}
        open={editing !== null}
        onCancel={() => setEditing(null)}
        onOk={() => {
          if (editing) rolesMutation.mutate({ id: editing.id, roles });
        }}
        okText="保存"
        cancelText="取消"
        confirmLoading={rolesMutation.isPending}
        okButtonProps={{ disabled: roles.length === 0 }}
        destroyOnHidden
        styles={{ body: { paddingTop: 8 } }}
      >
        <Form layout="vertical">
          <Form.Item label="角色（至少一个）" required>
            <Select
              mode="multiple"
              value={roles}
              onChange={(v) => setRoles(v)}
              options={roleOptions}
              placeholder="选择该用户承担的角色"
            />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}
