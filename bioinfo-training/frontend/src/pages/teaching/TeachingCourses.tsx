import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  App,
  Button,
  Card,
  Empty,
  Form,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Progress,
  Select,
  Space,
  Switch,
  Table,
  Tag,
} from 'antd';
import type { TableColumnsType } from 'antd';
import {
  BookOutlined,
  CloudUploadOutlined,
  DeleteOutlined,
  EditOutlined,
  PlusOutlined,
  ShareAltOutlined,
} from '@ant-design/icons';
import { api } from '../../services/api';
import { useAuth } from '../../app/AuthContext';
import CourseOutlineDrawer from './CourseOutlineDrawer';

interface CourseRow {
  id: string;
  code: string;
  title: string;
  category: string;
  summary?: string;
  objectives?: string[];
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
  objectives?: string[];
  estimatedHours?: number;
  isPublic?: boolean;
  status?: 'draft' | 'published' | 'archived';
}

const categoryLabels: Record<string, string> = {
  linux: 'Linux 基础',
  fastq: 'FASTQ 质控',
  rnaseq: 'RNA-seq',
  bsaseq: 'BSA-seq',
  snp: 'SNP Calling',
  genome: '基因组比较',
  pacbio: 'PacBio HiFi',
  ont: 'ONT 测序',
  methylation: 'DNA 甲基化',
  singlecell: '单细胞转录组',
};

function categoryLabel(value?: string | null) {
  if (!value) return '-';
  return categoryLabels[value] ?? value;
}

function statusTag(status: string) {
  if (status === 'published') return <Tag color="green">已发布</Tag>;
  if (status === 'draft') return <Tag>草稿</Tag>;
  if (status === 'archived') return <Tag color="default">已归档</Tag>;
  return <Tag>{status || '-'}</Tag>;
}

