import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  App,
  Button,
  Card,
  Form,
  Input,
  InputNumber,
  Modal,
  Progress,
  Select,
  Space,
  Switch,
  Table,
  Tag,
} from 'antd';
import type { TableColumnsType } from 'antd';
import { PlusOutlined } from '@ant-design/icons';
import { api } from '../../services/api';

interface CourseRow {
  id: string;
  code: string;
  title: string;
  category: string;
  summary?: string;
  status: string;
  isPublic: boolean;
  estimatedHours?: number;
  instructorId?: string | null;
  enrolledCount: number;
  assignmentCount: number;
  labCount: number;
  createdAt?: string | null;
}

interface CourseFormValues {
  code: string;
  title: string;
  category: string;
  summary?: string;
  estimatedHours?: number;
  isPublic?: boolean;
}

const categoryOptions = [
  { value: 'linux', label: 'Linux 基础' },
  { value: 'fastq', label: 'FASTQ 质量控制' },
  { value: 'rnaseq', label: 'RNA-seq' },
  { value: 'bsaseq', label: 'BSA-seq' },
  { value: 'snp', label: 'SNP 检测' },
  { value: 'genome', label: '基因组组装' },
  { value: 'pacbio', label: 'PacBio' },
  { value: 'ont', label: 'ONT' },
  { value: 'methylation', label: '甲基化' },
  { value: 'singlecell', label: '单细胞' },
];

export default function AdminCoursesPage() {
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const [form] = Form.useForm<CourseFormValues>();
  const [modalOpen, setModalOpen] = useState(false);

  const coursesQuery = useQuery({
    queryKey: ['teaching', 'courses'],
    queryFn: api.teachingCourses,
  });
  const enrollmentsQuery = useQuery({
    queryKey: ['admin', 'enrollments'],
    queryFn: api.adminEnrollments,
  });

  const createMutation = useMutation({
    mutationFn: (values: CourseFormValues) =>
      api.createCourse({
        code: values.code,
        title: values.title,
        category: values.category,
        summary: values.summary,
        estimatedHours: values.estimatedHours,
        isPublic: values.isPublic ?? false,
      }),
    onSuccess: () => {
      message.success('课程创建成功');
      setModalOpen(false);
      form.resetFields();
      void queryClient.invalidateQueries({ queryKey: ['teaching', 'courses'] });
    },
    onError: (error: Error) => message.error(error.message),
  });

  const rows = useMemo<CourseRow[]>(
    () => (coursesQuery.data?.items ?? []) as CourseRow[],
    [coursesQuery.data],
  );

  const maxEnrolled = useMemo(
    () => rows.reduce((max, row) => Math.max(max, row.enrolledCount ?? 0), 0),
    [rows],
  );

  const enrollmentByCourse = useMemo(() => {
    const map = new Map<string, number>();
    (enrollmentsQuery.data?.items ?? []).forEach((raw) => {
      const item = raw as { courseId?: string; status?: string };
      if (!item.courseId) return;
      if (item.status && item.status !== 'active' && item.status !== 'enrolled') return;
      map.set(item.courseId, (map.get(item.courseId) ?? 0) + 1);
    });
    return map;
  }, [enrollmentsQuery.data]);

  const columns: TableColumnsType<CourseRow> = [
    {
      title: '课程编号',
      dataIndex: 'code',
      width: 140,
      render: (v: string) => <span className="bio-mono">{v}</span>,
    },
    { title: '课程标题', dataIndex: 'title', ellipsis: true },
    {
      title: '分类',
      dataIndex: 'category',
      width: 130,
      render: (v: string) => {
        const label = categoryOptions.find((c) => c.value === v)?.label ?? v;
        return <Tag>{label || '-'}</Tag>;
      },
    },
    {
      title: '选课人数',
      dataIndex: 'enrolledCount',
      width: 200,
      render: (v: number) => (
        <Space direction="vertical" size={0} style={{ width: '100%' }}>
          <span>{v ?? 0} 人</span>
          <Progress
            percent={
              maxEnrolled > 0 ? Math.round(((v ?? 0) / maxEnrolled) * 100) : 0
            }
            showInfo={false}
            size="small"
          />
        </Space>
      ),
    },
    {
      title: '选课记录',
      key: 'enrollments',
      width: 110,
      align: 'right',
      render: (_: unknown, row: CourseRow) => enrollmentByCourse.get(row.id) ?? '-',
    },
    {
      title: '作业数',
      dataIndex: 'assignmentCount',
      width: 90,
      align: 'right',
    },
    {
      title: '实验数',
      dataIndex: 'labCount',
      width: 90,
      align: 'right',
    },
    {
      title: '公开',
      dataIndex: 'isPublic',
      width: 90,
      render: (v: boolean) => (v ? <Tag color="blue">公开</Tag> : <Tag>内部</Tag>),
    },
    {
      title: '状态',
      dataIndex: 'status',
      width: 100,
      render: (v: string) =>
        v === 'published' ? (
          <Tag color="green">已发布</Tag>
        ) : v === 'archived' ? (
          <Tag color="default">已归档</Tag>
        ) : (
          <Tag color="orange">草稿</Tag>
        ),
    },
    {
      title: '创建时间',
      dataIndex: 'createdAt',
      width: 180,
      render: (v?: string | null) => (
        <span className="bio-mono">{v ? new Date(v).toLocaleString('zh-CN') : '-'}</span>
      ),
    },
  ];

  return (
    <div className="bio-page">
      <div className="bio-page-header">
        <div>
          <h2 className="bio-page-title">课程管理</h2>
          <p className="bio-page-subtitle">管理员视角查看全部课程、选课分布并新建课程</p>
        </div>
        <Button type="primary" icon={<PlusOutlined />} onClick={() => setModalOpen(true)}>
          新建课程
        </Button>
      </div>

      <Card size="small">
        <Table<CourseRow>
          rowKey="id"
          size="small"
          loading={coursesQuery.isLoading}
          columns={columns}
          dataSource={rows}
          pagination={rows.length > 10 ? { pageSize: 10 } : false}
          scroll={{ x: 1200 }}
        />
      </Card>

      <Modal
        title="新建课程"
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
        <Form<CourseFormValues>
          form={form}
          layout="vertical"
          onFinish={(values) => createMutation.mutate(values)}
          initialValues={{ category: 'linux', isPublic: false }}
        >
          <Form.Item
            name="code"
            label="课程编号"
            rules={[{ required: true, message: '请填写课程编号' }]}
          >
            <Input placeholder="例如 BIO101" className="bio-mono" />
          </Form.Item>
          <Form.Item
            name="title"
            label="课程标题"
            rules={[{ required: true, message: '请填写课程标题' }]}
          >
            <Input placeholder="例如：生物信息学导论" />
          </Form.Item>
          <Form.Item name="category" label="分类" rules={[{ required: true }]}>
            <Select options={categoryOptions} />
          </Form.Item>
          <Form.Item name="estimatedHours" label="预计学时">
            <InputNumber min={1} max={500} style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item name="isPublic" label="公开课程" valuePropName="checked">
            <Switch />
          </Form.Item>
          <Form.Item name="summary" label="课程简介">
            <Input.TextArea rows={3} maxLength={500} showCount />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}
