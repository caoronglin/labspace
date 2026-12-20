import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  App,
  Button,
  Card,
  Col,
  DatePicker,
  Descriptions,
  Empty,
  Flex,
  Form,
  Input,
  Modal,
  Row,
  Segmented,
  Select,
  Skeleton,
  Space,
  Statistic,
  Tag,
  Tabs,
  Typography,
} from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { labSharedApi } from '../services/labShared';
import {
  BookOutlined,
  CheckOutlined,
  EditOutlined,
  FolderOpenOutlined,
  CloudUploadOutlined,
  ExperimentOutlined,
  FileTextOutlined,
  FlagOutlined,
  InboxOutlined,
  PlusOutlined,
  RocketOutlined,
  TeamOutlined,
  ThunderboltOutlined,
  UnorderedListOutlined,
} from '@ant-design/icons';
import dayjs, { type Dayjs } from 'dayjs';
import 'dayjs/locale/zh-cn';
import {
  api,
  type WorkbenchCapture,
  type WorkbenchItem,
  type WorkbenchPlan,
  type WorkbenchProject,
} from '../services/api';
import {
  HEALTH_CN,
  KIND_CN,
  PRIORITY_CN,
  WorkbenchItemRow as ItemRow,
  WorkbenchPanel as Panel,
  WorkbenchTaskFields as TaskFields,
  type TaskDraft,
} from '../components/workbench/WorkbenchShared';

// 8 个领域子面板全部按需懒加载，显著降低工作台首屏 chunk 体积
const InternsPanel = lazy(() => import('../components/workbench/InternsPanel'));
const BriefPanel = lazy(() => import('../components/workbench/BriefPanel'));
const DailyReadingPanel = lazy(() => import('../components/workbench/DailyReadingPanel'));
const GrowthPanel = lazy(() => import('../components/workbench/GrowthPanel'));
const PlanPanel = lazy(() => import('../components/workbench/PlanPanel'));
const ProjectsPanel = lazy(() => import('../components/workbench/ProjectsPanel'));
const RecordsPanel = lazy(() => import('../components/workbench/RecordsPanel'));
const TasksPanel = lazy(() => import('../components/workbench/TasksPanel'));

const WORKSPACE_GROUPS: { key: string; label: string; tabs: string[] }[] = [
  { key: 'daily', label: '日常执行', tabs: ['tasks', 'reading', 'records'] },
  { key: 'planning', label: '课题规划', tabs: ['projects', 'plans'] },
  { key: 'review', label: '沉淀复盘', tabs: ['growth', 'brief'] },
  { key: 'team', label: '团队协作', tabs: ['interns'] },
];
import { useAuth } from '../app/AuthContext';
import { useUrlState } from '../hooks/useTableState';
import { useDebounced } from '../hooks/useDebounced';
import { errText } from '../utils/err';
import { useNavigate } from 'react-router-dom';

dayjs.locale('zh-cn');

/* 图表组件懒加载：@ant-design/plots 不进入工作台首屏 chunk */
/* 实验记录面板按需加载，避免首发 chunk 带上模板表格 */

/** 图表懒加载占位 */

/** URL 查询参数的默认值（useUrlState 要求默认值引用稳定） */
const FILTER_DEFAULTS = { q: '', kind: 'all', tab: 'tasks' };

/* ------------------------------------------------------------------ 词典 */

