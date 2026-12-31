import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  Alert,
  App,
  Checkbox,
  Progress,
  Collapse,
  Button,
  Descriptions,
  Skeleton,
  Space,
  Tag,
  Typography,
} from 'antd';
import {
  ArrowLeftOutlined,
  ClockCircleOutlined,
  CodeOutlined,
  DatabaseOutlined,
  ExperimentOutlined,
  FileTextOutlined,
} from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type LabSummary } from '../services/api';
import { useAuth } from '../app/AuthContext';
import StepKnowledgeCheck from '../components/course/StepKnowledgeCheck';
import { contentStatusText, labCategoryText, resourceProfileText } from '../app/labels';

export default function LabDetailPage() {
  const { labId } = useParams<{ labId: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const queryKey = ['lab', labId, user?.id] as const;
  const update = useMutation({
    mutationFn: ({ key, completed }: { key: string; completed: boolean }) =>
      api.setLabStep(labId ?? '', key, completed),
    onSuccess: (checklist) => {
      queryClient.setQueryData<LabSummary>(queryKey, (value) => value ? { ...value, checklist } : value);
      void queryClient.invalidateQueries({ queryKey });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (err: Error) => message.error(err.message),
  });

  const { data: lab, isLoading, error } = useQuery({
    queryKey,
    queryFn: () => api.lab(labId ?? ''),
    enabled: Boolean(labId),
  });

  if (isLoading) {
    return (
      <div className="bio-page">
        <div className="bio-course-hero bio-course-skeleton-hero">
          <Skeleton active paragraph={{ rows: 3 }} />
        </div>
        <div className="bio-course-layout bio-course-layout--loading">
          <div className="bio-glass-card bio-course-skeleton-panel">
            <Skeleton active paragraph={{ rows: 8 }} />
          </div>
        </div>
      </div>
    );
  }

  if (error || !lab) {
    return (
      <div className="bio-page">
        <div className="bio-surface-panel">
          <Alert
            type="error"
            showIcon
            title="实验信息加载失败"
            description={String(error?.message ?? '实验不存在')}
          />
          <Button icon={<ArrowLeftOutlined />} onClick={() => navigate('/labs')}>
            返回实验列表
          </Button>
        </div>
      </div>
    );
  }

  const steps = lab.steps ?? [];
  const completed = lab.checklist?.items.filter((item) => item.completed).length ?? 0;
  const next = lab.checklist?.items.findIndex((item) => !item.completed) ?? -1;
  const percent = steps.length ? Math.round(completed * 100 / steps.length) : 0;
  const datasets = lab.datasets ?? [];
  const objectives = lab.objectives ?? [];
  const validation = lab.validationCriteria ?? [];
  const submission = lab.submissionRequirements ?? {};
  const categoryLabel = labCategoryText(lab.category);
  const profileLabel = resourceProfileText(lab.resourceProfile);
  const statusLabel = contentStatusText(lab.status);
  const envLabel = `${lab.environment.id}@${lab.environment.version}`;
  const submissionDescription =
    typeof submission.description === 'string' ? submission.description : '';
  const requiredFiles = Array.isArray(submission.required_files)
    ? submission.required_files.map(String)
    : [];
  const acceptedFormats = Array.isArray(submission.accepted_formats)
    ? submission.accepted_formats.map(String)
    : [];
  const maxFileSize =
    typeof submission.max_file_size_mb === 'number'
      ? submission.max_file_size_mb
      : null;
  const submissionNotes = typeof submission.notes === 'string' ? submission.notes : '';
  const hasSubmission =
    Boolean(submissionDescription) ||
    requiredFiles.length > 0 ||
    acceptedFormats.length > 0 ||
    maxFileSize !== null ||
    Boolean(submissionNotes);

  return (
    <div className="bio-page bio-lab-page">
      <section className="bio-course-hero bio-lab-hero">
        <div className="bio-course-hero-copy">
          <div className="bio-course-hero-top">
            <Link to="/labs" className="bio-back-link">
              <ArrowLeftOutlined />
              实践实验
            </Link>
            <div className="bio-hero-badges">
              <span className="bio-code-badge">{envLabel}</span>
              <span className="bio-soft-badge">{categoryLabel}</span>
              <span className="bio-soft-badge">{profileLabel}</span>
              <span
                className={`bio-soft-badge bio-status-badge${
                  lab.status === 'published' ? ' is-live' : ''
                }`}
              >
                {statusLabel}
              </span>
            </div>
          </div>

          <h1 className="bio-course-hero-title">{lab.title}</h1>
          {lab.summary ? <p className="bio-course-hero-summary">{lab.summary}</p> : null}

          <div className="bio-course-hero-facts">
            <span>
              <ExperimentOutlined />
              {envLabel}
            </span>
            <span>
              <FileTextOutlined />
              {steps.length} 个步骤
            </span>
            <span>
              <DatabaseOutlined />
              {datasets.length} 个数据集
            </span>
            {lab.durationMinutes ? (
              <span>
                <ClockCircleOutlined />
                预计 {lab.durationMinutes} 分钟
              </span>
            ) : null}
          </div>

          <div className="bio-course-hero-actions">
            <Button
              type="primary"
              size="large"
              icon={<CodeOutlined />}
              onClick={() => navigate(`/workspace?labId=${encodeURIComponent(lab.id)}`)}
            >
              打开工作区终端
            </Button>
            <a href="#bio-lab-submit" className="bio-hero-secondary-link">
              查看提交要求
            </a>
          </div>
        </div>

        <div className="bio-course-hero-progress bio-lab-hero-side bio-glass-card">
          <div className="bio-hero-progress-head">
            <span>我的实践记录</span>
            <span>{completed} / {steps.length} 步</span>
          </div>
          <Progress percent={percent} showInfo={false} aria-label="我的实验步骤进度" />
          <div className="bio-lab-hero-stats">
            <div>
              <strong>{completed}/{steps.length}</strong>
              <span>已自检步骤</span>
            </div>
            <div>
              <strong>{datasets.length}</strong>
              <span>所需数据集</span>
            </div>
            <div>
              <strong>{lab.durationMinutes ?? '—'}</strong>
              <span>预计分钟</span>
            </div>
          </div>
        </div>
      </section>

      <div className="bio-lab-layout">
        <main className="bio-lab-main">
          <section className="bio-glass-card bio-detail-section">
            <header className="bio-detail-section-head">
              <span className="bio-module-kicker">01 · 导读</span>
              <h2>实验介绍</h2>
            </header>
            <div className="bio-detail-section-body">
              {lab.introduction ? (
                <p className="bio-rich-text">{lab.introduction}</p>
              ) : (
                <p className="bio-rich-text bio-muted">
                  {lab.summary || '暂无实验介绍'}
                </p>
              )}
            </div>
          </section>

          <section className="bio-glass-card bio-detail-section">
            <header className="bio-detail-section-head">
              <span className="bio-module-kicker">02 · 目标</span>
              <h2>学习目标</h2>
            </header>
            <div className="bio-detail-section-body">
              {objectives.length === 0 ? (
                <p className="bio-empty-inline">暂无学习目标</p>
              ) : (
                <ul className="bio-lab-objectives">
                  {objectives.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              )}
            </div>
          </section>

          <section className="bio-glass-card bio-detail-section">
            <header className="bio-detail-section-head">
              <span className="bio-module-kicker">03 · 知识准备</span>
              <h2>背景知识</h2>
            </header>
            <div className="bio-detail-section-body">
              {lab.background ? (
                <p className="bio-rich-text">{lab.background}</p>
              ) : (
                <p className="bio-empty-inline">暂无背景知识</p>
              )}
            </div>
          </section>

          <section className="bio-glass-card bio-detail-section">
            <header className="bio-detail-section-head">
              <span className="bio-module-kicker">04 · 数据准备</span>
              <h2>所需数据集</h2>
            </header>
            <div className="bio-detail-section-body">
              {datasets.length === 0 ? (
                <p className="bio-empty-inline">本实验不需要额外数据集</p>
              ) : (
                <div className="bio-lab-datasets-row">
                  {datasets.map((slug) => (
                    <Tag
                      key={slug}
                      color="cyan"
                      className="bio-mono bio-lab-dataset-tag"
                      icon={<DatabaseOutlined />}
                    >
                      {slug}
                    </Tag>
                  ))}
                  <Link to="/datasets" className="bio-inline-link">
                    查看数据集中心
                  </Link>
                </div>
              )}
            </div>
          </section>

          <section className="bio-glass-card bio-detail-section">
            <header className="bio-detail-section-head">
              <span className="bio-module-kicker">引导实践 · 自检</span>
              <h2>逐步完成实验</h2>
            </header>
            <div className="bio-detail-section-body">
              <div className="bio-guided-summary">
                <Typography.Text strong aria-live="polite">已自检 {completed} / {steps.length} 步</Typography.Text>
                <Progress percent={percent} aria-label="实践完成比例" />
                {next >= 0 && <Button size="small" onClick={() => document.getElementById(`lab-step-${next}`)?.focus()}>继续下一步</Button>}
              </div>
              <Alert className="bio-guided-note" type="info" showIcon
                title={lab.checklist?.canRecord ? '先实践，再自检' : '当前为预览模式'}
                description={lab.checklist?.canRecord ? '运行后展开预期结果进行对照，勾选仅记录自检进度，不代表教师评分或命令已被验证。' : '加入已发布的所属课程后可记录自检进度。'}/>
              {steps.length === 0 ? (
                <p className="bio-empty-inline">暂无执行步骤</p>
              ) : (
                <ol className="bio-lab-steps">
                  {steps.map((step, index) => (
                    <li id={`lab-step-${index}`} tabIndex={-1} key={lab.checklist?.items[index]?.key ?? `${index}-${step.title}`} className={`bio-lab-step bio-guided-step${lab.checklist?.items[index]?.completed ? " is-checked" : ""}`}>
                      <span className="bio-lab-step-index">
                        {String(index + 1).padStart(2, '0')}
                      </span>
                      <div className="bio-lab-step-main">
                        <h3>{step.title}</h3>
                        {step.command ? (
                          <div className="bio-guided-command">
                            <Button size="small" onClick={async () => {
                              try { await navigator.clipboard.writeText(step.command ?? ''); message.success('已复制命令'); }
                              catch { message.info('无法访问剪贴板，请选中代码手动复制'); }
                            }}>复制命令</Button>
                            <pre className="bio-code-block bio-lab-step-command">{step.command}</pre>
                          </div>
                        ) : null}
                        {step.description ? (
                          <p className="bio-lab-step-desc">{step.description}</p>
                        ) : null}
                        {(step.expected_output || step.expectedOutput) && <Collapse size="small"
                          items={[{ key: 'expected', label: '查看预期结果与自检提示',
                            children: <pre className="bio-guided-output">{step.expected_output || step.expectedOutput}</pre> }]}/>}
                        {step.self_check && <StepKnowledgeCheck check={step.self_check}/>}
                        <Checkbox checked={lab.checklist?.items[index]?.completed ?? false}
                          disabled={!lab.checklist?.canRecord || !lab.checklist.items[index] || update.isPending}
                          onChange={(e) => {
                            const key = lab.checklist?.items[index]?.key;
                            if (key) update.mutate({ key, completed: e.target.checked });
                          }}>我已完成并对照第 {index + 1} 步</Checkbox>
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </section>

          <section className="bio-glass-card bio-detail-section">
            <header className="bio-detail-section-head">
              <span className="bio-module-kicker">06 · 结果</span>
              <h2>预期输出</h2>
            </header>
            <div className="bio-detail-section-body">
              {lab.expectedOutput ? (
                <pre className="bio-code-block bio-lab-output">{lab.expectedOutput}</pre>
              ) : (
                <p className="bio-empty-inline">暂无预期输出</p>
              )}
            </div>
          </section>

          <section className="bio-glass-card bio-detail-section">
            <header className="bio-detail-section-head">
              <span className="bio-module-kicker">07 · 验收</span>
              <h2>验证标准</h2>
            </header>
            <div className="bio-detail-section-body">
              {validation.length === 0 ? (
                <p className="bio-empty-inline">暂无验证标准</p>
              ) : (
                <ol className="bio-lab-validation">
                  {validation.map((item, index) => (
                    <li key={`${index}-${item}`}>
                      <span className="bio-lab-step-index">
                        {String(index + 1).padStart(2, '0')}
                      </span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </section>

          <section id="bio-lab-submit" className="bio-glass-card bio-detail-section">
            <header className="bio-detail-section-head">
              <span className="bio-module-kicker">08 · 作业</span>
              <h2>提交要求</h2>
            </header>
            <div className="bio-detail-section-body">
              {!hasSubmission ? (
                <p className="bio-empty-inline">暂无提交要求</p>
              ) : (
                <Space orientation="vertical" size={10} style={{ width: '100%' }}>
                  {submissionDescription ? (
                    <p className="bio-rich-text">{submissionDescription}</p>
                  ) : null}
                  {requiredFiles.length > 0 ? (
                    <Space size={6} wrap>
                      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                        必需文件
                      </Typography.Text>
                      {requiredFiles.map((file) => (
                        <Tag key={file} className="bio-mono">
                          {file}
                        </Tag>
                      ))}
                    </Space>
                  ) : null}
                  {acceptedFormats.length > 0 ? (
                    <Space size={6} wrap>
                      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                        接受格式
                      </Typography.Text>
                      {acceptedFormats.map((fmt) => (
                        <Tag key={fmt} color="blue">
                          {fmt}
                        </Tag>
                      ))}
                    </Space>
                  ) : null}
                  {maxFileSize !== null ? (
                    <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                      单文件上限 {maxFileSize} MB
                    </Typography.Text>
                  ) : null}
                  {submissionNotes ? (
                    <Alert type="info" showIcon title="提交备注" description={submissionNotes} />
                  ) : null}
                  <div>
                    <Button
                      type="primary"
                      icon={<FileTextOutlined />}
                      onClick={() => navigate(`/submissions?labId=${encodeURIComponent(lab.id)}`)}
                    >
                      前往提交中心
                    </Button>
                  </div>
                </Space>
              )}
            </div>
          </section>
        </main>

        <aside className="bio-lab-side">
          {lab.classChecklist && <section className="bio-glass-card bio-detail-section" aria-label="教师班级进度">
            <header className="bio-detail-section-head"><h2>班级自检概况</h2><span>已选 {lab.classChecklist.enrolled} 人 · 非评分</span></header>
            <div className="bio-detail-section-body">
              {steps.map((step, i) => <div key={i} className="bio-class-step">
                <Typography.Text>{step.title} · {lab.classChecklist!.completed[i] ?? 0}/{lab.classChecklist!.enrolled}</Typography.Text>
                <Progress showInfo={false} percent={lab.classChecklist!.enrolled ? Math.round(100 * (lab.classChecklist!.completed[i] ?? 0) / lab.classChecklist!.enrolled) : 0}/>
              </div>)}
            </div>
          </section>}
          <section className="bio-glass-card bio-detail-section bio-lab-info-card">
            <header className="bio-detail-section-head">
              <span className="bio-module-kicker">实验档案</span>
              <h2>实验信息</h2>
            </header>
            <div className="bio-detail-section-body">
              <Descriptions column={1} size="small">
                <Descriptions.Item label="标识">
                  <span className="bio-mono">{lab.slug}</span>
                </Descriptions.Item>
                <Descriptions.Item label="分类">{categoryLabel}</Descriptions.Item>
                <Descriptions.Item label="状态">{statusLabel}</Descriptions.Item>
                <Descriptions.Item label="环境">
                  <span className="bio-mono">{envLabel}</span>
                </Descriptions.Item>
                <Descriptions.Item label="资源档">{profileLabel}</Descriptions.Item>
                <Descriptions.Item label="预计时长">
                  {lab.durationMinutes ? `${lab.durationMinutes} 分钟` : '—'}
                </Descriptions.Item>
                <Descriptions.Item label="步骤 / 数据集">
                  {steps.length} / {datasets.length}
                </Descriptions.Item>
                {lab.courseId ? (
                  <Descriptions.Item label="所属课程">
                    <Link to={`/courses/${lab.courseId}`}>查看课程</Link>
                  </Descriptions.Item>
                ) : null}
              </Descriptions>
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}
