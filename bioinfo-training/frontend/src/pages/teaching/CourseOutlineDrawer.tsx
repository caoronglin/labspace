import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  App,
  Button,
  Card,
  Collapse,
  Drawer,
  Empty,
  Flex,
  Form,
  Input,
  Modal,
  Popconfirm,
  Select,
  Space,
  Tag,
  Tooltip,
  Typography,
} from 'antd';
import {
  BookOutlined,
  CloudUploadOutlined,
  DeleteOutlined,
  EditOutlined,
  ExperimentOutlined,
  PlusOutlined,
} from '@ant-design/icons';
import { api, type CourseLesson, type CourseModule } from '../../services/api';

interface Props {
  courseId: string | null;
  open: boolean;
  onClose: () => void;
}

export default function CourseOutlineDrawer({ courseId, open, onClose }: Props) {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [moduleForm] = Form.useForm();
  const [lessonForm] = Form.useForm();
  const [moduleOpen, setModuleOpen] = useState(false);
  const [lessonOpen, setLessonOpen] = useState(false);
  const [editingModule, setEditingModule] = useState<CourseModule | null>(null);
  const [editingLesson, setEditingLesson] = useState<CourseLesson | null>(null);
  const [activeModuleId, setActiveModuleId] = useState('');

  const courseQuery = useQuery({
    queryKey: ['course', courseId],
    queryFn: () => api.course(courseId as string),
    enabled: open && Boolean(courseId),
  });
  const labsQuery = useQuery({
    queryKey: ['labs'],
    queryFn: () => api.labs(),
    enabled: open,
  });

  const modules = useMemo(() => courseQuery.data?.modules ?? [], [courseQuery.data]);
  const readiness = courseQuery.data?.readiness;
  const labOptions = useMemo(
    () => (labsQuery.data?.items ?? []).map((lab) => ({ value: lab.id, label: lab.title })),
    [labsQuery.data],
  );

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ['course', courseId] });
    void qc.invalidateQueries({ queryKey: ['teaching', 'courses'] });
    void qc.invalidateQueries({ queryKey: ['courses'] });
  };

  const saveModule = useMutation({
    mutationFn: (values: { title: string; description?: string; content?: string }) =>
      editingModule
        ? api.updateCourseModule(courseId as string, editingModule.id, values)
        : api.createCourseModule(courseId as string, values),
    onSuccess: () => {
      message.success(editingModule ? '章节已更新' : '章节已创建');
      setModuleOpen(false);
      setEditingModule(null);
      moduleForm.resetFields();
      invalidate();
    },
    onError: (error: Error) => message.error(error.message),
  });

  const deleteModule = useMutation({
    mutationFn: (id: string) => api.deleteCourseModule(courseId as string, id),
    onSuccess: () => {
      message.success('章节已删除');
      invalidate();
    },
    onError: (error: Error) => message.error(error.message),
  });

  const saveLesson = useMutation({
    mutationFn: (values: { title: string; content?: string; labId?: string | null }) =>
      editingLesson
        ? api.updateCourseLesson(courseId as string, editingLesson.id, values)
        : api.createCourseLesson(courseId as string, activeModuleId, values),
    onSuccess: () => {
      message.success(editingLesson ? '课时已更新' : '课时已创建');
      setLessonOpen(false);
      setEditingLesson(null);
      lessonForm.resetFields();
      invalidate();
    },
    onError: (error: Error) => message.error(error.message),
  });

  const deleteLesson = useMutation({
    mutationFn: (id: string) => api.deleteCourseLesson(courseId as string, id),
    onSuccess: () => {
      message.success('课时已删除');
      invalidate();
    },
    onError: (error: Error) => message.error(error.message),
  });

  const withdraw = useMutation({
    mutationFn: () => api.updateCourse(courseId as string, { status: 'draft' }),
    onSuccess: () => {
      message.success('课程已撤回草稿，修改完成后可重新发布');
      invalidate();
    },
    onError: (error: Error) => message.error(error.message),
  });

  const publish = useMutation({
    mutationFn: () => api.publishCourse(courseId as string),
    onSuccess: () => {
      message.success('课程已发布，学生现在可以加入学习');
      invalidate();
    },
    onError: (error: Error) => message.error(error.message),
  });

  useEffect(() => {
    if (!open) return;
    setEditingModule(null);
    setEditingLesson(null);
    moduleForm.resetFields();
    lessonForm.resetFields();
  }, [open, moduleForm, lessonForm]);

  const openModuleEditor = (module?: CourseModule) => {
    setEditingModule(module ?? null);
    moduleForm.setFieldsValue({
      title: module?.title ?? '',
      description: module?.description ?? '',
      content: module?.content ?? '',
    });
    setModuleOpen(true);
  };

  const openLessonEditor = (moduleId: string, lesson?: CourseLesson) => {
    setActiveModuleId(moduleId);
    setEditingLesson(lesson ?? null);
    lessonForm.setFieldsValue({
      title: lesson?.title ?? '',
      content: lesson?.content ?? '',
      labId: lesson?.labId ?? undefined,
    });
    setLessonOpen(true);
  };

  return (
    <>
      <Drawer
        open={open}
        onClose={onClose}
        size={760}
        title={
          <Space>
            <BookOutlined />
            <span>课程目录{courseQuery.data ? ` · ${courseQuery.data.code}` : ''}</span>
          </Space>
        }
        extra={
          <Space size={8}>
            {courseQuery.data?.status === 'published' ? (
              <Popconfirm
                title="撤回为草稿？"
                description="撤回后学生将无法继续访问课程内容，已记录的学习进度会保留。"
                okText="撤回草稿"
                cancelText="取消"
                onConfirm={() => withdraw.mutate()}
              >
                <Button loading={withdraw.isPending}>撤回草稿</Button>
              </Popconfirm>
            ) : (
              <Button
                type="primary"
                icon={<CloudUploadOutlined />}
                loading={publish.isPending}
                disabled={!readiness?.ready}
                onClick={() => publish.mutate()}
              >
                发布课程
              </Button>
            )}
          </Space>
        }
      >
        {courseQuery.isLoading ? (
          <Typography.Text type="secondary">正在加载课程目录…</Typography.Text>
        ) : courseQuery.isError ? (
          <Alert type="error" showIcon title="课程目录加载失败" description={String(courseQuery.error)} />
        ) : (
          <Flex vertical gap={16}>
            <Alert
              type={readiness?.ready ? 'success' : 'warning'}
              showIcon
              title={readiness?.ready ? '课程已具备发布条件' : '完善以下内容后即可发布'}
              description={
                <Flex wrap gap={8}>
                  {readiness?.checks.map((check) => (
                    <Tag key={check.key} color={check.passed ? 'green' : 'orange'}>
                      {check.passed ? '✓' : '○'} {check.label}
                    </Tag>
                  ))}
                </Flex>
              }
            />

            <Flex justify="space-between" align="center" wrap gap={8}>
              <Typography.Text strong>章节与课时</Typography.Text>
              <Button icon={<PlusOutlined />} onClick={() => openModuleEditor()}>
                新建章节
              </Button>
            </Flex>

            {modules.length === 0 ? (
              <Empty description="还没有章节，先创建一个章节再添加课时。" image={Empty.PRESENTED_IMAGE_SIMPLE} />
            ) : (
              <Collapse
                defaultActiveKey={modules[0] ? [modules[0].id] : []}
                items={modules.map((module) => ({
                  key: module.id,
                  label: (
                    <Flex justify="space-between" align="center" gap={8}>
                      <Space>
                        <Typography.Text strong>{module.title}</Typography.Text>
                        <Tag>{module.lessons.length} 个课时</Tag>
                      </Space>
                    </Flex>
                  ),
                  extra: (
                    <Space onClick={(event) => event.stopPropagation()}>
                      <Tooltip title="编辑章节">
                        <Button
                          type="text"
                          size="small"
                          icon={<EditOutlined />}
                          onClick={() => openModuleEditor(module)}
                        />
                      </Tooltip>
                      <Popconfirm
                        title="删除章节？"
                        description="章节下的课时会一并删除。"
                        okText="删除"
                        cancelText="取消"
                        okButtonProps={{ danger: true }}
                        onConfirm={() => deleteModule.mutate(module.id)}
                      >
                        <Tooltip title="删除章节">
                          <Button type="text" size="small" danger icon={<DeleteOutlined />} />
                        </Tooltip>
                      </Popconfirm>
                    </Space>
                  ),
                  children: (
                    <Flex vertical gap={12}>
                      {module.description ? (
                        <Typography.Text type="secondary">{module.description}</Typography.Text>
                      ) : null}
                      {module.content ? (
                        <Typography.Paragraph style={{ whiteSpace: 'pre-wrap', marginBottom: 0 }}>
                          {module.content}
                        </Typography.Paragraph>
                      ) : null}
                      {module.lessons.length === 0 ? (
                        <Empty description="该章节还没有课时" image={Empty.PRESENTED_IMAGE_SIMPLE} />
                      ) : (
                        <Flex vertical gap={8}>
                          {module.lessons.map((lesson) => (
                            <Card
                              key={lesson.id}
                              size="small"
                              variant="outlined"
                              styles={{ body: { padding: 12 } }}
                            >
                              <Flex justify="space-between" align="flex-start" gap={12}>
                                <Flex vertical gap={4} style={{ minWidth: 0, flex: 1 }}>
                                  <Typography.Text strong>{lesson.title}</Typography.Text>
                                  {lesson.labId ? (
                                    <Tag color="cyan" icon={<ExperimentOutlined />}>
                                      关联实验 {labsQuery.data?.items.find((lab) => lab.id === lesson.labId)?.title ?? lesson.labId}
                                    </Tag>
                                  ) : null}
                                  {lesson.content ? (
                                    <Typography.Paragraph
                                      type="secondary"
                                      ellipsis={{ rows: 2 }}
                                      style={{ marginBottom: 0 }}
                                    >
                                      {lesson.content}
                                    </Typography.Paragraph>
                                  ) : null}
                                </Flex>
                                <Space size={2}>
                                  <Button
                                    type="text"
                                    size="small"
                                    icon={<EditOutlined />}
                                    onClick={() => openLessonEditor(module.id, lesson)}
                                  />
                                  <Popconfirm
                                    title="删除课时？"
                                    okText="删除"
                                    cancelText="取消"
                                    okButtonProps={{ danger: true }}
                                    onConfirm={() => deleteLesson.mutate(lesson.id)}
                                  >
                                    <Button type="text" size="small" danger icon={<DeleteOutlined />} />
                                  </Popconfirm>
                                </Space>
                              </Flex>
                            </Card>
                          ))}
                        </Flex>
                      )}
                      <Button
                        type="dashed"
                        icon={<PlusOutlined />}
                        onClick={() => openLessonEditor(module.id)}
                      >
                        添加课时
                      </Button>
                    </Flex>
                  ),
                }))}
              />
            )}
          </Flex>
        )}
      </Drawer>

      <Modal
        title={editingModule ? '编辑章节' : '新建章节'}
        open={moduleOpen}
        onCancel={() => setModuleOpen(false)}
        onOk={() => moduleForm.submit()}
        okText="保存"
        cancelText="取消"
        confirmLoading={saveModule.isPending}
        destroyOnHidden
      >
        <Form form={moduleForm} layout="vertical" onFinish={(values) => saveModule.mutate(values)}>
          <Form.Item name="title" label="章节标题" rules={[{ required: true, message: '请填写章节标题' }]}>
            <Input placeholder="例如：测序数据质量控制" />
          </Form.Item>
          <Form.Item name="description" label="章节说明">
            <Input.TextArea rows={2} placeholder="本章节的学习重点" />
          </Form.Item>
          <Form.Item name="content" label="章节内容">
            <Input.TextArea rows={5} placeholder="可粘贴 Markdown 或纯文本教学内容" />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title={editingLesson ? '编辑课时' : '新建课时'}
        open={lessonOpen}
        onCancel={() => setLessonOpen(false)}
        onOk={() => lessonForm.submit()}
        okText="保存"
        cancelText="取消"
        confirmLoading={saveLesson.isPending}
        destroyOnHidden
      >
        <Form form={lessonForm} layout="vertical" onFinish={(values) => saveLesson.mutate(values)}>
          <Form.Item name="title" label="课时标题" rules={[{ required: true, message: '请填写课时标题' }]}>
            <Input placeholder="例如：FastQC 结果解读" />
          </Form.Item>
          <Form.Item name="content" label="课时内容">
            <Input.TextArea rows={6} placeholder="学习说明、操作步骤或参考资料" />
          </Form.Item>
          <Form.Item name="labId" label="关联实验（可选）">
            <Select allowClear options={labOptions} placeholder="选择关联实验" />
          </Form.Item>
        </Form>
      </Modal>
    </>
  );
}