export default function Workbench() {
  // "我的计划"等归属展示要用**姓名**，不是用户名
  const { me } = useAuth();
  const ownerName = me?.displayName || me?.name || me?.email || '';
  const { message } = App.useApp();
  const qc = useQueryClient();
  const navigate = useNavigate();

  const [captureText, setCaptureText] = useState('');
  const [capture, setCapture] = useState<WorkbenchCapture | null>(null);
  const [editor, setEditor] = useState<{ item?: WorkbenchItem; dueDate?: Dayjs } | null>(null);
  const [planOpen, setPlanOpen] = useState(false);
  const [projectOpen, setProjectOpen] = useState(false);
  const [taskProject, setTaskProject] = useState<WorkbenchProject | null>(null);
  // 搜索词与类型筛选放在 URL 上：刷新不丢、可分享、面板跳转回来还是同一视图
  const [filters, setFilters] = useUrlState(FILTER_DEFAULTS);
  const search = filters.q;
  const kindFilter = filters.kind;
  const tab = filters.tab;
  const setSearch = (v: string) => setFilters({ q: v });
  const setKindFilter = (v: string) => setFilters({ kind: v });
  const searchActive = Boolean(search.trim()) || kindFilter !== 'all';
  const [planForm] = Form.useForm();
  const [projectForm] = Form.useForm();
  const [taskForm] = Form.useForm();
  const [itemForm] = Form.useForm();
  const [captureForm] = Form.useForm();


  useEffect(() => {
    if (!capture) return;
    captureForm.setFieldsValue({
      title: capture.item.title,
      kind: capture.item.kind,
      priority: capture.extracted?.priority || capture.item.priority || 'normal',
      due_date: capture.extracted?.due_date ? dayjs(capture.extracted.due_date) : undefined,
      tags: capture.extracted?.tags ?? capture.item.tags ?? [],
    });
  }, [capture, captureForm]);

  useEffect(() => {
    if (!editor) return;
    const item = editor.item;
    itemForm.setFieldsValue({
      title: item?.title ?? '',
      content: item?.content ?? '',
      kind: item?.kind ?? 'task',
      priority: item?.priority ?? 'normal',
      status: item?.status ?? 'active',
      tags: item?.tags ?? [],
      project_id: item?.project_id ?? undefined,
      due_date: item?.due_date ? dayjs(item.due_date) : editor.dueDate,
    });
  }, [editor, itemForm]);

  /* ---------------------------------------------------------- 数据查询 */

  const summaryQuery = useQuery({
    queryKey: ['workbench-summary'],
    queryFn: api.workbenchSummary,
    staleTime: 30_000,
  });

  // 组员共享目录入口（v26.11）：学生在工作台最显眼的位置就能进自己的目录。
  const sharedEntryQuery = useQuery({
    queryKey: ['lab-shared', 'mine'],
    queryFn: labSharedApi.mine,
    retry: false,
    staleTime: 60_000,
  });
  const sharedEntry = sharedEntryQuery.data?.granted ? sharedEntryQuery.data : null;

  const itemsQuery = useQuery({
    queryKey: ['workbench-items', 'all'],
    queryFn: () => api.workbenchItems({ limit: 200 }),
    staleTime: 30_000,
  });

  // 输入框每敲一个字就写 URL 并发请求，节流到 300ms 后再打后端
  const debouncedSearch = useDebounced(search, 300);

  const searchQuery = useQuery({
    queryKey: ['workbench-items', 'search', debouncedSearch, kindFilter],
    queryFn: () =>
      api.workbenchItems({
        q: debouncedSearch.trim() || undefined,
        kind: kindFilter === 'all' ? undefined : kindFilter,
        limit: 100,
      }),
    enabled: searchActive,
    staleTime: 30_000,
  });

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ['workbench-summary'] });
    void qc.invalidateQueries({ queryKey: ['workbench-items'] });
  };

  /* ---------------------------------------------------------- 变更操作 */

  const captureMutation = useMutation({
    mutationFn: (text: string) => api.workbenchCapture(text),
    onSuccess: (data) => {
      setCapture(data);
      invalidate();
    },
    onError: (e: Error) => message.error(`捕获失败：${errText(e)}`),
  });

  const confirmCaptureMutation = useMutation({
    mutationFn: async (data: WorkbenchCapture) => {
      const edited = captureForm.getFieldsValue();
      return api.workbenchUpdateItem(data.item.id, {
        kind: edited.kind || data.item.kind,
        title: (edited.title || data.item.title || '').trim(),
        content: data.item.content,
        priority: edited.priority || data.item.priority,
        tags: edited.tags ?? data.item.tags,
        due_date: edited.due_date ? edited.due_date.format('YYYY-MM-DD') : null,
      });
    },
    onSuccess: () => {
      message.success('已写入工作台');
      setCapture(null);
      setCaptureText('');
      captureForm.resetFields();
      invalidate();
    },
    onError: (e: Error) => message.error(`写入失败：${errText(e)}`),
  });

  const discardCaptureMutation = useMutation({
    mutationFn: (id: string) => api.workbenchDeleteItem(id),
    onSuccess: (_r, id) => {
      // 重新编辑：删除临时条目并把原文回填输入框
      const prev = capture?.item;
      if (prev && prev.id === id) setCaptureText(prev.content || prev.title || '');
      setCapture(null);
      invalidate();
    },
    onError: (e: Error) => message.error(`清理失败：${errText(e)}`),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Partial<WorkbenchItem> }) =>
      api.workbenchUpdateItem(id, body),
    onSuccess: () => {
      message.success('已更新');
      invalidate();
    },
    onError: (e: Error) => message.error(`更新失败：${errText(e)}`),
  });

  const saveItemMutation = useMutation({
    mutationFn: ({ id, body }: { id?: string; body: Partial<WorkbenchItem> }) =>
      id ? api.workbenchUpdateItem(id, body) : api.workbenchCreateItem(body),
    onSuccess: (_res, vars) => {
      message.success(vars.id ? '已保存修改' : '任务已创建');
      setEditor(null);
      itemForm.resetFields();
      invalidate();
    },
    onError: (e: Error) => message.error(`保存失败：${errText(e)}`),
  });

  /**
   * 删除后 6 秒内可撤销。
   *
   * 之前只有一句「已删除」的提示，误删即永久丢失；这里把删掉的整条记录
   * 留在闭包里，撤销时按原字段重建（保留标题/内容/标签/优先级/截止日期）。
   */
  const deleteMutation = useMutation({
    mutationFn: (item: WorkbenchItem) => api.workbenchDeleteItem(item.id).then(() => item),
    onSuccess: (item) => {
      invalidate();
      const key = `wb-undo-${item.id}`;
      message.open({
        key,
        type: 'success',
        duration: 6,
        content: (
          <Flex gap={12} align="center">
            <span>已删除「{item.title || '未命名'}」</span>
            <Button
              size="small"
              type="link"
              style={{ padding: 0, height: 'auto' }}
              onClick={() => {
                message.destroy(key);
                undoMutation.mutate(item);
              }}
            >
              撤销
            </Button>
          </Flex>
        ),
      });
    },
    onError: (e: Error) => message.error(`删除失败：${errText(e)}`),
  });

  const undoMutation = useMutation({
    mutationFn: (item: WorkbenchItem) =>
      api.workbenchCreateItem({
        kind: item.kind,
        title: item.title,
        content: item.content,
        tags: item.tags,
        priority: item.priority,
        due_date: item.due_date ?? undefined,
        project_id: item.project_id ?? undefined,
        plan_id: item.plan_id ?? undefined,
        status: item.status,
      }),
    onSuccess: () => {
      message.success('已恢复');
      invalidate();
    },
    onError: (e: Error) => message.error(`恢复失败：${errText(e)}`),
  });

  const createPlanMutation = useMutation({
    mutationFn: (body: Partial<WorkbenchPlan>) => api.workbenchCreatePlan(body),
    onSuccess: () => {
      message.success('计划已创建');
      setPlanOpen(false);
      planForm.resetFields();
      invalidate();
    },
    onError: (e: Error) => message.error(`创建失败：${errText(e)}`),
  });

  /** 按草稿逐条创建任务并挂到项目下；空标题的行直接跳过。 */
  const createProjectTasks = async (projectID: string, tasks?: TaskDraft[]) => {
    let count = 0;
    for (const task of tasks ?? []) {
      const title = (task.title || '').trim();
      if (!title) continue;
      await api.workbenchCreateItem({
        kind: 'task',
        title,
        content: '',
        priority: task.priority || 'normal',
        status: 'active',
        project_id: projectID,
        due_date: task.due_date ? task.due_date.format('YYYY-MM-DD') : undefined,
      });
      count += 1;
    }
    return count;
  };

  const createProjectMutation = useMutation({
    mutationFn: async ({ project, tasks }: { project: Partial<WorkbenchProject>; tasks?: TaskDraft[] }) => {
      const res = await api.workbenchCreateProject(project);
      let count = 0;
      let taskError = '';
      try {
        count = await createProjectTasks(res.project.id, tasks);
      } catch (e) {
        // 项目已经落库，任务失败不能连累项目，提示后由用户在卡片上补加
        taskError = errText(e as Error);
      }
      return { project: res.project, count, taskError };
    },
    onSuccess: (res) => {
      if (res.taskError) message.warning(`项目已创建，但任务安排中断：${res.taskError}`);
      else message.success(res.count ? `项目已创建，已安排 ${res.count} 项任务` : '项目已创建');
      setProjectOpen(false);
      projectForm.resetFields();
      invalidate();
    },
    onError: (e: Error) => message.error(`创建失败：${errText(e)}`),
  });

  const addTasksMutation = useMutation({
    mutationFn: ({ project, tasks }: { project: WorkbenchProject; tasks?: TaskDraft[] }) =>
      createProjectTasks(project.id, tasks),
    onSuccess: (count, { project }) => {
      message.success(`已为「${project.name}」添加 ${count} 项任务`);
      setTaskProject(null);
      taskForm.resetFields();
      invalidate();
    },
    onError: (e: Error) => message.error(`添加失败：${errText(e)}`),
  });

  /* ---------------------------------------------------------- 派生数据 */

  const summary = summaryQuery.data;
  const allItems = itemsQuery.data?.items ?? [];

  const actionItems = useMemo(() => allItems.filter((i) => i.kind === 'task'), [allItems]);
  const growthAndKnowledgeCount = useMemo(
    () => allItems.filter((i) => i.kind === 'memory' || i.kind === 'knowledge' || i.kind === 'idea').length,
    [allItems],
  );
  const projects: WorkbenchProject[] = summary?.projects ?? [];



  const stats = summary?.stats;

  const searchItems = searchQuery.data?.items ?? [];
  const searchTotal = searchQuery.data?.total ?? 0;

  const loading = summaryQuery.isLoading && !summary;
  const error = summaryQuery.error as Error | null;

  /* ---------------------------------------------------------- 渲染 */


  const submitCapture = () => {
    const text = captureText.trim();
    if (!text) {
      message.warning('请输入内容');
      return;
    }
    captureMutation.mutate(text);
  };

  const submitPlan = (values: {
    title: string;
    outcome?: string;
    horizon?: string;
    metrics?: string;
    next_step?: string;
    due_date?: Dayjs;
    kind?: string;
  }) => {
    createPlanMutation.mutate({
      kind: values.kind === 'stage' ? 'stage' : 'direction',
      title: values.title.trim(),
      outcome: values.outcome ?? '',
      horizon: values.horizon ?? '',
      metrics: values.metrics ?? '',
      next_step: values.next_step ?? '',
      due_date: values.due_date ? values.due_date.format('YYYY-MM-DD') : null,
    });
  };

  const submitProject = (values: {
    name: string;
    description?: string;
    next_step?: string;
    health?: string;
    status?: string;
    due_date?: Dayjs;
    tasks?: TaskDraft[];
  }) => {
    createProjectMutation.mutate({
      project: {
        name: values.name.trim(),
        description: values.description ?? '',
        next_step: values.next_step ?? '',
        health: values.health ?? 'on_track',
        status: values.status ?? 'active',
        due_date: values.due_date ? values.due_date.format('YYYY-MM-DD') : null,
      },
      tasks: values.tasks,
    });
  };

  const submitItem = (values: {
    title: string;
    content?: string;
    kind?: string;
    priority?: string;
    status?: string;
    tags?: string[];
    project_id?: string;
    due_date?: Dayjs;
  }) => {
    saveItemMutation.mutate({
      id: editor?.item?.id,
      body: {
        title: values.title.trim(),
        content: values.content ?? '',
        kind: values.kind ?? 'task',
        priority: values.priority ?? 'normal',
        status: values.status ?? 'active',
        tags: values.tags ?? [],
        project_id: values.project_id ?? null,
        due_date: values.due_date ? values.due_date.format('YYYY-MM-DD') : null,
      },
    });
  };

  return (
    <Flex vertical gap={16} className="d509-enter">
      {/* ------------------------------------------------ 页面标题 + 全局检索 */}
      <Flex align="center" justify="space-between" wrap gap={12}>
        <div>
          <Typography.Title level={3} style={{ margin: 0, fontSize: 22, fontWeight: 700 }}>
            个人工作台
          </Typography.Title>
          <Typography.Text type="secondary" style={{ fontSize: 13 }}>
            记录、聚焦、推进——任务、文献、实验记录与项目都在这里汇合
          </Typography.Text>
        </div>
        <Flex gap={8} align="center" wrap>
          <Input.Search
            allowClear
            placeholder="全局检索工作台事项…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ width: 260 }}
          />
          {searchActive ? (
            <Select
              size="middle"
              value={kindFilter}
              onChange={(v) => setKindFilter(String(v))}
              style={{ width: 108 }}
              options={[
                { value: 'all', label: '全部类型' },
                { value: 'task', label: '任务' },
                { value: 'project', label: '项目' },
                { value: 'idea', label: '想法' },
                { value: 'knowledge', label: '知识' },
                { value: 'memory', label: '记忆' },
                { value: 'note', label: '随手记' },
              ]}
            />
          ) : null}
        </Flex>
      </Flex>

      {/* --------------------------------------- 检索结果（紧跟顶栏展开，不藏在页底） */}
      {searchActive ? (
        <Panel
          title={
            <Flex gap={8} align="center">
              <ExperimentOutlined style={{ color: 'var(--ant-color-primary)' }} />
              全局检索结果
              <Tag variant="filled" style={{ margin: 0 }}>{searchTotal} 条</Tag>
            </Flex>
          }
          extra={
            <Button
              size="small"
              type="link"
              onClick={() => {
                setSearch('');
                setKindFilter('all');
              }}
            >
              清除检索
            </Button>
          }
        >
          {searchQuery.isLoading ? (
            <Skeleton active paragraph={{ rows: 3 }} />
          ) : searchQuery.error ? (
            <Alert
              type="error"
              showIcon
              variant="filled"
              title="检索失败"
              description={(searchQuery.error as Error).message}
              action={
                <Button size="small" type="primary" onClick={() => void searchQuery.refetch()}>
                  重试
                </Button>
              }
            />
          ) : searchItems.length === 0 ? (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="没有匹配的条目" />
          ) : (
            <Flex vertical gap={8}>
              {searchItems.map((i) => (
                <ItemRow
                  key={i.id}
                  item={i}
                  busy={updateMutation.isPending}
                  onDone={(item) => updateMutation.mutate({ id: item.id, body: { status: 'done' } })}
                  onDelete={(item) => deleteMutation.mutate(item)}
                />
              ))}
            </Flex>
          )}
        </Panel>
      ) : null}

      {/* --------------------------------------- 组员共享文件：紧凑单行快捷栏 */}
      {sharedEntry ? (
        <div className="d509-wb-shared-bar">
          <Flex align="center" justify="space-between" gap={12} wrap>
            <Flex align="center" gap={10} wrap style={{ minWidth: 0 }}>
              <FolderOpenOutlined style={{ color: 'var(--ant-color-primary)', fontSize: 16 }} />
              <Typography.Text strong style={{ fontSize: 13.5 }}>组员共享文件</Typography.Text>
              <Tag color="blue" variant="filled" style={{ margin: 0 }}>{sharedEntry.folder ?? ''}</Tag>
              <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
                按学号归位，导师可直接批注；个人目录互相隔离
              </Typography.Text>
            </Flex>
            <Space size={8} wrap>
              <Button
                size="small"
                type="primary"
                icon={<CloudUploadOutlined />}
                onClick={() =>
                  navigate(
                    `/files?source=users&dir=${encodeURIComponent(sharedEntry.path ?? '')}`,
                  )
                }
              >
                进入上传
              </Button>
              <Button size="small" onClick={() => navigate('/shared')}>看目录</Button>
            </Space>
          </Flex>
        </div>
      ) : null}

      {/* ------------------------------------------------ 错误态 */}
      {error ? (
        <Alert
          type="error"
          showIcon
          variant="filled"
          title="工作台数据加载失败"
          description={error.message}
          action={
            <Button size="small" type="primary" onClick={() => void summaryQuery.refetch()}>
              重试
            </Button>
          }
        />
      ) : null}

      {/* ------------------------------------------------ 顶部 Bento：AI 指挥中心 + 今日概览 */}
      <Row gutter={[14, 14]} align="stretch">
        <Col xs={24} xl={14}>
          <Panel
            title={
              <Flex gap={8} align="center">
                <ThunderboltOutlined style={{ color: 'var(--ant-color-primary)' }} />
                AI 指挥中心
              </Flex>
            }
            extra={
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                Enter 记录 · Shift+Enter 换行
              </Typography.Text>
            }
          >
            <Input.TextArea
              rows={3}
              value={captureText}
              onChange={(e) => setCaptureText(e.target.value)}
              onPressEnter={(e) => {
                if (!e.shiftKey) {
                  e.preventDefault();
                  submitCapture();
                }
              }}
              placeholder="例如：明天下午提交论文修改稿 / 想做一个每周复盘模板"
            />
            <Flex gap={8} align="center" justify="space-between" style={{ marginTop: 10 }}>
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                AI 自动识别类型、截止日期、标签与优先级
              </Typography.Text>
              <Button
                type="primary"
                icon={<PlusOutlined />}
                loading={captureMutation.isPending}
                onClick={submitCapture}
              >
                快速记录
              </Button>
            </Flex>
          </Panel>
        </Col>
        <Col xs={24} xl={10}>
          <Panel
            title={
              <Flex gap={8} align="center">
                <InboxOutlined style={{ color: 'var(--ant-color-primary)' }} />
                今日概览
              </Flex>
            }
            extra={
              <Flex gap={6} align="center">
                <Tag variant="filled" style={{ margin: 0, fontSize: 11.5 }}>
                  长期计划 {stats?.activeDirections ?? 0}
                </Tag>
                <Tag variant="filled" style={{ margin: 0, fontSize: 11.5 }}>
                  收件箱 {stats?.inbox ?? 0}
                </Tag>
              </Flex>
            }
          >
            {loading ? (
              <Skeleton active paragraph={{ rows: 2 }} />
            ) : (
              <div className="d509-wb-kpi-grid">
                <div className="d509-wb-kpi-tile">
                  <Statistic title="进行中任务" value={stats?.activeTasks ?? 0} />
                </div>
                <div className="d509-wb-kpi-tile">
                  <Statistic
                    title="逾期 / 今日到期"
                    value={summary?.today?.overdue?.length ?? 0}
                    suffix={
                      <Typography.Text type="secondary" style={{ fontSize: 13 }}>
                        / {summary?.today?.dueToday?.length ?? 0}
                      </Typography.Text>
                    }
                    styles={{
                      content:
                        (summary?.today?.overdue?.length ?? 0) > 0
                          ? { color: 'var(--ant-color-error)' }
                          : undefined,
                    }}
                  />
                </div>
                <div className="d509-wb-kpi-tile">
                  <Statistic title="进行中项目" value={stats?.activeProjects ?? 0} />
                </div>
                <div className="d509-wb-kpi-tile">
                  <Statistic title="本周已完成" value={stats?.completedThisWeek ?? 0} />
                </div>
              </div>
            )}
          </Panel>
        </Col>
      </Row>

      {/* ------------------------------------------------ 主视图分页（4 大工作域 + 按需懒加载） */}
      <Card
        size="small"
        className="d509-card"
        style={{ borderRadius: 16 }}
        title={
          <Segmented
            size="small"
            value={WORKSPACE_GROUPS.find((g) => g.tabs.includes(tab))?.key ?? 'daily'}
            onChange={(val) => {
              const target = WORKSPACE_GROUPS.find((g) => g.key === String(val));
              if (target && !target.tabs.includes(tab)) {
                setFilters({ tab: target.tabs[0] });
              }
            }}
            options={WORKSPACE_GROUPS.map((g) => ({ value: g.key, label: g.label }))}
          />
        }
      >
        <Suspense fallback={<Skeleton active paragraph={{ rows: 5 }} style={{ padding: 12 }} />}>
        <Tabs
          activeKey={tab}
          onChange={(k) => setFilters({ tab: k })}
          items={[
            {
              key: 'tasks',
              label: (
                <Flex gap={6} align="center">
                  <UnorderedListOutlined /> 任务
                  <Tag style={{ margin: 0 }}>{actionItems.length}</Tag>
                </Flex>
              ),
              children: <TasksPanel />,
            },
            {
              key: 'reading',
              label: (
                <Flex gap={6} align="center">
                  <BookOutlined /> 每日文献
                </Flex>
              ),
              children: <DailyReadingPanel />,
            },
            {
              key: 'records',
              label: (
                <Flex gap={6} align="center">
                  <ExperimentOutlined /> 实验记录
                </Flex>
              ),
              children: <RecordsPanel />,
            },
            {
              key: 'plans',
              label: (
                <Flex gap={6} align="center">
                  <FlagOutlined /> 计划与方向
                </Flex>
              ),
              children: <PlanPanel owner={ownerName} />,
            },
            {
              key: 'projects',
              label: (
                <Flex gap={6} align="center">
                  <RocketOutlined /> 项目
                  <Tag style={{ margin: 0 }}>{projects.length}</Tag>
                </Flex>
              ),
              children: <ProjectsPanel />,
            },
            {
              key: 'interns',
              label: (
                <Flex gap={6} align="center">
                  <TeamOutlined /> 实习生绑定
                </Flex>
              ),
              children: <InternsPanel />,
            },
            {
              key: 'growth',
              label: (
                <Flex gap={6} align="center">
                  <ExperimentOutlined /> 成长与知识
                  <Tag style={{ margin: 0 }}>{growthAndKnowledgeCount}</Tag>
                </Flex>
              ),
              children: <GrowthPanel />,
            },
            {
              key: 'brief',
              label: (
                <Flex gap={6} align="center">
                  <FileTextOutlined /> 简报与趋势
                </Flex>
              ),
              children: <BriefPanel />,
            },
          ].filter((item) => {
            const activeGroup = WORKSPACE_GROUPS.find((g) => g.tabs.includes(tab)) ?? WORKSPACE_GROUPS[0];
            return activeGroup.tabs.includes(item.key);
          })}
        />
        </Suspense>
      </Card>




      {/* ------------------------------------------------ 新建 / 编辑事项 Modal */}
      <Modal
        open={!!editor}
        title={editor?.item ? '编辑事项' : '新建任务'}
        okText={editor?.item ? '保存' : '创建'}
        cancelText="取消"
        confirmLoading={saveItemMutation.isPending}
        onOk={() => itemForm.submit()}
        onCancel={() => {
          setEditor(null);
          itemForm.resetFields();
        }}
        destroyOnHidden
      >
        <Form form={itemForm} layout="vertical" onFinish={submitItem} requiredMark={false}>
          <Form.Item name="title" label="标题" rules={[{ required: true, message: '请输入标题' }]}>
            <Input placeholder="例如：整理本周实验数据" />
          </Form.Item>
          <Row gutter={12}>
            <Col span={8}>
              <Form.Item name="kind" label="类型">
                <Select
                  options={Object.entries(KIND_CN).map(([value, label]) => ({ value, label }))}
                />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item name="priority" label="优先级">
                <Select
                  options={Object.entries(PRIORITY_CN).map(([value, label]) => ({ value, label }))}
                />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item name="status" label="状态">
                <Select
                  options={[
                    { value: 'active', label: '进行中' },
                    { value: 'done', label: '已完成' },
                    { value: 'paused', label: '已暂停' },
                  ]}
                />
              </Form.Item>
            </Col>
          </Row>
          <Row gutter={12}>
            <Col span={12}>
              <Form.Item name="due_date" label="截止日期">
                <DatePicker style={{ width: '100%' }} format="YYYY-MM-DD" allowClear />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="project_id" label="所属项目">
                <Select
                  allowClear
                  placeholder="可选"
                  options={projects.map((p) => ({ value: p.id, label: p.name }))}
                />
              </Form.Item>
            </Col>
          </Row>
          <Form.Item name="tags" label="标签">
            <Select mode="tags" placeholder="输入后回车添加" tokenSeparators={[',', ' ']} />
          </Form.Item>
          <Form.Item name="content" label="说明">
            <Input.TextArea rows={3} placeholder="补充背景、验收标准或链接" />
          </Form.Item>
        </Form>
      </Modal>

      {/* ------------------------------------------------ 捕获确认 Modal */}
      <Modal
        open={!!capture}
        title="AI 捕获结果"
        onCancel={() => setCapture(null)}
        footer={null}
        width={560}
        destroyOnHidden
      >
        {capture ? (
          <Flex vertical gap={16}>
            <Form form={captureForm} layout="vertical" requiredMark={false}>
              <Form.Item
                name="title"
                label="标题"
                rules={[{ required: true, message: '请输入标题' }]}
              >
                <Input />
              </Form.Item>
              <Row gutter={12}>
                <Col span={8}>
                  <Form.Item name="kind" label="类型">
                    <Select
                      options={Object.entries(KIND_CN).map(([value, label]) => ({ value, label }))}
                    />
                  </Form.Item>
                </Col>
                <Col span={8}>
                  <Form.Item name="priority" label="优先级">
                    <Select
                      options={Object.entries(PRIORITY_CN).map(([value, label]) => ({ value, label }))}
                    />
                  </Form.Item>
                </Col>
                <Col span={8}>
                  <Form.Item name="due_date" label="截止日期">
                    <DatePicker style={{ width: '100%' }} format="YYYY-MM-DD" allowClear />
                  </Form.Item>
                </Col>
              </Row>
              <Form.Item name="tags" label="标签">
                <Select mode="tags" placeholder="输入后回车添加" tokenSeparators={[',', ' ']} />
              </Form.Item>
            </Form>
            <Descriptions
              column={1}
              size="small"
              items={[
                {
                  key: 'reason',
                  label: '判断依据',
                  children: (
                    <Typography.Text style={{ fontSize: 13 }}>{capture.ai_reason || '—'}</Typography.Text>
                  ),
                },
                {
                  key: 'confidence',
                  label: '置信度',
                  children: (
                    <Typography.Text strong style={{ fontSize: 13 }}>
                      {Math.round(Number(capture.confidence ?? 0) * 100)}%
                    </Typography.Text>
                  ),
                },
              ]}
            />
            <Flex gap={8} justify="flex-end">
              <Button
                icon={<EditOutlined />}
                loading={discardCaptureMutation.isPending}
                onClick={() => discardCaptureMutation.mutate(capture.item.id)}
              >
                重新编辑
              </Button>
              <Button
                type="primary"
                icon={<CheckOutlined />}
                loading={confirmCaptureMutation.isPending}
                onClick={() => {
                  captureForm
                    .validateFields()
                    .then(() => confirmCaptureMutation.mutate(capture))
                    .catch(() => undefined);
                }}
              >
                确认写入
              </Button>
            </Flex>
          </Flex>
        ) : null}
      </Modal>

      {/* ------------------------------------------------ 新建计划 Modal */}
      <Modal
        open={planOpen}
        title="新建计划"
        okText="创建"
        cancelText="取消"
        confirmLoading={createPlanMutation.isPending}
        onOk={() => planForm.submit()}
        onCancel={() => {
          setPlanOpen(false);
          planForm.resetFields();
        }}
        destroyOnHidden
      >
        <Form form={planForm} layout="vertical" onFinish={submitPlan} requiredMark={false}>
          <Form.Item
            name="title"
            label="标题"
            rules={[{ required: true, message: '请输入计划标题' }]}
          >
            <Input placeholder="例如：完成第一篇论文投稿" />
          </Form.Item>
          <Form.Item name="kind" label="类型" initialValue="direction">
            <Select
              options={[
                { value: 'direction', label: '长期方向' },
                { value: 'stage', label: '阶段计划' },
              ]}
            />
          </Form.Item>
          <Form.Item name="outcome" label="目标结果">
            <Input placeholder="达成什么算成功？" />
          </Form.Item>
          <Form.Item name="horizon" label="周期">
            <Input placeholder="例如：本季度 / 三周内" />
          </Form.Item>
          <Form.Item name="metrics" label="衡量指标">
            <Input placeholder="例如：完成 3 次实验" />
          </Form.Item>
          <Form.Item name="next_step" label="下一步">
            <Input placeholder="接下来具体做什么？" />
          </Form.Item>
          <Form.Item name="due_date" label="截止日期">
            <DatePicker style={{ width: '100%' }} format="YYYY-MM-DD" allowClear />
          </Form.Item>
        </Form>
      </Modal>

      {/* ------------------------------------------------ 新建项目 Modal */}
      <Modal
        open={projectOpen}
        title="新建项目"
        okText="创建"
        cancelText="取消"
        confirmLoading={createProjectMutation.isPending}
        onOk={() => projectForm.submit()}
        onCancel={() => {
          setProjectOpen(false);
          projectForm.resetFields();
        }}
        destroyOnHidden
      >
        <Form form={projectForm} layout="vertical" onFinish={submitProject} requiredMark={false}>
          <Form.Item
            name="name"
            label="项目名称"
            rules={[{ required: true, message: '请输入项目名称' }]}
          >
            <Input placeholder="例如：玉米 bZIP 基因家族分析" />
          </Form.Item>
          <Form.Item name="health" label="健康度" initialValue="on_track">
            <Select
              options={Object.entries(HEALTH_CN).map(([value, label]) => ({ value, label }))}
            />
          </Form.Item>
          <Form.Item name="status" label="状态" initialValue="active">
            <Select
              options={[
                { value: 'active', label: '进行中' },
                { value: 'paused', label: '已暂停' },
                { value: 'done', label: '已完成' },
              ]}
            />
          </Form.Item>
          <Form.Item name="next_step" label="下一步">
            <Input placeholder="接下来具体做什么？" />
          </Form.Item>
          <Form.Item name="description" label="说明">
            <Input.TextArea rows={2} placeholder="项目背景、范围或数据来源" />
          </Form.Item>
          <Form.Item label="任务安排（可选）" extra="创建后任务会自动挂到该项目下，可在项目卡片里勾选完成。">
            <TaskFields />
          </Form.Item>
          <Form.Item name="due_date" label="截止日期">
            <DatePicker style={{ width: '100%' }} format="YYYY-MM-DD" allowClear />
          </Form.Item>
        </Form>
      </Modal>

      {/* ------------------------------------------------ 项目追加任务 Modal */}
      <Modal
        open={Boolean(taskProject)}
        title={`安排任务：${taskProject?.name || ''}`}
        okText="添加"
        cancelText="取消"
        width={640}
        confirmLoading={addTasksMutation.isPending}
        onOk={() => taskForm.submit()}
        onCancel={() => {
          setTaskProject(null);
          taskForm.resetFields();
        }}
        destroyOnHidden
      >
        <Form
          form={taskForm}
          layout="vertical"
          requiredMark={false}
          onFinish={(v: { tasks?: TaskDraft[] }) =>
            taskProject ? addTasksMutation.mutate({ project: taskProject, tasks: v.tasks }) : undefined
          }
        >
          <Form.Item label="任务">
            <TaskFields />
          </Form.Item>
        </Form>
      </Modal>
    </Flex>
  );
}
