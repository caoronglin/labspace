import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Alert,
  App,
  Button,
  Card,
  Col,
  Empty,
  Input,
  Popover,
  Progress,
  Row,
  Segmented,
  Skeleton,
  Slider,
  Space,
  Tag,
  Typography,
} from 'antd';
import { SearchOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type CourseSummary } from '../services/api';

interface ProgressPopoverProps {
  course: CourseSummary;
  onSaved: () => void;
}

function ProgressPopover({ course, onSaved }: ProgressPopoverProps) {
  const { message } = App.useApp();
  const [value, setValue] = useState<number>(Math.round(course.progress));

  useEffect(() => {
    setValue(Math.round(course.progress));
  }, [course.progress]);

  const mutation = useMutation({
    mutationFn: (pct: number) => api.updateCourseProgress(course.id, pct),
    onSuccess: (res) => {
      message.success(`已更新进度为 ${Math.round(res.progress)}%`);
      onSaved();
    },
    onError: (err: Error) => message.error(err.message),
  });

  return (
    <Popover
      title="更新学习进度"
      trigger="click"
      content={
        <div style={{ width: 220 }}>
          <Slider
            min={0}
            max={100}
            step={5}
            value={value}
            onChange={(v) => setValue(v as number)}
            tooltip={{ formatter: (v) => `${v}%` }}
          />
          <Space style={{ marginTop: 8, justifyContent: 'space-between', width: '100%' }}>
            <Typography.Text type="secondary">{value}%</Typography.Text>
            <Space size={6}>
              <Button size="small" onClick={() => setValue(Math.round(course.progress))}>
                重置
              </Button>
              <Button
                size="small"
                type="primary"
                loading={mutation.isPending}
                onClick={() => mutation.mutate(value)}
              >
                确认
              </Button>
            </Space>
          </Space>
        </div>
      }
    >
      <Button size="small" loading={mutation.isPending}>
        更新进度
      </Button>
    </Popover>
  );
}

export default function CoursesPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { message } = App.useApp();

  const [keywordInput, setKeywordInput] = useState('');
  const [keyword, setKeyword] = useState('');
  const [category, setCategory] = useState<string>('');

  useEffect(() => {
    const timer = window.setTimeout(() => setKeyword(keywordInput.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [keywordInput]);

  const { data: categoriesData } = useQuery({
    queryKey: ['course-categories'],
    queryFn: api.courseCategories,
  });

  const { data, isPending, isError, error, refetch } = useQuery({
    queryKey: ['courses', { keyword, category }],
    queryFn: () => api.courses({ keyword: keyword || undefined, category: category || undefined }),
  });

  const enrollMutation = useMutation({
    mutationFn: (id: string) => api.enrollCourse(id),
    onSuccess: () => {
      message.success('已加入课程');
      void queryClient.invalidateQueries({ queryKey: ['courses'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (err: Error) => message.error(err.message),
  });

  const categoryOptions = useMemo(() => {
    const items = categoriesData?.items ?? [];
    return [
      { value: '', label: '全部' },
      ...items.map((c) => ({ value: c.value, label: `${c.label}（${c.count}）` })),
    ];
  }, [categoriesData]);

  const courses = data?.items ?? [];
  const hasFilter = Boolean(keyword || category);

  const clearFilters = () => {
    setKeywordInput('');
    setKeyword('');
    setCategory('');
  };

  return (
    <div className="bio-page">
      <div className="bio-page-header">
        <div>
          <h1 className="bio-page-title">课程中心</h1>
          <p className="bio-page-subtitle">按分类浏览课程内容，加入课程后可记录学习进度。</p>
        </div>
        <Space wrap style={{ maxWidth: '100%' }}>
          <Input
            allowClear
            prefix={<SearchOutlined />}
            placeholder="搜索课程名称或编号"
            style={{ width: 'min(240px, 100%)' }}
            value={keywordInput}
            onChange={(e) => setKeywordInput(e.target.value)}
          />
        </Space>
      </div>

      <Segmented
        options={categoryOptions}
        value={category}
        onChange={(v) => setCategory(String(v))}
        style={{ overflowX: 'auto' }}
      />

      {isPending ? (
        <Row gutter={[16, 16]}>
          {[0, 1, 2].map((i) => (
            <Col xs={24} md={12} xl={8} key={i}>
              <Card>
                <Skeleton active paragraph={{ rows: 3 }} />
              </Card>
            </Col>
          ))}
        </Row>
      ) : isError ? (
        <Card>
          <Alert
            type="error"
            showIcon
            title={error instanceof Error ? error.message : '课程列表加载失败'}
            description="课程数据暂时无法读取，请检查网络后重试，或稍后再试。"
            action={
              <Button size="small" onClick={() => void refetch()}>
                重新加载
              </Button>
            }
          />
        </Card>
      ) : courses.length === 0 ? (
        <Card>
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={
              hasFilter ? '没有符合当前筛选条件的课程，换个关键词或清除筛选试试。' : '暂无课程，请联系管理员创建课程。'
            }
          >
            {hasFilter ? (
              <Button type="primary" onClick={clearFilters}>
                清除筛选
              </Button>
            ) : null}
          </Empty>
        </Card>
      ) : (
        <Row gutter={[16, 16]} className="bio-stagger">
          {courses.map((course) => (
            <Col xs={24} md={12} xl={8} key={course.id}>
              <Card
                className="bio-hover-lift"
                size="small"
                title={
                  <Typography.Text strong style={{ fontSize: 15 }}>
                    {course.title}
                  </Typography.Text>
                }
                extra={<Tag color="blue">{course.code}</Tag>}
              >
                <Space size={6} wrap style={{ marginBottom: 8 }}>
                  <Tag>{course.category}</Tag>
                  {course.enrolled ? (
                    <Tag color="green">已加入</Tag>
                  ) : (
                    <Tag>未加入</Tag>
                  )}
                  {course.estimatedHours ? <Tag>{course.estimatedHours} 学时</Tag> : null}
                </Space>

                <Typography.Paragraph
                  type="secondary"
                  style={{ fontSize: 13, minHeight: 44, marginBottom: 8 }}
                  ellipsis={{ rows: 2 }}
                >
                  {course.summary || '暂无课程简介。'}
                </Typography.Paragraph>

                <div className="bio-muted" style={{ fontSize: 12, marginBottom: 4 }}>
                  学习进度 {Math.round(course.progress)}% · {course.moduleCount} 个模块
                </div>
                <Progress percent={course.progress} size="small" />

                <Space style={{ marginTop: 12 }} wrap>
                  <Button size="small" onClick={() => navigate(`/courses/${course.id}`)}>
                    查看详情
                  </Button>
                  {course.enrolled ? (
                    <>
                      {course.lessonCount === 0 ? (
                        <ProgressPopover
                          course={course}
                          onSaved={() => {
                            void queryClient.invalidateQueries({ queryKey: ['courses'] });
                            void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
                          }}
                        />
                      ) : null}
                      <Button size="small" type="primary" onClick={() => navigate(`/courses/${course.id}`)}>
                        进入课程
                      </Button>
                    </>
                  ) : (
                    <Button
                      size="small"
                      type="primary"
                      loading={enrollMutation.isPending && enrollMutation.variables === course.id}
                      onClick={() => enrollMutation.mutate(course.id)}
                    >
                      加入课程
                    </Button>
                  )}
                </Space>
              </Card>
            </Col>
          ))}
        </Row>
      )}
    </div>
  );
}
