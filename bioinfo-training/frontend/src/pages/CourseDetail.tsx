import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  Alert,
  App,
  Button,
  Card,
  Col,
  Collapse,
  Descriptions,
  Empty,
  Flex,
  Progress,
  Row,
  Skeleton,
  Space,
  Tag,
  Typography,
} from 'antd';
import {
  ArrowLeftOutlined,
  BookOutlined,
  CheckCircleFilled,
  ExperimentOutlined,
  FileTextOutlined,
  PlayCircleOutlined,
} from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../services/api';
import { contentStatusText } from '../app/labels';
import { designTokens as tokens } from '../theme/tokens';

export default function CourseDetailPage() {
  const { courseId } = useParams<{ courseId: string }>();
  const [searchParams] = useSearchParams();
  const requestedLessonId = searchParams.get('lesson');
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { message } = App.useApp();

  const { data: course, isLoading, error } = useQuery({
    queryKey: ['course', courseId],
    queryFn: () => api.course(courseId ?? ''),
    enabled: Boolean(courseId),
  });

  const enrollMutation = useMutation({
    mutationFn: () => api.enrollCourse(courseId ?? ''),
    onSuccess: () => {
      message.success('已加入课程，开始学习吧');
      void queryClient.invalidateQueries({ queryKey: ['course', courseId] });
      void queryClient.invalidateQueries({ queryKey: ['courses'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (err: Error) => message.error(err.message),
  });

  const completeMutation = useMutation({
    mutationFn: ({ lessonId, completed }: { lessonId: string; completed: boolean }) =>
      api.completeCourseLesson(courseId ?? '', lessonId, completed),
    onSuccess: (result) => {
      message.success(result.completed ? '课时已完成，学习进度已更新' : '已取消完成状态');
      void queryClient.invalidateQueries({ queryKey: ['course', courseId] });
      void queryClient.invalidateQueries({ queryKey: ['courses'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['course-progress', 'mine'] });
    },
    onError: (err: Error) => message.error(err.message),
  });

  const modules = useMemo(() => course?.modules ?? [], [course]);
  const lessons = useMemo(() => modules.flatMap((module) => module.lessons), [modules]);
  const completedCount = lessons.filter((lesson) => lesson.completed).length;
  const nextLesson = lessons.find((lesson) => !lesson.completed);
  const [activeModules, setActiveModules] = useState<string[]>([]);

  useEffect(() => {
    const targetId = requestedLessonId ?? nextLesson?.id;
    if (!targetId) return;
    const targetModule = modules.find((module) => module.lessons.some((lesson) => lesson.id === targetId));
    if (!targetModule) return;
    setActiveModules((keys) => (keys.includes(targetModule.id) ? keys : [...keys, targetModule.id]));
    const timer = window.setTimeout(() => {
      document.getElementById(`lesson-${targetId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 120);
    return () => window.clearTimeout(timer);
  }, [modules, requestedLessonId, nextLesson?.id]);

  if (isLoading) {
    return (
      <div className="bio-page">
        <Card><Skeleton active paragraph={{ rows: 6 }} /></Card>
      </div>
    );
  }

  if (error || !course) {
    return (
      <div className="bio-page">
        <Alert type="error" showIcon title="课程信息加载失败" description={String(error?.message ?? '课程不存在')} />
        <Button icon={<ArrowLeftOutlined />} onClick={() => navigate('/courses')}>返回课程中心</Button>
      </div>
    );
  }

  const scrollToNext = () => {
    if (!nextLesson) return;
    document.getElementById(`lesson-${nextLesson.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  return (
    <div className="bio-page">
      <div className="bio-page-header">
        <div>
          <Button
            type="text"
            size="small"
            icon={<ArrowLeftOutlined />}
            style={{ paddingInline: 0, marginBottom: 4 }}
            onClick={() => navigate('/courses')}
          >
            返回课程中心
          </Button>
          <h1 className="bio-page-title">{course.title}</h1>
          <p className="bio-page-subtitle">
            {course.code} · {course.category} · {course.moduleCount} 个模块 · {course.lessonCount} 个课时
            {course.estimatedHours ? ` · ${course.estimatedHours} 学时` : ''}
          </p>
        </div>
        <Space wrap>
          <Tag color={course.status === 'published' ? 'green' : 'default'}>{contentStatusText(course.status)}</Tag>
          {course.enrolled ? (
            <Button type="primary" icon={<PlayCircleOutlined />} onClick={scrollToNext} disabled={!nextLesson}>
              {nextLesson ? '继续学习' : '课程已完成'}
            </Button>
          ) : (
            <Button type="primary" loading={enrollMutation.isPending} onClick={() => enrollMutation.mutate()}>
              加入课程
            </Button>
          )}
        </Space>
      </div>

      <Row gutter={16}>
        <Col xs={24} xl={16}>
          <Card size="small" title="课程简介">
            <Typography.Paragraph style={{ marginTop: 0, whiteSpace: 'pre-wrap' }}>
              {course.summary || '暂无课程简介。'}
            </Typography.Paragraph>
            <Space size={6} wrap>
              <Tag>{course.category}</Tag>
              <Tag color={course.isPublic ? 'blue' : 'default'}>{course.isPublic ? '公开课程' : '内部课程'}</Tag>
            </Space>
          </Card>

          <Card size="small" title="学习目标" style={{ marginTop: 16 }}>
            {(course.objectives ?? []).length === 0 ? (
              <Empty description="暂无学习目标" image={Empty.PRESENTED_IMAGE_SIMPLE} />
            ) : (
              <Flex vertical gap={6}>
                {(course.objectives ?? []).map((item, index) => (
                  <Flex key={`${item}-${index}`} gap={8} align="flex-start">
                    <CheckCircleFilled style={{ color: tokens.colorSuccess, marginTop: 4 }} />
                    <Typography.Text>{item}</Typography.Text>
                  </Flex>
                ))}
              </Flex>
            )}
          </Card>

          <Card size="small" title="学习路径" style={{ marginTop: 16 }}>
            {modules.length === 0 ? (
              <Empty description="暂无章节内容" image={Empty.PRESENTED_IMAGE_SIMPLE} />
            ) : (
              <Collapse
                activeKey={activeModules}
                onChange={(keys) => setActiveModules(Array.isArray(keys) ? keys : [keys])}
                items={modules.map((module) => {
                  const done = module.lessons.filter((lesson) => lesson.completed).length;
                  return {
                    key: module.id,
                    label: (
                      <Flex justify="space-between" align="center" gap={8}>
                        <Space><Typography.Text strong>{module.title}</Typography.Text><Tag>{done}/{module.lessons.length}</Tag></Space>
                      </Flex>
                    ),
                    children: (
                      <Flex vertical gap={12}>
                        {module.description ? <Typography.Text type="secondary">{module.description}</Typography.Text> : null}
                        {module.content ? (
                          <Typography.Paragraph style={{ whiteSpace: 'pre-wrap' }}>{module.content}</Typography.Paragraph>
                        ) : null}
                        {module.lessons.length === 0 ? (
                          <Empty description="该模块暂无课时" image={Empty.PRESENTED_IMAGE_SIMPLE} />
                        ) : (
                          <Flex vertical gap={10}>
                            {module.lessons.map((lesson) => (
                              <Card
                                key={lesson.id}
                                id={`lesson-${lesson.id}`}
                                size="small"
                                variant="outlined"
                                styles={{
                                  body: { padding: 12 },
                                  root: lesson.id === nextLesson?.id ? { borderColor: tokens.colorPrimary } : undefined,
                                }}
                              >
                                <Flex justify="space-between" align="flex-start" gap={12} wrap>
                                  <Flex vertical gap={6} style={{ minWidth: 0, flex: 1 }}>
                                    <Space wrap>
                                      <Typography.Text strong>{lesson.title}</Typography.Text>
                                      {lesson.id === nextLesson?.id ? <Tag color="blue">下一步</Tag> : null}
                                      {lesson.completed ? <Tag color="green">已完成</Tag> : null}
                                    </Space>
                                    {lesson.content ? (
                                      <Typography.Paragraph style={{ whiteSpace: 'pre-wrap', marginBottom: 0 }}>
                                        {lesson.content}
                                      </Typography.Paragraph>
                                    ) : null}
                                    {lesson.labId ? (
                                      <Button
                                        type="link"
                                        size="small"
                                        icon={<ExperimentOutlined />}
                                        style={{ paddingInline: 0 }}
                                        onClick={() => navigate(`/labs/${lesson.labId}`)}
                                      >
                                        打开关联实验
                                      </Button>
                                    ) : null}
                                  </Flex>
                                  {course.enrolled ? (
                                    <Button
                                      size="small"
                                      type={lesson.completed ? 'default' : 'primary'}
                                      loading={completeMutation.isPending && completeMutation.variables?.lessonId === lesson.id}
                                      onClick={() => completeMutation.mutate({ lessonId: lesson.id, completed: !lesson.completed })}
                                    >
                                      {lesson.completed ? '取消完成' : '标记完成'}
                                    </Button>
                                  ) : null}
                                </Flex>
                              </Card>
                            ))}
                          </Flex>
                        )}
                      </Flex>
                    ),
                  };
                })}
              />
            )}
          </Card>

          <Card size="small" title="课程作业" style={{ marginTop: 16 }}>
            {(course.assignments ?? []).length === 0 ? (
              <Empty description="该课程暂未发布作业" image={Empty.PRESENTED_IMAGE_SIMPLE} />
            ) : (
              <Flex vertical gap={10}>
                {(course.assignments ?? []).map((assignment) => (
                  <Card key={assignment.id} size="small" variant="outlined" styles={{ body: { padding: 12 } }}>
                    <Flex justify="space-between" align="flex-start" gap={12} wrap>
                      <Flex vertical gap={6} style={{ minWidth: 0, flex: 1 }}>
                        <Space wrap><FileTextOutlined /><Typography.Text strong>{assignment.title}</Typography.Text></Space>
                        <Typography.Text type="secondary">
                          截止：{assignment.dueAt ? new Date(assignment.dueAt).toLocaleString('zh-CN') : '未设置'} · 满分 {assignment.maxScore}
                        </Typography.Text>
                        <Space wrap size={4}>
                          {(assignment.requiredFiles ?? []).map((file) => <Tag key={file} className="bio-mono">{file}</Tag>)}
                        </Space>
                      </Flex>
                      <Button size="small" type="primary" onClick={() => navigate(`/submissions?assignmentId=${assignment.id}`)}>
                        去提交
                      </Button>
                    </Flex>
                  </Card>
                ))}
              </Flex>
            )}
          </Card>
        </Col>

        <Col xs={24} xl={8}>
          <Card size="small" title="学习进度">
            <Progress type="circle" percent={Math.round(course.progress)} size={110} style={{ marginBottom: 12 }} />
            <Descriptions column={1} size="small" colon={false}>
              <Descriptions.Item label="选课状态">{course.enrolled ? '已加入' : '未加入'}</Descriptions.Item>
              <Descriptions.Item label="已完成课时">{completedCount} / {lessons.length}</Descriptions.Item>
              <Descriptions.Item label="下一步">{nextLesson?.title ?? '全部完成'}</Descriptions.Item>
            </Descriptions>
            {course.enrolled && nextLesson ? (
              <Button type="primary" block icon={<BookOutlined />} style={{ marginTop: 12 }} onClick={scrollToNext}>
                继续学习
              </Button>
            ) : null}
          </Card>

          <Card size="small" title="课程信息" style={{ marginTop: 16 }}>
            <Descriptions column={1} size="small">
              <Descriptions.Item label="课程编号"><span className="bio-mono">{course.code}</span></Descriptions.Item>
              <Descriptions.Item label="分类">{course.category}</Descriptions.Item>
              <Descriptions.Item label="模块数">{course.moduleCount}</Descriptions.Item>
              <Descriptions.Item label="课时数">{course.lessonCount}</Descriptions.Item>
              <Descriptions.Item label="学时">{course.estimatedHours ?? '—'}</Descriptions.Item>
              <Descriptions.Item label="创建时间">{course.createdAt ? new Date(course.createdAt).toLocaleString('zh-CN') : '—'}</Descriptions.Item>
            </Descriptions>
          </Card>
        </Col>
      </Row>
    </div>
  );
}
