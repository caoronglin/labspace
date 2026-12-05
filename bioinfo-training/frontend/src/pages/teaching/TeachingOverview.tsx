import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Card, Empty, Statistic, Table, Tag, Typography } from 'antd';
import type { TableColumnsType } from 'antd';
import { api } from '../../services/api';

interface PendingRow {
  id: string;
  title: string;
  courseTitle: string;
  pendingReviewCount: number;
  submissionCount: number;
  dueAt?: string | null;
  status: string;
}

function statusTag(status: string) {
  if (status === 'published') return <Tag color="green">已发布</Tag>;
  if (status === 'draft') return <Tag>草稿</Tag>;
  if (status === 'archived') return <Tag color="default">已归档</Tag>;
  return <Tag>{status || '-'}</Tag>;
}

export default function TeachingOverviewPage() {
  const overviewQuery = useQuery({
    queryKey: ['teaching', 'overview'],
    queryFn: api.teachingOverview,
  });
  const assignmentsQuery = useQuery({
    queryKey: ['teaching', 'assignments'],
    queryFn: api.teachingAssignments,
  });
  const coursesQuery = useQuery({
    queryKey: ['teaching', 'courses'],
    queryFn: api.teachingCourses,
  });

  const overview = overviewQuery.data;

  const courseTitleMap = useMemo(() => {
    const map = new Map<string, string>();
    (coursesQuery.data?.items ?? []).forEach((c) => map.set(c.id, c.title));
    return map;
  }, [coursesQuery.data]);

  const pendingRows = useMemo<PendingRow[]>(
    () =>
      (assignmentsQuery.data?.items ?? [])
        .filter((a) => (a.pendingReviewCount ?? 0) > 0)
        .map((a) => ({
          id: a.id,
          title: a.title,
          courseTitle: a.courseId ? (courseTitleMap.get(a.courseId) ?? '-') : '-',
          pendingReviewCount: a.pendingReviewCount ?? 0,
          submissionCount: a.submissionCount ?? 0,
          dueAt: a.dueAt ?? null,
          status: a.status,
        })),
    [assignmentsQuery.data, courseTitleMap],
  );

  const columns: TableColumnsType<PendingRow> = [
    { title: '作业标题', dataIndex: 'title', ellipsis: true },
    { title: '关联课程', dataIndex: 'courseTitle', width: 200, ellipsis: true },
    {
      title: '待批阅',
      dataIndex: 'pendingReviewCount',
      width: 90,
      align: 'right',
      render: (v: number) => (v > 0 ? <Tag color="orange">{v}</Tag> : <span className="bio-muted">0</span>),
    },
    { title: '总提交', dataIndex: 'submissionCount', width: 90, align: 'right' },
    {
      title: '截止时间',
      dataIndex: 'dueAt',
      width: 190,
      render: (v?: string | null) =>
        v ? <span className="bio-mono">{new Date(v).toLocaleString('zh-CN')}</span> : <span className="bio-muted">-</span>,
    },
    { title: '状态', dataIndex: 'status', width: 110, render: (v: string) => statusTag(v) },
  ];

  const loading =
    overviewQuery.isLoading || assignmentsQuery.isLoading || coursesQuery.isLoading;

  return (
    <div className="bio-page">
      <div className="bio-page-header">
        <div>
          <h2 className="bio-page-title">教学概览</h2>
          <p className="bio-page-subtitle">课程、实验、作业与学生提交的实时统计</p>
        </div>
      </div>

      <div className="bio-stat-row">
        <Card size="small" loading={overviewQuery.isLoading}>
          <Statistic title="学生数" value={overview?.students ?? '-'} />
        </Card>
        <Card size="small" loading={overviewQuery.isLoading}>
          <Statistic title="课程数" value={overview?.courses ?? '-'} />
        </Card>
        <Card size="small" loading={overviewQuery.isLoading}>
          <Statistic title="实验数" value={overview?.labs ?? '-'} />
        </Card>
        <Card size="small" loading={overviewQuery.isLoading}>
          <Statistic title="已发布作业" value={overview?.publishedAssignments ?? '-'} />
        </Card>
        <Card size="small" loading={overviewQuery.isLoading}>
          <Statistic title="待批阅数" value={overview?.pendingReviews ?? '-'} />
        </Card>
        <Card size="small" loading={overviewQuery.isLoading}>
          <Statistic
            title="提交文件占用空间"
            value={overview?.submissionStorageText ?? '-'}
            styles={{ content: { fontSize: 20 } }}
          />
        </Card>
      </div>

      <Card
        title="待批阅作业"
        size="small"
        extra={
          <Typography.Text type="secondary" className="bio-muted">
            共 {pendingRows.length} 个作业有待处理提交
          </Typography.Text>
        }
      >
        <Table<PendingRow>
          rowKey="id"
          size="small"
          loading={loading}
          columns={columns}
          dataSource={pendingRows}
          pagination={pendingRows.length > 10 ? { pageSize: 10 } : false}
          locale={{ emptyText: <Empty description="暂无待批阅的作业" /> }}
        />
      </Card>
    </div>
  );
}
