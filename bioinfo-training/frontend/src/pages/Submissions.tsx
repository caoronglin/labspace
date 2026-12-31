import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Alert,
  App,
  Button,
  Card,
  Descriptions,
  Drawer,
  Empty,
  Input,
  InputNumber,
  Segmented,
  Select,
  Skeleton,
  Space,
  Table,
  Tag,
  Typography,
  Upload,
} from 'antd';
import type { UploadFile } from 'antd';
import type { TableColumnsType } from 'antd';
import { DownloadOutlined, InboxOutlined, SendOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../services/api';
import type { AssignmentSummary, Submission } from '../services/api';
import { useAuth } from '../app/AuthContext';

const { TextArea } = Input;

const STATUS_META: Record<string, { color: string; label: string }> = {
  draft: { color: 'default', label: '草稿' },
  submitted: { color: 'blue', label: '已提交' },
  reviewed: { color: 'green', label: '已批阅' },
  returned: { color: 'orange', label: '已退回' },
};

function statusMeta(status: string) {
  return STATUS_META[status] ?? { color: 'default', label: status };
}

function formatBytes(bytes?: number): string {
  if (!bytes || bytes < 0) return '-';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index += 1;
  }
  return `${value.toFixed(index === 0 ? 0 : 1)} ${units[index]}`;
}

function formatTime(value?: string | null): string {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}

