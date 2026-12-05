import { useMemo } from 'react';
import {
  Alert,
  Button,
  Card,
  Empty,
  Progress,
  Space,
  Table,
  Tag,
  Typography,
} from 'antd';
import type { TableColumnsType } from 'antd';
import { useQuery } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { api } from '../services/api';
import { progressStatusText, enrollmentStatusText } from '../app/labels';

interface ProgressRow {
  id?: string;
  entityType: string;
  entityId: string;
  status: string;
  progress: number;
  score?: number | null;
  completedAt?: string | null;
}

interface EnrollmentRow {
  courseId: string;
  status: string;
  progress: number;
  enrolledAt?: string | null;
}

interface SubmissionRow {
  id: string;
  assignmentId: string;
  status: string;
  score?: number | null;
  attempt?: number | null;
  submittedAt?: string | null;
}

const entityTypeLabels: Record<string, string> = {
  course: '课程',
  lab: '实验',
  lesson: '课时',
};

const statusLabels: Record<string, string> = {
  in_progress: '进行中',
  completed: '已完成',
  not_started: '未开始',
  submitted: '已提交',
  graded: '已批阅',
  reviewed: '已批阅',
  pending: '待处理',
  rejected: '需重做',
};

function statusTag(status: string) {
  const color =
    status === 'completed' || status === 'graded' || status === 'reviewed'
      ? 'green'
      : status === 'rejected'
        ? 'red'
        : status === 'submitted'
          ? 'blue'
          : 'default';
  return <Tag color={color}>{statusLabels[status] ?? progressStatusText(status)}</Tag>;
}

function enrollmentTag(status: string) {
  const color = status === 'completed' ? 'green' : status === 'dropped' ? 'red' : 'blue';
  return <Tag color={color}>{enrollmentStatusText(status)}</Tag>;
}

function formatTime(value?: string | null): string {
  if (!value) return '—';
  const d = dayjs(value);
  return d.isValid() ? d.format('YYYY-MM-DD HH:mm') : '—';
}

