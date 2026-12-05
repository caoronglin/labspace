import { useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Alert,
  Button,
  Card,
  Col,
  Empty,
  Flex,
  Progress,
  Row,
  Skeleton,
  Space,
  Statistic,
  Tag,
  Timeline,
  Typography,
} from 'antd';
import {
  ArrowRightOutlined,
  BookOutlined,
  CodeOutlined,
  FileTextOutlined,
} from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { api } from '../services/api';
import { useAuth, roleLabel } from '../app/AuthContext';
import { designTokens as tokens } from '../theme/tokens';

const resourceProfileLabels: Record<string, string> = {
  standard: '标准档',
  advanced: '进阶档',
};

function formatTime(value?: string | null): string {
  if (!value) return '—';
  const d = dayjs(value);
  return d.isValid() ? d.format('YYYY-MM-DD HH:mm') : '—';
}

export default function DashboardPage() {
  const navigate = useNavigate();
  const { user, isTeacher, isAdmin } = useAuth();

  const { data, isPending, isError, error, refetch } = useQuery({
    queryKey: ['dashboard'],
    queryFn: api.dashboard,
  });

  const mySubmissionsQuery = useQuery({
    queryKey: ['submissions', 'mine'],
    queryFn: () => api.submissions({ mine: true }),
  });

  const labsQuery = useQuery({
    queryKey: ['labs'],
    queryFn: () => api.labs(),
  });

  const roleText = useMemo(() => {
    if (!data) return '';
    return data.user.roles.map((r) => roleLabel(r)).join(' / ');
  }, [data]);

  const enrolledCourseIds = useMemo(
    () => new Set((data?.courses ?? []).map((course) => course.id)),
    [data?.courses],
  );

  const courseLabs = useMemo(
    () => (labsQuery.data?.items ?? []).filter((lab) => lab.courseId && enrolledCourseIds.has(lab.courseId)),
    [labsQuery.data, enrolledCourseIds],
  );

  const continueCourse = useMemo(
    () => (data?.courses ?? []).find((course) => course.nextLessonId),
    [data?.courses],
  );

  const submissionStats = useMemo(() => {
    const items = mySubmissionsQuery.data?.items ?? [];
    return {
      total: items.length,
      reviewed: items.filter((item) => item.status === 'reviewed').length,
      submitted: items.filter((item) => item.status === 'submitted').length,
      returned: items.filter((item) => item.status === 'returned').length,
    };
  }, [mySubmissionsQuery.data]);

  if (isPending) {
    return (
      <div className="bio-page">
        <Skeleton active paragraph={{ rows: 3 }} />
        <div className="bio-stat-row">
          {[0, 1, 2].map((i) => (
            <Card key={i}>
              <Skeleton active paragraph={{ rows: 2 }} />
            </Card>
          ))}
        </div>
        <Skeleton active paragraph={{ rows: 6 }} />
      </div>
    );
  }

  if (isError || !data) {
    return (
      <div className="bio-page">
        <Alert
          type="error"
          showIcon
          title="工作台数据加载失败"
          description={`${error instanceof Error ? error.message : '未知错误'}。请检查网络后重试。`}
          action={
            <Button size="small" onClick={() => void refetch()}>
              重新加载
            </Button>
          }
        />
      </div>
    );
  }

  const { learning, workspace, terminal, teaching } = data;

  return (
    <div className="bio-page">
      <div className="bio-page-header">
        <div>
          <h1 className="bio-page-title">
            {data.user.displayName || data.user.username}，欢迎回来
          </h1>
          <p className="bio-page-subtitle">
            当前角色：{roleText}
            {user?.email ? ` · ${user.email}` : ''}
          </p>
        </div>
        <Space>
          <Button icon={<BookOutlined />} onClick={() => navigate('/courses')}>
            课程中心
          </Button>
          <Button type="primary" icon={<CodeOutlined />} onClick={() => navigate('/workspace')}>
            打开工作区
          </Button>
        </Space>
      </div>

      {continueCourse ? (
        <Card
          size="small"
          style={{ marginBottom: 16, borderColor: tokens.colorPrimary }}
          title={
            <Space>
              <BookOutlined style={{ color: tokens.colorPrimary }} />
              继续学习
            </Space>
          }
          extra={<Link to={`/courses/${continueCourse.id}`}>查看课程</Link>}
        >
          <Flex justify="space-between" align="center" wrap gap={12}>
            <Flex vertical gap={4} style={{ minWidth: 0 }}>
              <Typography.Text strong>{continueCourse.title}</Typography.Text>
              <Typography.Text type="secondary">
                下一课时：{continueCourse.nextLessonTitle} · 当前进度 {Math.round(continueCourse.progress)}%
              </Typography.Text>
            </Flex>
            <Button
              type="primary"
              icon={<ArrowRightOutlined />}
              onClick={() => navigate(`/courses/${continueCourse.id}?lesson=${continueCourse.nextLessonId}`)}
            >
              继续课时
            </Button>
          </Flex>
        </Card>
      ) : null}

      <div className="bio-stat-row">
        <Card>
          <Statistic title="已选课程" value={learning.enrolledCourses} suffix="门" />
          <div className="bio-stat-baseline">基线：本人已加入的课程数量</div>
        </Card>
        <Card>
          <Statistic title="平均学习进度" value={learning.averageProgress} suffix="%" precision={1} />
          <Progress percent={learning.averageProgress} showInfo={false} size="small" />
          <div className="bio-stat-baseline">基线：已记录学习进度的课程平均值，满分 100%</div>
        </Card>
        <Card>
          <Statistic title="待办作业" value={learning.pendingAssignments} suffix="项" />
          <div className="bio-stat-baseline">基线：已发布且尚未提交的作业数量</div>
        </Card>
        {(isTeacher || isAdmin) && teaching ? (
          <Card>
            <Statistic title="待批阅提交" value={teaching.pendingReviews} suffix="份" />
            <div className="bio-stat-baseline">
              基线：状态为「已提交」的提交数量；学生 {teaching.studentCount} 人 · 课程{' '}
              {teaching.courseCount} 门
            </div>
          </Card>
        ) : (
          <Card>
            <Statistic title="我的提交" value={submissionStats.total} suffix="份" />
            <div className="bio-stat-baseline">基线：本人历史提交记录总数（含待批阅与已批阅）</div>
          </Card>
        )}
      </div>

      <Row gutter={16}>
        <Col xs={24} xl={16}>
          <Card title="今日待办" size="small">
            {data.pendingAssignments.length === 0 ? (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description="没有待完成的作业，所有已发布作业都已提交。"
              />
            ) : (
              <Space orientation="vertical" size={10} style={{ width: '100%' }}>
                {data.pendingAssignments.map((item) => (
                  <div
                    key={item.id}
                    className="bio-hover-lift"
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      gap: 12,
                      flexWrap: 'wrap',
                      padding: '8px 10px',
                      borderRadius: 6,
                      border: '1px solid #F0F0F0',
                    }}
                  >
                    <div style={{ minWidth: 220 }}>
                      <Typography.Text>
                        <FileTextOutlined style={{ marginRight: 6, color: '#1677FF' }} />
                        {item.title}
                      </Typography.Text>
                      <div className="bio-muted" style={{ fontSize: 12, marginTop: 2 }}>
                        截止时间：{formatTime(item.dueAt)}
                      </div>
                    </div>
                    <Space size={4} wrap align="center">
                      {(item.requiredFiles ?? []).map((f) => (
                        <Tag key={f} className="bio-mono">
                          {f}
                        </Tag>
                      ))}
                      {(item.requiredFiles ?? []).length === 0 && (
                        <span className="bio-muted" style={{ fontSize: 12 }}>
                          无必需文件
                        </span>
                      )}
                      {/* 参数是 **labId**，不是 courseId：
                          /submissions 按 assignments 的 labId 过滤
                          （Submissions.tsx 的 assignmentOptions），
                          传 courseId 永远匹配不上 → 作业列表恒为空 →
                          学生第一次点「去提交」就撞上"当前没有可提交的作业"。 */}
                      <Link to={`/submissions${item.labId ? `?labId=${item.labId}` : ''}`}>
                        <Button size="small" type="primary">
                          去提交
                        </Button>
                      </Link>
                    </Space>
                  </div>
                ))}
              </Space>
            )}
          </Card>

          <Card
            title="我的课程"
            size="small"
            style={{ marginTop: 16 }}
            extra={<Link to="/courses">全部课程</Link>}
          >
            {data.courses.length === 0 ? (
              <Empty description="尚未选择任何课程" image={Empty.PRESENTED_IMAGE_SIMPLE}>
                <Button type="primary" onClick={() => navigate('/courses')}>
                  去选课
                </Button>
              </Empty>
            ) : (
              <Row gutter={[12, 12]} className="bio-stagger">
                {data.courses.map((course) => (
                  <Col xs={24} md={12} key={course.id}>
                    <Card
                      size="small"
                      variant="outlined"
                      hoverable
                      className="bio-hover-lift"
                      styles={{ body: { padding: 14 } }}
                    >
                      <Typography.Text strong>{course.title}</Typography.Text>
                      <div className="bio-muted bio-mono" style={{ marginTop: 2 }}>
                        {course.code} · {course.category}
                      </div>
                      <Progress
                        percent={course.progress}
                        size="small"
                        style={{ marginTop: 10, marginBottom: 6 }}
                      />
                      <div className="bio-muted" style={{ fontSize: 12 }}>
                        {course.moduleCount} 个模块 · {course.lessonCount} 个课时
                      </div>
                      <Button
                        type="link"
                        size="small"
                        style={{ paddingInline: 0, marginTop: 4 }}
                        onClick={() => navigate(`/courses/${course.id}`)}
                      >
                        进入课程 <ArrowRightOutlined />
                      </Button>
                    </Card>
                  </Col>
                ))}
              </Row>
            )}
          </Card>

          <Card
            title="最近实验"
            size="small"
            style={{ marginTop: 16 }}
            extra={<Link to="/labs">全部实验</Link>}
          >
            {labsQuery.isPending ? (
              <Skeleton active paragraph={{ rows: 3 }} />
            ) : labsQuery.isError ? (
              <Alert
                type="error"
                showIcon
                title={labsQuery.error instanceof Error ? labsQuery.error.message : '实验列表加载失败'}
                action={
                  <Button size="small" onClick={() => void labsQuery.refetch()}>
                    重新加载
                  </Button>
                }
              />
            ) : courseLabs.length === 0 ? (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description={
                  data.courses.length === 0
                    ? '加入课程后，这里会列出可动手实践的实验。'
                    : '已选课程暂未关联实验，可前往实验列表查看全部实验。'
                }
              >
                <Button type="primary" onClick={() => navigate('/labs')}>
                  浏览实验
                </Button>
              </Empty>
            ) : (
              <Space orientation="vertical" size={10} style={{ width: '100%' }}>
                {courseLabs.slice(0, 6).map((lab) => (
                  <div
                    key={lab.id}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      gap: 12,
                      flexWrap: 'wrap',
                      paddingBottom: 10,
                      borderBottom: '1px solid #F0F0F0',
                    }}
                  >
                    <div style={{ minWidth: 220 }}>
                      <Typography.Text strong>{lab.title}</Typography.Text>
                      <div className="bio-muted" style={{ fontSize: 12, marginTop: 2 }}>
                        {lab.category} · 环境 {lab.environment.id}@{lab.environment.version}
                        {lab.durationMinutes ? ` · 约 ${lab.durationMinutes} 分钟` : ''}
                      </div>
                    </div>
                    <Space size={4}>
                      <Link to={`/labs/${lab.id}`}>
                        <Button size="small">查看流程</Button>
                      </Link>
                      <Link to={`/workspace?labId=${lab.id}`}>
                        <Button size="small" type="primary">
                          开始实验
                        </Button>
                      </Link>
                    </Space>
                  </div>
                ))}
              </Space>
            )}
          </Card>

          <Card title="最近活动" size="small" style={{ marginTop: 16 }}>
            {data.recentActivity.length === 0 ? (
              <Empty description="暂无活动记录" image={Empty.PRESENTED_IMAGE_SIMPLE} />
            ) : (
              <Timeline
                items={data.recentActivity.map((item) => ({
                  key: item.id,
                  color: '#1677FF',
                  children: (
                    <div>
                      <Typography.Text>{item.action}</Typography.Text>
                      <div className="bio-muted" style={{ fontSize: 12 }}>
                        {formatTime(item.createdAt)}
                        {item.targetType ? ` · ${item.targetType}` : ''}
                      </div>
                    </div>
                  ),
                }))}
              />
            )}
          </Card>
        </Col>

        <Col xs={24} xl={8}>
          <Card title="提交进度" size="small">
            {mySubmissionsQuery.isPending ? (
              <Skeleton active paragraph={{ rows: 3 }} />
            ) : mySubmissionsQuery.isError ? (
              <Alert
                type="error"
                showIcon
                title={
                  mySubmissionsQuery.error instanceof Error
                    ? mySubmissionsQuery.error.message
                    : '提交记录加载失败'
                }
                action={
                  <Button size="small" onClick={() => void mySubmissionsQuery.refetch()}>
                    重新加载
                  </Button>
                }
              />
            ) : submissionStats.total === 0 ? (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description="还没有提交记录，完成实验后可在提交中心上传结果。"
              >
                <Button type="primary" onClick={() => navigate('/submissions')}>
                  前往提交中心
                </Button>
              </Empty>
            ) : (
              <Space orientation="vertical" size={10} style={{ width: '100%' }}>
                <Statistic title="累计提交" value={submissionStats.total} suffix="份" />
                <div className="bio-stat-baseline">基线：本人历史提交记录总数</div>
                <Space size={4} wrap>
                  <Tag color="blue">待批阅 {submissionStats.submitted}</Tag>
                  <Tag color="green">已批阅 {submissionStats.reviewed}</Tag>
                  <Tag color="orange">已退回 {submissionStats.returned}</Tag>
                </Space>
                <Button block onClick={() => navigate('/submissions')}>
                  查看提交记录
                </Button>
              </Space>
            )}
          </Card>

          <Card title="工作区用量" size="small" style={{ marginTop: 16 }}>
            <Progress
              percent={Math.min(100, workspace.usagePercent)}
              size="small"
              format={(p) => `${Number(p ?? 0).toFixed(1)}%`}
            />
            <div style={{ marginTop: 8, fontSize: 13 }}>
              {workspace.sizeText} / {workspace.quotaText}
            </div>
            <div className="bio-muted" style={{ fontSize: 12 }}>
              文件数：{workspace.fileCount}
              {workspace.slug ? ` · ${workspace.slug}` : ''}
            </div>
            <div className="bio-stat-baseline">基线：工作区已用空间占配额的百分比</div>
            <Button block style={{ marginTop: 12 }} onClick={() => navigate('/workspace')}>
              管理工作区
            </Button>
          </Card>

          <Card title="终端状态" size="small" style={{ marginTop: 16 }}>
            {terminal.active ? (
              <Space orientation="vertical" size={6}>
                <Space size={8}>
                  <Tag color="success">运行中</Tag>
                  <Tag>{resourceProfileLabels[terminal.profile ?? ''] ?? terminal.profile ?? '未知档位'}</Tag>
                </Space>
                <div className="bio-muted" style={{ fontSize: 12 }}>
                  启动时间：{formatTime(terminal.startedAt)}
                </div>
                <div className="bio-muted" style={{ fontSize: 12 }}>
                  当前活跃会话 {terminal.activeSessions} / {terminal.maxSessions}
                </div>
                <Button type="primary" block onClick={() => navigate('/workspace')}>
                  进入终端
                </Button>
              </Space>
            ) : (
              <Space orientation="vertical" size={6} style={{ width: '100%' }}>
                <Tag>未启动</Tag>
                <div className="bio-muted" style={{ fontSize: 12 }}>
                  当前活跃会话 {terminal.activeSessions} / {terminal.maxSessions}
                </div>
                <div className="bio-stat-baseline">基线：平台全局并发会话上限</div>
                <Button type="primary" block onClick={() => navigate('/workspace')}>
                  启动终端
                </Button>
              </Space>
            )}
          </Card>

          <Card title="公告" size="small" style={{ marginTop: 16 }}>
            {data.announcements.length === 0 ? (
              <Empty description="暂无公告" image={Empty.PRESENTED_IMAGE_SIMPLE} />
            ) : (
              <Space orientation="vertical" size={10} style={{ width: '100%' }}>
                {data.announcements.map((item) => (
                  <Alert
                    key={item.id}
                    type={
                      item.level === 'warning'
                        ? 'warning'
                        : item.level === 'error'
                          ? 'error'
                          : item.level === 'success'
                            ? 'success'
                            : 'info'
                    }
                    showIcon
                    title={item.title}
                    description={item.body}
                  />
                ))}
              </Space>
            )}
          </Card>
        </Col>
      </Row>
    </div>
  );
}