export default function TeachingCoursesPage() {
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const { isAdmin } = useAuth();
  const [form] = Form.useForm<CourseFormValues>();
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<CourseRow | null>(null);
  const [outlineId, setOutlineId] = useState<string | null>(null);

  const coursesQuery = useQuery({
    queryKey: ['teaching', 'courses'],
    queryFn: api.teachingCourses,
  });
  // 选课记录接口仅管理员可用，教师端不请求
  const enrollmentsQuery = useQuery({
    queryKey: ['admin', 'enrollments'],
    queryFn: api.adminEnrollments,
    enabled: isAdmin,
  });

  const publishMutation = useMutation({
    mutationFn: (id: string) => api.publishCourse(id),
    onSuccess: () => {
      message.success('课程已发布');
      void queryClient.invalidateQueries({ queryKey: ['teaching', 'courses'] });
      void queryClient.invalidateQueries({ queryKey: ['courses'] });
    },
    onError: (error: Error) => message.error(error.message),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.deleteCourse(id),
    onSuccess: () => {
      message.success('课程已删除');
      void queryClient.invalidateQueries({ queryKey: ['teaching', 'courses'] });
      void queryClient.invalidateQueries({ queryKey: ['courses'] });
    },
    onError: (error: Error) => message.error(error.message),
  });

  const saveMutation = useMutation({
    mutationFn: (body: CourseFormValues) =>
      editing
        ? api.updateCourse(editing.id, {
            code: body.code,
            title: body.title,
            category: body.category,
            summary: body.summary,
            objectives: body.objectives,
            estimatedHours: body.estimatedHours,
            isPublic: body.isPublic ?? false,
            status: body.status ?? (editing.status as CourseFormValues['status']),
          })
        : api.createCourse({
            code: body.code,
            title: body.title,
            category: body.category,
            summary: body.summary,
            objectives: body.objectives,
            estimatedHours: body.estimatedHours,
            isPublic: body.isPublic ?? false,
          }),
    onSuccess: (saved) => {
      message.success(editing ? '课程已更新' : '草稿已创建，请继续完善章节后发布');
      setModalOpen(false);
      setEditing(null);
      form.resetFields();
      void queryClient.invalidateQueries({ queryKey: ['teaching', 'courses'] });
      void queryClient.invalidateQueries({ queryKey: ['courses'] });
      if (!editing) setOutlineId(saved.id);
    },
    onError: (error: Error) => message.error(error.message),
  });

  const openCreate = () => {
    setEditing(null);
    form.resetFields();
    form.setFieldsValue({ category: 'linux', isPublic: false, status: 'draft' });
    setModalOpen(true);
  };

  const openEdit = (row: CourseRow) => {
    setEditing(row);
    form.setFieldsValue({
      code: row.code,
      title: row.title,
      category: row.category,
      summary: row.summary,
      objectives: row.objectives,
      estimatedHours: row.estimatedHours,
      isPublic: row.isPublic,
      status: (row.status as CourseFormValues['status']) ?? 'published',
    });
    setModalOpen(true);
  };

  const closeModal = () => {
    setModalOpen(false);
    setEditing(null);
    form.resetFields();
  };

  const shareLink = (row: CourseRow) => {
    // 分享链接带上子路径前缀，保证在门户子路径部署下可直接打开。
    const url = `${window.location.origin}${import.meta.env.BASE_URL}courses/${row.id}`;
    const clipboard = navigator.clipboard;
    if (!clipboard) {
      message.info(`请手动复制只读链接：${url}`);
      return;
    }
    void clipboard
      .writeText(url)
      .then(() => message.success('只读分享链接已复制'))
      .catch(() => message.warning(`复制失败，请手动复制：${url}`));
  };

  const rows = useMemo<CourseRow[]>(() => coursesQuery.data?.items ?? [], [coursesQuery.data]);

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
      width: 150,
      render: (v: string) => <span className="bio-mono">{v}</span>,
    },
    { title: '课程标题', dataIndex: 'title', ellipsis: true },
    {
      title: '分类',
      dataIndex: 'category',
      width: 140,
      render: (v?: string | null) => <Tag>{categoryLabel(v)}</Tag>,
    },
    {
      title: '选课人数',
      dataIndex: 'enrolledCount',
      width: 160,
      render: (v?: number) => (
        <Space orientation="vertical" size={0} style={{ width: '100%' }}>
          <span>{v ?? 0} 人</span>
          <Progress
            percent={maxEnrolled > 0 ? Math.round(((v ?? 0) / maxEnrolled) * 100) : 0}
            showInfo={false}
            size="small"
          />
        </Space>
      ),
    },
    ...(isAdmin
      ? [
          {
            title: '选课记录',
            key: 'enrollments',
            width: 100,
            align: 'right' as const,
            render: (_: unknown, row: CourseRow) => enrollmentByCourse.get(row.id) ?? '-',
          },
        ]
      : []),
    { title: '作业数', dataIndex: 'assignmentCount', width: 90, align: 'right' },
    { title: '实验数', dataIndex: 'labCount', width: 90, align: 'right' },
    {
      title: '公开',
      dataIndex: 'isPublic',
      width: 90,
      render: (v: boolean) => (v ? <Tag color="blue">公开</Tag> : <Tag color="default">私有</Tag>),
    },
    { title: '状态', dataIndex: 'status', width: 110, render: (v: string) => statusTag(v) },
    {
      title: '创建时间',
      dataIndex: 'createdAt',
      width: 180,
      render: (v?: string | null) => (
        <span className="bio-mono">{v ? new Date(v).toLocaleString('zh-CN') : '-'}</span>
      ),
    },
    {
      title: '操作',
      key: 'actions',
      width: 260,
      render: (_: unknown, row: CourseRow) => (
        <Space size={0} wrap>
          <Button type="link" size="small" icon={<EditOutlined />} onClick={() => openEdit(row)}>
            编辑
          </Button>
          <Button type="link" size="small" icon={<BookOutlined />} onClick={() => setOutlineId(row.id)}>
            目录
          </Button>
          {row.status !== 'published' ? (
            <Button
              type="link"
              size="small"
              icon={<CloudUploadOutlined />}
              loading={publishMutation.isPending}
              onClick={() => publishMutation.mutate(row.id)}
            >
              发布
            </Button>
          ) : null}
          <Button type="link" size="small" icon={<ShareAltOutlined />} onClick={() => shareLink(row)}>
            分享
          </Button>
          <Popconfirm
            title="删除课程"
            description="仅课程下没有作业和实验时可删除，删除后选课与章节一并移除。"
            okText="删除"
            cancelText="取消"
            okButtonProps={{ danger: true }}
            onConfirm={() => deleteMutation.mutate(row.id)}
          >
            <Button type="link" size="small" danger icon={<DeleteOutlined />}>
              删除
            </Button>
          </Popconfirm>
        </Space>
      ),
    },
  ];

  return (
    <div className="bio-page">
      <div className="bio-page-header">
        <div>
          <h2 className="bio-page-title">课程管理</h2>
          <p className="bio-page-subtitle">维护课程信息、选课规模与公开范围</p>
        </div>
        <Space>
          <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
            新建课程
          </Button>
        </Space>
      </div>

      <Card size="small">
        <Table<CourseRow>
          rowKey="id"
          size="small"
          loading={coursesQuery.isLoading}
          columns={columns}
          dataSource={rows}
          scroll={{ x: 1200 }}
          pagination={rows.length > 10 ? { pageSize: 10 } : false}
          locale={{ emptyText: <Empty description="暂无课程" /> }}
        />
      </Card>

      <Modal
        title={editing ? `编辑课程 · ${editing.code}` : '新建课程'}
        open={modalOpen}
        onCancel={closeModal}
        onOk={() => form.submit()}
        okText={editing ? '保存' : '创建'}
        cancelText="取消"
        confirmLoading={saveMutation.isPending}
        destroyOnHidden
        styles={{ body: { paddingTop: 8 } }}
      >
        <Form<CourseFormValues>
          form={form}
          layout="vertical"
          onFinish={(values) => saveMutation.mutate(values)}
          initialValues={{ category: 'linux', isPublic: false, status: 'draft' }}
        >
          <Form.Item
            name="code"
            label="课程编号"
            rules={[{ required: true, message: '请填写课程编号' }]}
          >
            <Input placeholder="例如 BIO-FASTQ-01" />
          </Form.Item>
          <Form.Item
            name="title"
            label="课程标题"
            rules={[{ required: true, message: '请填写课程标题' }]}
          >
            <Input placeholder="例如 FASTQ 质量控制实训" />
          </Form.Item>
          <Form.Item name="category" label="课程分类" rules={[{ required: true }]}>
            <Select
              options={Object.entries(categoryLabels).map(([value, label]) => ({
                value,
                label,
              }))}
            />
          </Form.Item>
          <Form.Item name="summary" label="课程简介">
            <Input.TextArea rows={3} placeholder="课程目标与内容概要" maxLength={500} showCount />
          </Form.Item>
          <Form.Item name="objectives" label="学习目标">
            <Select
              mode="tags"
              placeholder="输入学习目标后按回车添加"
              options={[]}
            />
          </Form.Item>
          <Form.Item name="estimatedHours" label="预计学时">
            <InputNumber min={0} max={999} style={{ width: '100%' }} placeholder="学时数" />
          </Form.Item>
          <Form.Item name="isPublic" label="公开课程" valuePropName="checked">
            <Switch checkedChildren="公开" unCheckedChildren="私有" />
          </Form.Item>
          {editing ? (
            <Form.Item name="status" label="课程状态" rules={[{ required: true }]}>
              <Select
                options={[
                  { value: 'draft', label: '草稿（仅教师可见）' },
                  { value: 'published', label: '已发布' },
                  { value: 'archived', label: '已归档' },
                ]}
              />
            </Form.Item>
          ) : null}
        </Form>
      </Modal>

      <CourseOutlineDrawer
        courseId={outlineId}
        open={outlineId !== null}
        onClose={() => setOutlineId(null)}
      />
    </div>
  );
}