export default function RecordsPage() {
  const { data: progressData, isLoading: loadingProgress, isError: progressError, error: progressErr, refetch: refetchProgress } =
    useQuery({
      queryKey: ['my-progress'],
      queryFn: api.myProgress,
    });

  const { data: submissionData, isLoading: loadingSubmissions, isError: submissionError, error: submissionErr, refetch: refetchSubmissions } =
    useQuery({
      queryKey: ['my-submissions'],
      queryFn: api.mySubmissions,
    });

  const { data: courseData } = useQuery({
    queryKey: ['courses', { mine: true }],
    queryFn: () => api.courses({ mine: true }),
  });

  const courseTitles = useMemo(() => {
    const map = new Map<string, string>();
    (courseData?.items ?? []).forEach((c) => map.set(c.id, c.title));
    return map;
  }, [courseData]);

  const progressRows = (progressData?.progress ?? []) as unknown as ProgressRow[];
  const enrollmentRows = (progressData?.enrollments ?? []) as unknown as EnrollmentRow[];
  const submissionRows = (submissionData?.items ?? []) as unknown as SubmissionRow[];

  const progressColumns: TableColumnsType<ProgressRow> = [
    {
      title: '对象类型',
      dataIndex: 'entityType',
      width: 110,
      render: (v: string) => entityTypeLabels[v] ?? v,
    },
    {
      title: '对象标识',
      dataIndex: 'entityId',
      render: (v: string) => <span className="bio-mono">{v}</span>,
    },
    {
      title: '状态',
      dataIndex: 'status',
      width: 110,
      render: (v: string) => statusTag(v),
    },
    {
      title: '进度',
      dataIndex: 'progress',
      width: 170,
      render: (v: number) => <Progress percent={Math.round(v ?? 0)} size="small" />,
    },
    {
      title: '得分',
      dataIndex: 'score',
      width: 90,
      render: (v?: number | null) => (v === null || v === undefined ? '—' : v),
    },
    {
      title: '完成时间',
      dataIndex: 'completedAt',
      width: 160,
      render: (v?: string | null) => formatTime(v),
    },
  ];

  const enrollmentColumns: TableColumnsType<EnrollmentRow> = [
    {
      title: '课程',
      dataIndex: 'courseId',
      render: (v: string) => (
        <span>
          {courseTitles.get(v) ?? '未知课程'}
          <div className="bio-muted bio-mono" style={{ fontSize: 12 }}>
            {v}
          </div>
        </span>
      ),
    },
    {
      title: '状态',
      dataIndex: 'status',
      width: 110,
      render: (v: string) => enrollmentTag(v),
    },
    {
      title: '进度',
      dataIndex: 'progress',
      width: 170,
      render: (v: number) => <Progress percent={Math.round(v ?? 0)} size="small" />,
    },
    {
      title: '选课时间',
      dataIndex: 'enrolledAt',
      width: 160,
      render: (v?: string | null) => formatTime(v),
    },
  ];

  const submissionColumns: TableColumnsType<SubmissionRow> = [
    {
      title: '作业标识',
      dataIndex: 'assignmentId',
      render: (v: string) => <span className="bio-mono">{v}</span>,
    },
    {
      title: '状态',
      dataIndex: 'status',
      width: 110,
      render: (v: string) => statusTag(v),
    },
    {
      title: '得分',
      dataIndex: 'score',
      width: 90,
      render: (v?: number | null) => (v === null || v === undefined ? '—' : v),
    },
    {
      title: '提交次数',
      dataIndex: 'attempt',
      width: 100,
      render: (v?: number | null) => v ?? '—',
    },
    {
      title: '提交时间',
      dataIndex: 'submittedAt',
      width: 160,
      render: (v?: string | null) => formatTime(v),
    },
  ];

  return (
    <div className="bio-page">
      <div className="bio-page-header">
        <div>
          <h1 className="bio-page-title">学习记录</h1>
          <p className="bio-page-subtitle">汇总学习进度、选课情况与作业提交记录，数据来自平台真实流水。</p>
        </div>
      </div>

      <Card size="small" title="学习进度">
        {progressError ? (
          <Alert
            type="error"
            showIcon
            title="学习进度加载失败"
            description={`${progressErr instanceof Error ? progressErr.message : '未知错误'}。请检查网络后重试。`}
            action={
              <Button size="small" onClick={() => void refetchProgress()}>
                重新加载
              </Button>
            }
          />
        ) : (
          <Table<ProgressRow>
            rowKey={(r) => r.id ?? `${r.entityType}-${r.entityId}`}
            size="small"
            loading={loadingProgress}
            columns={progressColumns}
            dataSource={progressRows}
            pagination={{ pageSize: 10, hideOnSinglePage: true }}
            locale={{
              emptyText: <Empty description="暂无学习进度记录" image={Empty.PRESENTED_IMAGE_SIMPLE} />,
            }}
          />
        )}
      </Card>

      <Card size="small" title="选课记录">
        {progressError ? (
          <Alert
            type="error"
            showIcon
            title="选课记录加载失败"
            description={`${progressErr instanceof Error ? progressErr.message : '未知错误'}。请检查网络后重试。`}
            action={
              <Button size="small" onClick={() => void refetchProgress()}>
                重新加载
              </Button>
            }
          />
        ) : (
          <Table<EnrollmentRow>
            rowKey={(r) => r.courseId}
            size="small"
            loading={loadingProgress}
            columns={enrollmentColumns}
            dataSource={enrollmentRows}
            pagination={{ pageSize: 10, hideOnSinglePage: true }}
            locale={{
              emptyText: <Empty description="暂无选课记录" image={Empty.PRESENTED_IMAGE_SIMPLE} />,
            }}
          />
        )}
      </Card>

      <Card size="small" title="我的提交记录">
        {submissionError ? (
          <Alert
            type="error"
            showIcon
            title="提交记录加载失败"
            description={`${submissionErr instanceof Error ? submissionErr.message : '未知错误'}。请检查网络后重试。`}
            action={
              <Button size="small" onClick={() => void refetchSubmissions()}>
                重新加载
              </Button>
            }
          />
        ) : (
          <Table<SubmissionRow>
            rowKey={(r) => r.id}
            size="small"
            loading={loadingSubmissions}
            columns={submissionColumns}
            dataSource={submissionRows}
            pagination={{ pageSize: 10, hideOnSinglePage: true }}
            locale={{
              emptyText: <Empty description="暂无提交记录" image={Empty.PRESENTED_IMAGE_SIMPLE} />,
            }}
          />
        )}
      </Card>

      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
        <Space size={4}>
          <span>记录口径：</span>
          <span>学习进度来自 learning_progress，提交记录包含批阅得分与提交次数。</span>
        </Space>
      </Typography.Text>
    </div>
  );
}