export default function SubmissionsPage() {
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const { isReviewer } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const labId = searchParams.get('labId');
  const requestedAssignmentId = searchParams.get('assignmentId');

  const [view, setView] = useState<'mine' | 'pending'>('mine');
  const [assignmentId, setAssignmentId] = useState<string | undefined>(undefined);
  const [notes, setNotes] = useState('');
  const [fileList, setFileList] = useState<UploadFile[]>([]);
  const [reviewing, setReviewing] = useState<Submission | null>(null);
  const [score, setScore] = useState<number | null>(null);
  const [feedback, setFeedback] = useState('');

  const assignmentsQuery = useQuery({
    queryKey: ['assignments'],
    queryFn: () => api.assignments(),
  });

  const mineQuery = useQuery({
    queryKey: ['submissions', 'mine'],
    queryFn: () => api.submissions({ mine: true }),
  });

  const allQuery = useQuery({
    queryKey: ['submissions', 'all'],
    queryFn: () => api.submissions(),
    enabled: isReviewer,
  });

  const assignments = assignmentsQuery.data?.items ?? [];

  const assignmentOptions = useMemo(() => {
    let list = assignments;
    if (requestedAssignmentId) list = list.filter((item) => item.id === requestedAssignmentId);
    else if (labId) list = list.filter((item) => item.labId === labId);
    return list.map((item) => ({
      value: item.id,
      label: item.title,
    }));
  }, [assignments, labId, requestedAssignmentId]);

  useEffect(() => {
    if (assignmentId && assignmentOptions.some((option) => option.value === assignmentId)) return;
    setAssignmentId(assignmentOptions[0]?.value);
  }, [assignmentOptions, assignmentId]);

  const assignmentMap = useMemo(() => {
    const map = new Map<string, AssignmentSummary>();
    assignments.forEach((item) => map.set(item.id, item));
    return map;
  }, [assignments]);

  const pendingItems = useMemo(
    () => (allQuery.data?.items ?? []).filter((item) => item.status === 'submitted'),
    [allQuery.data],
  );

  const createMutation = useMutation({
    mutationFn: (payload: { assignmentId: string; notes: string; files: File[] }) =>
      api.createSubmission(payload.assignmentId, payload.notes, payload.files),
    onMutate: () => {
      message.loading({ key: 'submit', content: '正在上传文件并提交…', duration: 0 });
    },
    onSuccess: (submission) => {
      const autoReviewed = submission.reviews.some((review) => review.source === 'auto');
      message.success({
        key: 'submit',
        content: autoReviewed ? '提交成功，自动检查已完成，等待教师确认' : '提交成功，等待教师批阅',
      });
      setFileList([]);
      setNotes('');
      void queryClient.invalidateQueries({ queryKey: ['submissions'] });
    },
    onError: (error: unknown) => {
      message.error({
        key: 'submit',
        content: error instanceof Error ? error.message : '提交失败，请检查网络后重试',
        duration: 5,
      });
    },
  });

  const reviewMutation = useMutation({
    mutationFn: (payload: { id: string; status: 'reviewed' | 'returned' }) =>
      api.reviewSubmission(payload.id, {
        status: payload.status,
        score: score ?? undefined,
        feedback: feedback.trim() || undefined,
      }),
    onSuccess: (_result, variables) => {
      message.success(variables.status === 'reviewed' ? '已通过该提交' : '已退回该提交');
      setReviewing(null);
      setScore(null);
      setFeedback('');
      void queryClient.invalidateQueries({ queryKey: ['submissions'] });
    },
    onError: (error: unknown) => {
      message.error(error instanceof Error ? error.message : '批阅失败');
    },
  });

  const selectedAssignment = assignmentId ? assignmentMap.get(assignmentId) : undefined;
  const requiredFiles = useMemo(() => selectedAssignment?.requiredFiles ?? [], [selectedAssignment]);
  const uploadRules = selectedAssignment?.uploadRules ?? {maxFileBytes:256*1024**2,maxTotalBytes:512*1024**2,maxFiles:20,acceptedFormats:[]};
  const fileKey = (value: string) => (value.trim().split(/[\\/]/).pop() || '').toLowerCase();

  /** 与服务端评分使用相同的文件名规则，不接受仅包含要求名的伪匹配。 */
  const missingRequiredFiles = useMemo(() => {
    const names = new Set(fileList.map((item) => fileKey(item.name)));
    return requiredFiles.filter((name) => !names.has(fileKey(name)));
  }, [fileList, requiredFiles]);

  const handleSubmit = () => {
    if (!assignmentId) {
      message.warning('请先选择作业');
      return;
    }
    const files: File[] = [];
    fileList.forEach((item) => {
      if (item.originFileObj) files.push(item.originFileObj);
    });
    if (files.length === 0 && !notes.trim()) {
      message.warning('请上传结果文件或填写作业说明');
      return;
    }
    if (files.length > uploadRules.maxFiles || files.reduce((total, f) => total+f.size,0) > uploadRules.maxTotalBytes) {
      message.error('附件数量或总大小超出本次提交限制');
      return;
    }
    const names = files.map((f) => fileKey(f.name));
    if (new Set(names).size !== names.length) {
      message.error('同次提交不能包含同名附件');
      return;
    }
    if (files.some((file) => file.size>uploadRules.maxFileBytes || (uploadRules.acceptedFormats.length && !uploadRules.acceptedFormats.some((ext) => file.name.toLowerCase().endsWith(ext))))) {
      message.error('有附件的格式或大小不符合所选作业要求');
      return;
    }
    if (missingRequiredFiles.length > 0) {
      message.error(`还缺少 ${missingRequiredFiles.length} 个必交文件，请先补齐后再提交`);
      return;
    }
    createMutation.mutate({ assignmentId, notes: notes.trim(), files });
  };

  const handleResubmit = (submission: Submission) => {
    setView('mine');
    setAssignmentId(submission.assignmentId);
    setNotes('');
    setFileList([]);
    window.setTimeout(() => document.getElementById('submission-form')?.scrollIntoView({ behavior: 'smooth' }), 0);
  };

  const myColumns: TableColumnsType<Submission> = [
    {
      title: '作业',
      dataIndex: 'assignmentId',
      key: 'assignmentId',
      render: (value: string) => assignmentMap.get(value)?.title ?? value,
    },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      width: 110,
      render: (value: string) => {
        const meta = statusMeta(value);
        return <Tag color={meta.color}>{meta.label}</Tag>;
      },
    },
    {
      title: '得分',
      dataIndex: 'score',
      key: 'score',
      width: 90,
      align: 'right',
      render: (value?: number) => (value === undefined || value === null ? '-' : value),
    },
    {
      title: '提交时间',
      dataIndex: 'submittedAt',
      key: 'submittedAt',
      width: 160,
      render: (value?: string | null) => formatTime(value),
    },
    {
      title: '附件',
      key: 'files',
      render: (_: unknown, record) =>
        record.files.length === 0 ? (
          <Typography.Text type="secondary">无</Typography.Text>
        ) : (
          <Space orientation="vertical" size={0}>
            {record.files.map((file) => (
              <a
                key={file.id}
                href={api.submissionFileUrl(record.id, file.id)}
                download={file.filename}
                className="bio-mono"
                style={{ fontSize: 12 }}
              >
                <DownloadOutlined /> {file.filename}（{formatBytes(file.sizeBytes)}）
              </a>
            ))}
          </Space>
        ),
    },
    {
      title: '操作',
      key: 'action',
      width: 110,
      render: (_: unknown, record) =>
        record.status === 'returned' ? (
          <Button size="small" type="primary" onClick={() => handleResubmit(record)}>
            重新提交
          </Button>
        ) : null,
    },
  ];

  const pendingColumns: TableColumnsType<Submission> = [
    {
      title: '作业',
      dataIndex: 'assignmentId',
      key: 'assignmentId',
      render: (value: string) => assignmentMap.get(value)?.title ?? value,
    },
    {
      title: '提交人',
      dataIndex: 'userId',
      key: 'userId',
      width: 200,
      render: (value: string) => <span className="bio-mono">{value.slice(0, 8)}</span>,
    },
    {
      title: '提交时间',
      dataIndex: 'submittedAt',
      key: 'submittedAt',
      width: 160,
      render: (value?: string | null) => formatTime(value),
    },
    {
      title: '附件数',
      key: 'files',
      width: 90,
      align: 'right',
      render: (_: unknown, record) => record.files.length,
    },
    {
      title: '操作',
      key: 'action',
      width: 110,
      render: (_: unknown, record) => (
        <Button
          size="small"
          type="link"
          onClick={() => {
            setReviewing(record);
            setScore(record.score ?? null);
            setFeedback('');
          }}
        >
          批阅
        </Button>
      ),
    },
  ];

  const reviewingAssignment = reviewing ? assignmentMap.get(reviewing.assignmentId) : undefined;
  const maxScore = reviewingAssignment?.maxScore ?? 100;

  return (
    <div className="bio-page">
      <div className="bio-page-header">
        <div>
          <h1 className="bio-page-title">提交中心</h1>
        </div>
        {isReviewer ? (
          <Segmented
            value={view}
            onChange={(value) => setView(value as 'mine' | 'pending')}
            options={[
              { value: 'mine', label: '我的提交' },
              { value: 'pending', label: `待批阅${pendingItems.length ? ` (${pendingItems.length})` : ''}` },
            ]}
          />
        ) : null}
      </div>

      {view === 'pending' && isReviewer ? (
        <Card size="small" title="待批阅的提交">
          {allQuery.isPending ? (
            <Skeleton active paragraph={{ rows: 4 }} />
          ) : allQuery.isError ? (
            <Alert
              type="error"
              showIcon
              title={allQuery.error instanceof Error ? allQuery.error.message : '加载失败'}
              action={
                <Button size="small" onClick={() => void allQuery.refetch()}>
                  重试
                </Button>
              }
            />
          ) : pendingItems.length === 0 ? (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无待批阅的提交" />
          ) : (
            <Table<Submission>
              rowKey="id"
              size="small"
              columns={pendingColumns}
              dataSource={pendingItems}
              pagination={{ pageSize: 10 }}
            />
          )}
        </Card>
      ) : (
        <>
          <Card id="submission-form" size="small" title="提交作业">
            {assignmentsQuery.isPending ? (
              <Skeleton active paragraph={{ rows: 4 }} />
            ) : assignmentsQuery.isError ? (
              <Alert
                type="error"
                showIcon
                title={
                  assignmentsQuery.error instanceof Error ? assignmentsQuery.error.message : '加载失败'
                }
                action={
                  <Button size="small" onClick={() => void assignmentsQuery.refetch()}>
                    重试
                  </Button>
                }
              />
            ) : assignmentOptions.length === 0 ? (
              // 空状态要给出**下一步**，而不是一句"没有"。
              // 最常见的原因是带了 ?labId= 过滤但该实验下没有作业 ——
              // 这时"回到全部作业"就能立刻解决，不用去问老师。
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description={
                  labId || requestedAssignmentId
                    ? "当前筛选下没有可提交的作业，可能作业还没发布，或你尚未加入相关课程。"
                    : '当前没有可提交的作业，可能还没到发布时间，或你尚未加入相关课程。'
                }
              >
                <Space orientation="vertical" size={8} align="center">
                  {labId || requestedAssignmentId ? (
                    <Button
                      size="small"
                      onClick={() => {
                        const next = new URLSearchParams(searchParams);
                        next.delete('labId');
                        next.delete('assignmentId');
                        setSearchParams(next, { replace: true });
                      }}
                    >
                      查看全部作业
                    </Button>
                  ) : null}
                  <Button size="small" onClick={() => void assignmentsQuery.refetch()}>
                    刷新
                  </Button>
                </Space>
              </Empty>
            ) : (
              <Space orientation="vertical" size={12} style={{ width: '100%' }}>
                <div>
                  <Typography.Text strong style={{ fontSize: 13 }}>
                    选择作业
                  </Typography.Text>
                  <Select
                    placeholder="请选择作业"
                    value={assignmentId}
                    onChange={(value) => setAssignmentId(value)}
                    options={assignmentOptions}
                    style={{ width: '100%', marginTop: 6 }}
                  />
                  {assignmentId && assignmentMap.get(assignmentId)?.description ? (
                    <Typography.Paragraph
                      type="secondary"
                      style={{ fontSize: 12, marginTop: 6, marginBottom: 0 }}
                    >
                      {assignmentMap.get(assignmentId)?.description}
                    </Typography.Paragraph>
                  ) : null}
                  {requiredFiles.length > 0 ? (
                    <div style={{ marginTop: 8 }}>
                      <Typography.Text strong style={{ fontSize: 13 }}>
                        必交文件
                      </Typography.Text>
                      <Space orientation="vertical" size={4} style={{ width: '100%', marginTop: 6 }}>
                        {requiredFiles.map((file) => {
                          const uploaded = fileList.some((item) => fileKey(item.name) === fileKey(file));
                          return (
                            <Space size={6} key={file}>
                              <Tag color={uploaded ? 'green' : 'orange'}>
                                {uploaded ? '已上传' : '待上传'}
                              </Tag>
                              <span className="bio-mono" style={{ fontSize: 12 }}>
                                {file}
                              </span>
                            </Space>
                          );
                        })}
                      </Space>
                    </div>
                  ) : null}
                  {missingRequiredFiles.length > 0 ? (
                    <Alert
                      type="warning"
                      showIcon
                      style={{ marginTop: 10 }}
                      title={`还缺少 ${missingRequiredFiles.length} 个必交文件`}
                      description={
                        <span style={{ fontSize: 12 }}>
                          缺少：{missingRequiredFiles.join('、')}。请先上传这些文件再提交。
                        </span>
                      }
                    />
                  ) : null}
                </div>

                <div>
                  <Typography.Text strong style={{ fontSize: 13 }}>
                    结果文件
                  </Typography.Text>
                  <Upload.Dragger
                    multiple
                    accept={uploadRules.acceptedFormats.join(',') || undefined}
                    fileList={fileList}
                    beforeUpload={(file) => {
                      if (file.size > uploadRules.maxFileBytes || (uploadRules.acceptedFormats.length && !uploadRules.acceptedFormats.some((ext) => file.name.toLowerCase().endsWith(ext)))) {
                        message.error(`${file.name} 的格式或大小不符合要求`);
                        return Upload.LIST_IGNORE;
                      }
                      return false;
                    }}
                    onChange={({ fileList: next }) => {
                      if (next.length > uploadRules.maxFiles) { message.warning(`最多选择 ${uploadRules.maxFiles} 个附件`); return; }
                      setFileList(next);
                    }}
                    style={{ marginTop: 6 }}
                  >
                    <p className="ant-upload-drag-icon">
                      <InboxOutlined />
                    </p>
                    <p className="ant-upload-text">点击或拖拽文件到此处上传</p>
                    <p className="ant-upload-hint">单文件 {formatBytes(uploadRules.maxFileBytes)}，累计 {formatBytes(uploadRules.maxTotalBytes)}，最多 {uploadRules.maxFiles} 个附件{uploadRules.acceptedFormats.length ? `；格式：${uploadRules.acceptedFormats.join('、')}` : ''}</p>
                  </Upload.Dragger>
                </div>

                <div>
                  <Typography.Text strong style={{ fontSize: 13 }}>
                    备注
                  </Typography.Text>
                  <TextArea
                    rows={3}
                    value={notes}
                    onChange={(event) => setNotes(event.target.value)}
                    placeholder="说明运行环境、关键参数与结论（可选）"
                    style={{ marginTop: 6 }}
                  />
                </div>

                <Button
                  type="primary"
                  icon={<SendOutlined />}
                  loading={createMutation.isPending}
                  onClick={handleSubmit}
                >
                  提交
                </Button>
              </Space>
            )}
          </Card>

          <Card size="small" title="我的提交记录">
            {mineQuery.isPending ? (
              <Skeleton active paragraph={{ rows: 4 }} />
            ) : mineQuery.isError ? (
              <Alert
                type="error"
                showIcon
                title={mineQuery.error instanceof Error ? mineQuery.error.message : '加载失败'}
                action={
                  <Button size="small" onClick={() => void mineQuery.refetch()}>
                    重试
                  </Button>
                }
              />
            ) : (mineQuery.data?.items.length ?? 0) === 0 ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="还没有提交记录" />
            ) : (
              <Table<Submission>
                rowKey="id"
                size="small"
                columns={myColumns}
                dataSource={mineQuery.data?.items ?? []}
                pagination={{ pageSize: 10 }}
                expandable={{
                  expandedRowRender: (record) => (
                    <div style={{ padding: '4px 8px' }}>
                      {record.notes ? (
                        <Descriptions size="small" column={1} style={{ marginBottom: 8 }}>
                          <Descriptions.Item label="提交备注">{record.notes}</Descriptions.Item>
                        </Descriptions>
                      ) : null}
                      {record.reviews.length === 0 ? (
                        <Typography.Text type="secondary">尚无教师反馈</Typography.Text>
                      ) : (
                        <Space orientation="vertical" size={8} style={{ width: '100%' }}>
                          {record.reviews.map((review) => (
                            <Card size="small" key={review.id} style={{ width: '100%' }}>
                              <Space orientation="vertical" size={2} style={{ width: '100%' }}>
                                <Space size={8}>
                                  <Tag color={statusMeta(review.status).color}>
                                    {statusMeta(review.status).label}
                                  </Tag>
                                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                                    {formatTime(review.createdAt)}
                                  </Typography.Text>
                                  {review.score !== undefined && review.score !== null ? (
                                    <Typography.Text strong>得分 {review.score}</Typography.Text>
                                  ) : null}
                                </Space>
                                <Typography.Paragraph style={{ marginBottom: 0, fontSize: 13 }}>
                                  {review.feedback || '（教师未填写文字反馈）'}
                                </Typography.Paragraph>
                              </Space>
                            </Card>
                          ))}
                        </Space>
                      )}
                    </div>
                  ),
                }}
              />
            )}
          </Card>
        </>
      )}

      <Drawer
        open={Boolean(reviewing)}
        title={reviewing ? `批阅 · ${assignmentMap.get(reviewing.assignmentId)?.title ?? ''}` : ''}
        size={560}
        onClose={() => {
          setReviewing(null);
          setScore(null);
          setFeedback('');
        }}
        extra={
          <Space>
            <Button
              danger
              loading={reviewMutation.isPending}
              onClick={() => {
                if (reviewing) reviewMutation.mutate({ id: reviewing.id, status: 'returned' });
              }}
            >
              退回
            </Button>
            <Button
              type="primary"
              loading={reviewMutation.isPending}
              onClick={() => {
                if (reviewing) reviewMutation.mutate({ id: reviewing.id, status: 'reviewed' });
              }}
            >
              通过
            </Button>
          </Space>
        }
      >
        {reviewing ? (
          <Space orientation="vertical" size={14} style={{ width: '100%' }}>
            <Descriptions size="small" column={1} bordered>
              <Descriptions.Item label="提交编号">
                <span className="bio-mono">{reviewing.id}</span>
              </Descriptions.Item>
              <Descriptions.Item label="提交人">
                <span className="bio-mono">{reviewing.userId.slice(0, 8)}</span>
              </Descriptions.Item>
              <Descriptions.Item label="提交时间">
                {formatTime(reviewing.submittedAt)}
              </Descriptions.Item>
              <Descriptions.Item label="满分">{maxScore}</Descriptions.Item>
              <Descriptions.Item label="备注">{reviewing.notes || '（无）'}</Descriptions.Item>
            </Descriptions>

            <div>
              <Typography.Text strong style={{ fontSize: 13 }}>
                附件（{reviewing.files.length}）
              </Typography.Text>
              {reviewing.files.length === 0 ? (
                <Typography.Text type="secondary">无附件</Typography.Text>
              ) : (
                <Space orientation="vertical" size={2} style={{ width: '100%', marginTop: 4 }}>
                  {reviewing.files.map((file) => (
                    <a
                      key={file.id}
                      href={api.submissionFileUrl(reviewing.id, file.id)}
                      download={file.filename}
                      className="bio-mono"
                      style={{ fontSize: 12 }}
                    >
                      <DownloadOutlined /> {file.filename}（{formatBytes(file.sizeBytes)}）
                    </a>
                  ))}
                </Space>
              )}
            </div>

            <div>
              <Typography.Text strong style={{ fontSize: 13 }}>
                评分
              </Typography.Text>
              <InputNumber
                min={0}
                max={maxScore}
                value={score}
                onChange={(value) => setScore(value ?? null)}
                style={{ width: 160, marginLeft: 8 }}
              />
            </div>

            <div>
              <Typography.Text strong style={{ fontSize: 13 }}>
                反馈
              </Typography.Text>
              <TextArea
                rows={5}
                value={feedback}
                onChange={(event) => setFeedback(event.target.value)}
                placeholder="填写批阅意见，将展示给学生"
                style={{ marginTop: 6 }}
              />
            </div>

            {reviewing.reviews.length > 0 ? (
              <div>
                <Typography.Text strong style={{ fontSize: 13 }}>
                  历史批阅
                </Typography.Text>
                <Space orientation="vertical" size={6} style={{ width: '100%', marginTop: 4 }}>
                  {reviewing.reviews.map((review) => (
                    <Typography.Text key={review.id} type="secondary" style={{ fontSize: 12 }}>
                      {formatTime(review.createdAt)} · {statusMeta(review.status).label}
                      {review.score !== undefined && review.score !== null
                        ? ` · ${review.score} 分`
                        : ''}
                      {review.feedback ? ` · ${review.feedback}` : ''}
                    </Typography.Text>
                  ))}
                </Space>
              </div>
            ) : null}
          </Space>
        ) : null}
      </Drawer>
    </div>
  );
}
