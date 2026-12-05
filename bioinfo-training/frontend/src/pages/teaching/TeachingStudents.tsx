import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Card, Empty, Input, Progress, Space, Table, Tag } from 'antd';
import type { TableColumnsType } from 'antd';
import { SearchOutlined } from '@ant-design/icons';
import { api } from '../../services/api';

interface StudentRow {
  id: string;
  username: string;
  displayName: string;
  email: string;
  status: string;
  lastLoginAt?: string | null;
  studentNo?: string | null;
  major?: string | null;
  grade?: string | null;
  institution?: string | null;
  enrolledCourses: number;
  averageProgress: number;
  submissionCount: number;
}

function statusTag(status: string) {
  if (status === 'active') return <Tag color="green">正常</Tag>;
  if (status === 'suspended') return <Tag color="orange">已停用</Tag>;
  if (status === 'disabled') return <Tag color="red">已禁用</Tag>;
  return <Tag>{status || '-'}</Tag>;
}

function dash(value?: string | null) {
  return value ? value : <span className="bio-muted">-</span>;
}

export default function TeachingStudentsPage() {
  const [keyword, setKeyword] = useState('');

  const studentsQuery = useQuery({
    queryKey: ['teaching', 'students', keyword],
    queryFn: () => api.teachingStudents({ keyword }),
  });

  const rows = studentsQuery.data?.items ?? [];
  const total = studentsQuery.data?.total ?? rows.length;

  const columns: TableColumnsType<StudentRow> = [
    { title: '姓名', dataIndex: 'displayName', width: 120 },
    {
      title: '学号',
      dataIndex: 'studentNo',
      width: 130,
      render: (v?: string | null) =>
        v ? <span className="bio-mono">{v}</span> : <span className="bio-muted">-</span>,
    },
    { title: '专业', dataIndex: 'major', width: 160, render: dash },
    { title: '年级', dataIndex: 'grade', width: 100, render: dash },
    {
      title: '邮箱',
      dataIndex: 'email',
      ellipsis: true,
      render: (v: string) => <span className="bio-mono">{v}</span>,
    },
    { title: '选课数', dataIndex: 'enrolledCourses', width: 90, align: 'right' },
    {
      title: '平均进度',
      dataIndex: 'averageProgress',
      width: 160,
      render: (v: number) => (
        <Progress percent={Math.round(v ?? 0)} size="small" />
      ),
    },
    { title: '提交数', dataIndex: 'submissionCount', width: 90, align: 'right' },
    {
      title: '状态',
      dataIndex: 'status',
      width: 100,
      render: (v: string) => statusTag(v),
    },
    {
      title: '最近登录',
      dataIndex: 'lastLoginAt',
      width: 190,
      render: (v?: string | null) =>
        v ? (
          <span className="bio-mono">{new Date(v).toLocaleString('zh-CN')}</span>
        ) : (
          <span className="bio-muted">从未登录</span>
        ),
    },
  ];

  return (
    <div className="bio-page">
      <div className="bio-page-header">
        <div>
          <h2 className="bio-page-title">学生管理</h2>
          <p className="bio-page-subtitle">查看学生选课、进度与提交情况（只读，不含凭据）</p>
        </div>
        <Space>
          <Input
            allowClear
            value={keyword}
            placeholder="按姓名 / 邮箱 / 学号搜索"
            prefix={<SearchOutlined />}
            style={{ width: 260 }}
            onChange={(e) => setKeyword(e.target.value)}
          />
        </Space>
      </div>

      <Card size="small" title={`共 ${total} 名学生`}>
        <Table<StudentRow>
          rowKey="id"
          size="small"
          loading={studentsQuery.isLoading}
          columns={columns}
          dataSource={rows}
          pagination={rows.length > 10 ? { pageSize: 10, showSizeChanger: false } : false}
          locale={{ emptyText: <Empty description="未找到匹配的学生" /> }}
        />
      </Card>

      <Card size="small">
        <div className="bio-muted" style={{ fontSize: 12 }}>
          提示：关键词搜索按姓名、用户名、邮箱、学号与专业进行模糊匹配；学生账号的启用/停用与角色调整由管理员在「系统管理 → 用户管理」中操作。
        </div>
      </Card>
    </div>
  );
}
