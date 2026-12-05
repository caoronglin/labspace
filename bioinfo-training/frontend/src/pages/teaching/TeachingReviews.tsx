import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  App,
  Button,
  Card,
  Descriptions,
  Drawer,
  Empty,
  Flex,
  Input,
  InputNumber,
  Popconfirm,
  Skeleton,
  Space,
  Tag,
  Typography,
} from 'antd';
import { DownloadOutlined, RobotOutlined } from '@ant-design/icons';
import { api } from '../../services/api';

export default function TeachingReviewsPage() {
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const [activeId, setActiveId] = useState<string | null>(null);
  const [score, setScore] = useState<number | null>(null);
  const [feedback, setFeedback] = useState('');

  const submissionsQuery = useQuery({
    queryKey: ['submissions', 'all'],
    queryFn: () => api.submissions({}),
  });
  const studentsQuery = useQuery({
    queryKey: ['teaching', 'students', ''],
    queryFn: () => api.teachingStudents({}),
  });
  const assignmentsQuery = useQuery({
    queryKey: ['assignments'],
    queryFn: () => api.assignments(),
  });

  const studentNameMap = useMemo(() => {
    const map = new Map<string, string>();
    (studentsQuery.data?.items ?? []).forEach((s) =>
      map.set(s.id, s.displayName || s.username),
    );
    return map;
  }, [studentsQuery.data]);

  const assignmentTitleMap = useMemo(() => {
    const map = new Map<string, string>();
    (assignmentsQuery.data?.items ?? []).forEach((a) => map.set(a.id, a.title));
    return map;
  }, [assignmentsQuery.data]);

  const pendingList = useMemo(
    () => (submissionsQuery.data?.items ?? []).filter((s) => s.status === 'submitted'),
    [submissionsQuery.data],
  );

  const active = useMemo(
    () => pendingList.find((s) => s.id === activeId) ?? null,
    [pendingList, activeId],
  );

  const reviewMutation = useMutation({
    mutationFn: (body: { id: string; status: 'reviewed' | 'returned' }) =>
      api.reviewSubmission(body.id, {
        status: body.status,
        score: score ?? undefined,
        feedback: feedback.trim() ? feedback.trim() : undefined,
      }),
    onSuccess: (_data, variables) => {
      message.success(variables.status === 'reviewed' ? '已通过该提交' : '已退回该提交');
      setActiveId(null);
      setScore(null);
      setFeedback('');
      void queryClient.invalidateQueries({ queryKey: ['submissions'] });
      void queryClient.invalidateQueries({ queryKey: ['teaching', 'assignments'] });
      void queryClient.invalidateQueries({ queryKey: ['teaching', 'overview'] });
    },
    onError: (error: Error) => message.error(error.message),
  });

  const autoGradeMutation = useMutation({
    mutationFn: (id: string) => api.autoGradeSubmission(id),
    onSuccess: (data) => {
      setScore(data.grading.score);
      setFeedback(data.grading.feedback);
      message.success(
        `自动批改完成：${data.grading.score}/${data.grading.maxScore}（仍需教师确认）`,
      );
      void queryClient.invalidateQueries({ queryKey: ['submissions'] });
      void queryClient.invalidateQueries({ queryKey: ['teaching', 'assignments'] });
    },
    onError: (error: Error) => message.error(error.message),
  });

  const autoReview = useMemo(
    () => active?.reviews.find((item) => item.source === 'auto') ?? null,
    [active],
  );

  const openDetail = (id: string) => {
    setActiveId(id);
    const auto = submissionsQuery.data?.items
      .find((item) => item.id === id)
      ?.reviews.find((review) => review.source === 'auto');
    setScore(auto?.score ?? null);
    setFeedback(auto?.feedback ?? '');
  };

  return (
    <div className="bio-page">
      <div className="bio-page-header">
        <div>
          <h2 className="bio-page-title">作业批阅</h2>
          <p className="bio-page-subtitle">
            待批阅提交 {pendingList.length} 份，评分与反馈仅对教师可见
          </p>
        </div>
      </div>

      <Card size="small" title="待批阅队列">
        {submissionsQuery.isLoading ? (
          <Skeleton active paragraph={{ rows: 3 }} />
        ) : pendingList.length === 0 ? (
          <Empty description="当前没有待批阅的提交" />
        ) : (
          <Space orientation="vertical" size={8} style={{ width: '100%' }}>
            {pendingList.map((item) => (
              <Card
                key={item.id}
                size="small"
                hoverable
                role="button"
                tabIndex={0}
                onClick={() => openDetail(item.id)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    openDetail(item.id);
                  }
                }}
                title={
                  <Space>
                    <span>{studentNameMap.get(item.userId) ?? item.userId}</span>
                    <Typography.Text type="secondary" className="bio-muted">
                      {assignmentTitleMap.get(item.assignmentId) ?? item.assignmentId}
                    </Typography.Text>
                  </Space>
                }
                extra={
                  <Space>
                    <Tag color="orange">待批阅</Tag>
                    <Button type="link" size="small">
                      查看详情
                    </Button>
                  </Space>
                }
              >
                <span className="bio-mono">
                  提交时间：
                  {item.submittedAt
                    ? new Date(item.submittedAt).toLocaleString('zh-CN')
                    : '-'}
                  {' · '}
                  附件 {item.files.length} 个
                </span>
              </Card>
            ))}
          </Space>
        )}
      </Card>

      <Drawer
        title="提交详情与批阅"
        size={560}
        open={active !== null}
        onClose={() => setActiveId(null)}
        destroyOnHidden
        extra={
          active ? (
            <Space>
              <Button
                icon={<RobotOutlined />}
                loading={autoGradeMutation.isPending}
                onClick={() => autoGradeMutation.mutate(active.id)}
              >
                自动批改
              </Button>
              <Popconfirm
                title="退回该提交"
                description="提交将退回学生，学生可重新提交。确认退回？"
                okText="确认退回"
                cancelText="取消"
                onConfirm={() =>
                  reviewMutation.mutate({ id: active.id, status: 'returned' })
                }
              >
                <Button danger>退回</Button>
              </Popconfirm>
              <Popconfirm
                title="通过该提交"
                description="提交将标记为已批阅并计入成绩。确认通过？"
                okText="确认通过"
                cancelText="取消"
                onConfirm={() =>
                  reviewMutation.mutate({ id: active.id, status: 'reviewed' })
                }
              >
                <Button type="primary" loading={reviewMutation.isPending}>
                  通过
                </Button>
              </Popconfirm>
            </Space>
          ) : null
        }
      >
        {active ? (
          <Space orientation="vertical" size={16} style={{ width: '100%' }}>
            <Descriptions
              size="small"
              column={1}
              bordered
              items={[
                {
                  key: 'student',
                  label: '学生',
                  children: studentNameMap.get(active.userId) ?? active.userId,
                },
                {
                  key: 'assignment',
                  label: '作业',
                  children: assignmentTitleMap.get(active.assignmentId) ?? active.assignmentId,
                },
                {
                  key: 'submittedAt',
                  label: '提交时间',
                  children: (
                    <span className="bio-mono">
                      {active.submittedAt
                        ? new Date(active.submittedAt).toLocaleString('zh-CN')
                        : '-'}
                    </span>
                  ),
                },
                {
                  key: 'attempt',
                  label: '提交次数',
                  children: active.attempt ?? '-',
                },
                {
                  key: 'notes',
                  label: '学生备注',
                  children: active.notes || <span className="bio-muted">无</span>,
                },
              ]}
            />

            {autoReview ? (
              <Alert
                type={autoReview.status === 'reviewed' ? 'info' : 'warning'}
                showIcon
                title={`自动批改建议：${autoReview.score ?? '-'} 分（最终成绩以教师确认为准）`}
                description={
                  <span style={{ whiteSpace: 'pre-wrap' }}>{autoReview.feedback || '无详情'}</span>
                }
              />
            ) : null}

            <div>
              <Typography.Text strong>附件列表</Typography.Text>
              {active.files.length === 0 ? (
                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="无附件" />
              ) : (
                <Space orientation="vertical" size={4} style={{ width: '100%' }}>
                  {active.files.map((file) => (
                    <Flex key={file.id} align="center" justify="space-between" gap={8}>
                      <Space orientation="vertical" size={0}>
                        <span className="bio-mono">{file.filename}</span>
                        <Typography.Text type="secondary" className="bio-muted">
                          {(file.sizeBytes / 1024).toFixed(1)} KB
                        </Typography.Text>
                      </Space>
                      <Button
                        type="link"
                        size="small"
                        icon={<DownloadOutlined />}
                        href={api.submissionFileUrl(active.id, file.id)}
                        target="_blank"
                        rel="noreferrer"
                      >
                        下载
                      </Button>
                    </Flex>
                  ))}
                </Space>
              )}
            </div>

            <Card size="small" title="评分与反馈">
              <Space orientation="vertical" size={12} style={{ width: '100%' }}>
                <Space>
                  <Typography.Text>评分</Typography.Text>
                  <InputNumber
                    min={0}
                    max={1000}
                    value={score}
                    placeholder="0 - 1000"
                    onChange={(v) => setScore(v)}
                    style={{ width: 160 }}
                  />
                </Space>
                <Input.TextArea
                  rows={5}
                  value={feedback}
                  onChange={(e) => setFeedback(e.target.value)}
                  placeholder="填写批阅反馈，会随批阅结果一并记录"
                  maxLength={2000}
                  showCount
                />
              </Space>
            </Card>
          </Space>
        ) : null}
      </Drawer>
    </div>
  );
}
