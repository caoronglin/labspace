import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  App,
  Button,
  Card,
  DatePicker,
  Empty,
  Form,
  Input,
  InputNumber,
  Modal,
  Select,
  Space,
  Table,
  Tag,
} from 'antd';
import type { TableColumnsType } from 'antd';
import { PlusOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import type { Dayjs } from 'dayjs';
import { api } from '../../services/api';
import { useAuth } from '../../app/AuthContext';

interface AssignmentRow {
  id: string;
  labId?: string | null;
  courseId?: string | null;
  title: string;
  description?: string;
  dueAt?: string | null;
  requiredFiles?: string[];
  maxScore?: number;
  status: string;
  submissionCount: number;
  pendingReviewCount: number;
}

interface AssignmentFormValues {
  title: string;
  courseId?: string | null;
  labId?: string | null;
  description?: string;
  dueAt?: Dayjs | null;
  requiredFiles?: string[];
  maxScore?: number;
}

function statusTag(status: string) {
  if (status === 'published') return <Tag color="green">已发布</Tag>;
  if (status === 'draft') return <Tag>草稿</Tag>;
  if (status === 'archived') return <Tag color="default">已归档</Tag>;
  return <Tag>{status || '-'}</Tag>;
}

export default function TeachingAssignmentsPage() {
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const [form] = Form.useForm<AssignmentFormValues>();
  const [modalOpen, setModalOpen] = useState(false);
  const { user, isAdmin, isTeacher } = useAuth();
  const selectedCourse = Form.useWatch('courseId', form);

  const assignmentsQuery = useQuery({
    queryKey: ['teaching', 'assignments'],
    queryFn: api.teachingAssignments,
  });
  const coursesQuery = useQuery({
    queryKey: ['teaching', 'courses'],
    queryFn: api.teachingCourses,
  });
  const labsQuery = useQuery({
    queryKey: ['labs'],
    queryFn: () => api.labs(),
  });
  const managedCourses = (coursesQuery.data?.items ?? []).filter((course) => isAdmin || course.instructorId===user?.id);
  const managedCourseIds = new Set(managedCourses.map((course) => course.id));
  const managedLabs = (labsQuery.data?.items ?? []).filter((lab) =>
    (!lab.courseId || managedCourseIds.has(lab.courseId)) && (!selectedCourse || !lab.courseId || lab.courseId === selectedCourse));

  const createMutation = useMutation({
    mutationFn: (values: AssignmentFormValues) =>
      api.createAssignment({
        title: values.title,
        courseId: values.courseId ?? null,
        labId: values.labId ?? null,
        description: values.description,
        dueAt: values.dueAt ? values.dueAt.toISOString() : null,
        requiredFiles: values.requiredFiles ?? [],
        maxScore: values.maxScore ?? 100,
      }),
    onSuccess: () => {
      message.success('作业创建成功');
      setModalOpen(false);
      form.resetFields();
      void queryClient.invalidateQueries({ queryKey: ['teaching', 'assignments'] });
    },
    onError: (error: Error) => message.error(error.message),
  });

  const courseTitleMap = useMemo(() => {
    const map = new Map<string, string>();
    (coursesQuery.data?.items ?? []).forEach((c) => map.set(c.id, c.title));
    return map;
  }, [coursesQuery.data]);

  const rows = useMemo<AssignmentRow[]>(
    () => assignmentsQuery.data?.items ?? [],
    [assignmentsQuery.data],
  );

  const columns: TableColumnsType<AssignmentRow> = [
    { title: '作业标题', dataIndex: 'title', ellipsis: true },
    {
      title: '关联课程',
      dataIndex: 'courseId',
      width: 200,
      ellipsis: true,
      render: (v?: string | null) =>
        v ? (courseTitleMap.get(v) ?? <span className="bio-muted">-</span>) : (
          <span className="bio-muted">-</span>
        ),
    },
    {
      title: '截止时间',
      dataIndex: 'dueAt',
      width: 190,
      render: (v?: string | null) =>
        v ? (
          <span className="bio-mono">{new Date(v).toLocaleString('zh-CN')}</span>
        ) : (
          <span className="bio-muted">-</span>
        ),
    },
    {
      title: '所需文件',
      dataIndex: 'requiredFiles',
      width: 240,
      render: (files?: string[]) =>
        files && files.length > 0 ? (
          <Space size={[4, 4]} wrap>
            {files.map((f) => (
              <Tag key={f} className="bio-mono">
                {f}
              </Tag>
            ))}
          </Space>
        ) : (
          <span className="bio-muted">-</span>
        ),
    },
    {
      title: '满分',
      dataIndex: 'maxScore',
      width: 80,
      align: 'right',
      render: (v?: number) => (v ?? '-'),
    },
    { title: '已交人数', dataIndex: 'submissionCount', width: 90, align: 'right' },
    {
      title: '待批阅',
      dataIndex: 'pendingReviewCount',
      width: 90,
      align: 'right',
      render: (v: number) =>
        v > 0 ? <Tag color="orange">{v}</Tag> : <span className="bio-muted">0</span>,
    },
    { title: '状态', dataIndex: 'status', width: 110, render: (v: string) => statusTag(v) },
  ];

  return (
    <div className="bio-page">
      <div className="bio-page-header">
        <div>
          <h1 className="bio-page-title">作业管理</h1>
        </div>
        <Space>
          {(isAdmin || isTeacher) && <Button type="primary" icon={<PlusOutlined />} onClick={() => setModalOpen(true)}>
            新建作业
          </Button>}
        </Space>
      </div>

      <Card size="small">
        <Table<AssignmentRow>
          rowKey="id"
          size="small"
          loading={assignmentsQuery.isLoading}
          columns={columns}
          dataSource={rows}
          pagination={rows.length > 10 ? { pageSize: 10 } : false}
          locale={{ emptyText: <Empty description="暂无作业" /> }}
        />
      </Card>

      <Modal
        title="新建作业"
        open={modalOpen}
        onCancel={() => {
          setModalOpen(false);
          form.resetFields();
        }}
        onOk={() => form.submit()}
        okText="创建"
        cancelText="取消"
        confirmLoading={createMutation.isPending}
        destroyOnHidden
        styles={{ body: { paddingTop: 8 } }}
      >
        <Form<AssignmentFormValues>
          form={form}
          layout="vertical"
          onFinish={(values) => createMutation.mutate(values)}
          initialValues={{ maxScore: 100, requiredFiles: [] }}
        >
          <Form.Item
            name="title"
            label="作业标题"
            rules={[{ required: true, message: '请填写作业标题' }]}
          >
            <Input placeholder="例如：ChIP-seq 峰调用结果分析" />
          </Form.Item>
          <Form.Item name="courseId" label="关联课程">
            <Select
              allowClear
              placeholder="选择关联课程（可选）"
              onChange={() => form.setFieldValue('labId', undefined)}
              options={managedCourses.map((c) => ({
                value: c.id,
                label: `${c.code} ${c.title}`,
              }))}
            />
          </Form.Item>
          <Form.Item name="labId" label="关联实验">
            <Select
              allowClear
              placeholder="选择关联实验（可选）"
              options={managedLabs.map((l) => ({
                value: l.id,
                label: l.title,
              }))}
            />
          </Form.Item>
          <Form.Item name="description" label="作业说明">
            <Input.TextArea rows={3} placeholder="作答要求与注意事项" maxLength={1000} showCount />
          </Form.Item>
          <Form.Item name="dueAt" label="截止时间">
            <DatePicker
              showTime
              style={{ width: '100%' }}
              placeholder="选择截止时间"
              disabledDate={(d) => d.isBefore(dayjs().startOf('day'))}
            />
          </Form.Item>
          <Form.Item name="requiredFiles" label="所需提交文件">
            <Select mode="tags" placeholder="输入文件名后回车添加" tokenSeparators={[',', ' ']} />
          </Form.Item>
          <Form.Item name="maxScore" label="满分">
            <InputNumber min={1} max={1000} precision={0} style={{ width: '100%' }} />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}
