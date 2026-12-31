import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Alert,
  App,
  Button,
  Empty,
  Input,
  Popover,
  Progress,
  Skeleton,
  Slider,
  Space,
  Typography,
} from 'antd';
import {
  ArrowRightOutlined,
  BookOutlined,
  CheckCircleFilled,
  ClockCircleOutlined,
  PlusOutlined,
  ReadOutlined,
  SearchOutlined,
} from '@ant-design/icons';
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

function courseTone(category: string): string {
  const value = category.toLowerCase();
  if (value.includes('rna')) return 'teal';
  if (value.includes('linux')) return 'slate';
  if (value.includes('bioinfo')) return 'indigo';
  return 'blue';
}

export default function CoursesPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { message } = App.useApp();

  const [keywordInput, setKeywordInput] = useState('');
  const [keyword, setKeyword] = useState('');
  const [category, setCategory] = useState<string>('');
  const [onlyEnrolled, setOnlyEnrolled] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setKeyword(keywordInput.trim()), 260);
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

  const categoryItems = categoriesData?.items ?? [];
  const allCount = useMemo(
    () => categoryItems.reduce((sum, item) => sum + item.count, 0),
    [categoryItems],
  );
  const categoryOptions = useMemo(
    () => [
      { value: '', label: '全部', count: allCount },
      ...categoryItems.map((c) => ({ value: c.value, label: c.label, count: c.count })),
    ],
    [allCount, categoryItems],
  );
  const categoryLabels = useMemo(
    () => Object.fromEntries(categoryItems.map((item) => [item.value, item.label])),
    [categoryItems],
  );

  const courses = data?.items ?? [];
  const hasFilter = Boolean(keyword || category || onlyEnrolled);
  const enrolledCount = courses.filter((course) => course.enrolled).length;
  const visibleCourses = onlyEnrolled ? courses.filter((course) => course.enrolled) : courses;
  const lessonTotal = courses.reduce((sum, course) => sum + course.lessonCount, 0);

  const clearFilters = () => {
    setKeywordInput('');
    setKeyword('');
    setCategory('');
    setOnlyEnrolled(false);
  };

  return (
    <div className="bio-page bio-courses-page">
      <header className="bio-courses-head">
        <div className="bio-courses-heading">
          <h1 className="bio-page-title">课程中心</h1>
          <p className="bio-courses-stats">
            {courses.length} 门课程
            <span aria-hidden>·</span>
            {lessonTotal} 个课时
            <span aria-hidden>·</span>
            {enrolledCount} 门已加入
          </p>
        </div>
        <Input
          allowClear
          size="large"
          className="bio-courses-search"
          prefix={<SearchOutlined />}
          placeholder="搜索课程名称或编号"
          aria-label="搜索课程名称或编号"
          value={keywordInput}
          onChange={(e) => setKeywordInput(e.target.value)}
        />
      </header>

      <nav className="bio-cat-pills" aria-label="课程分类">
        {categoryOptions.map((option) => (
          <button
            key={option.value || 'all'}
            type="button"
            className={`bio-cat-pill${category === option.value ? ' is-active' : ''}`}
            aria-pressed={category === option.value}
            onClick={() => setCategory(option.value)}
          >
            {option.label}
            <span className="bio-cat-count">{option.count}</span>
          </button>
        ))}
        {enrolledCount > 0 ? (
          <button
            type="button"
            className={`bio-cat-pill bio-cat-pill--state${onlyEnrolled ? ' is-active' : ''}`}
            aria-pressed={onlyEnrolled}
            onClick={() => setOnlyEnrolled((value) => !value)}
          >
            <CheckCircleFilled />
            已加入
            <span className="bio-cat-count">{enrolledCount}</span>
          </button>
        ) : null}
      </nav>

      {isPending ? (
        <div className="bio-course-grid" aria-busy="true">
          {[0, 1, 2].map((item) => (
            <div key={item} className="bio-course-card bio-course-card-skeleton">
              <Skeleton active title={{ width: '64%' }} paragraph={{ rows: 3 }} />
            </div>
          ))}
        </div>
      ) : isError ? (
        <div className="bio-surface-panel">
          <Alert
            type="error"
            showIcon
            title={error instanceof Error ? error.message : '课程列表加载失败'}
            description="课程数据暂时无法读取，请检查网络后重试。"
            action={
              <Button size="small" onClick={() => void refetch()}>
                重新加载
              </Button>
            }
          />
        </div>
      ) : visibleCourses.length === 0 ? (
        <div className="bio-surface-panel">
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={hasFilter ? '没有符合条件的课程' : '暂无课程'}
          >
            {hasFilter ? (
              <Button type="primary" onClick={clearFilters}>
                清除筛选
              </Button>
            ) : null}
          </Empty>
        </div>
      ) : (
        <div className="bio-course-grid bio-stagger">
          {visibleCourses.map((course) => {
            const pct = Math.round(course.progress);
            const tone = courseTone(course.category);
            const categoryLabel = categoryLabels[course.category] ?? course.category;
            return (
              <article
                key={course.id}
                className={`bio-course-card bio-course-card--${tone}${course.enrolled ? ' is-enrolled' : ''}`}
              >
                <div className="bio-course-cover" aria-hidden>
                  <span className="bio-course-cover-orb" />
                  <span className="bio-course-cover-grid" />
                  <span className="bio-course-cover-code">
                    <BookOutlined />
                    {course.code}
                  </span>
                  <span className="bio-course-cover-foot">
                    {categoryLabel}
                    <span aria-hidden>·</span>
                    {course.moduleCount} 模块
                    <span aria-hidden>·</span>
                    {course.lessonCount} 课时
                  </span>
                </div>

                <div className="bio-course-body">
                  <div className="bio-course-title-row">
                    <Link to={`/courses/${course.id}`} className="bio-course-title">
                      {course.title}
                    </Link>
                    {course.enrolled ? (
                      <span className="bio-state-pill is-enrolled">
                        <CheckCircleFilled />
                        已加入
                      </span>
                    ) : null}
                  </div>

                  <p className="bio-course-summary">{course.summary || '暂无课程简介'}</p>

                  <div className="bio-course-meta">
                    <span>
                      <ReadOutlined />
                      {categoryLabel}
                    </span>
                    {course.estimatedHours ? (
                      <span>
                        <ClockCircleOutlined />
                        {course.estimatedHours} 学时
                      </span>
                    ) : null}
                    {course.enrolled ? null : (
                      <span className="bio-state-pill">未加入</span>
                    )}
                  </div>

                  <div className="bio-course-progress">
                    <div className="bio-course-progress-row">
                      <span>学习进度</span>
                      <strong>{pct}%</strong>
                    </div>
                    <Progress
                      percent={pct}
                      showInfo={false}
                      size="small"
                      strokeColor={{ '0%': '#2563eb', '100%': '#0f9f8f' }}
                    />
                  </div>

                  <div className="bio-course-actions">
                    <Link to={`/courses/${course.id}`} className="bio-course-detail-link">
                      查看详情
                      <ArrowRightOutlined />
                    </Link>
                    <Space size={6}>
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
                          <Button
                            type="primary"
                            icon={<ArrowRightOutlined />}
                            onClick={() => navigate(`/courses/${course.id}`)}
                          >
                            继续学习
                          </Button>
                        </>
                      ) : (
                        <Button
                          type="primary"
                          icon={<PlusOutlined />}
                          loading={enrollMutation.isPending && enrollMutation.variables === course.id}
                          onClick={() => enrollMutation.mutate(course.id)}
                        >
                          加入课程
                        </Button>
                      )}
                    </Space>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
