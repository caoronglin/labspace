/**
 * 生物信息学习平台（Bioinformatics Learning Hub）
 *
 * 融合双轨原生课程体系：
 * 1. 理论核心课程《Bioinformatics (3123214)》（全 8 章 743 页原版英文课件、28 道随堂自测、8 套随堂算法演算）
 * 2. 实验实训课程《生物信息学实验（实验一 ～ 实验五）》（5 份原版实验指导书 14 页 PDF、玉米 ZmFIE1 全流程标杆与排雷自测）
 * 3. 外部生信实验实训 PTY 终端工作区（/apps/bioinfo/ OIDC 无感内嵌）
 */

import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Alert,
  App,
  Badge,
  Button,
  Card,
  Checkbox,
  Col,
  Collapse,
  Empty,
  Flex,
  Input,
  Popconfirm,
  Progress,
  Radio,
  Row,
  Segmented,
  Space,
  Spin,
  Table,
  Tabs,
  Tag,
  Tooltip,
  Typography,
} from 'antd';
import {
  BookOutlined,
  CalculatorOutlined,
  CheckCircleFilled,
  CheckCircleOutlined,
  CodeOutlined,
  DownloadOutlined,
  ExperimentOutlined,
  ExportOutlined,
  FilePdfOutlined,
  FullscreenOutlined,
  LinkOutlined,
  ReadOutlined,
  ReloadOutlined,
  RobotOutlined,
  SearchOutlined,
} from '@ant-design/icons';
import PageShell from '../components/PageShell';
import { useThemeMode } from '../theme/ThemeContext';
import { tokens } from '../theme/tokens';
import { palette } from '../theme/palette';
import {
  BIOINFORMATICS_3123214,
  type BioinfoCourseMeta,
  type CourseChapter,
} from '../data/bioinformaticsCourse';
import { BIOINFORMATICS_LAB_2026 } from '../data/bioinformaticsLabCourse';
import {
  loadCourseProgress,
  resetCourseProgress,
  saveCourseProgress,
  type BioinfoCourseProgress,
} from '../services/bioinfoCourseGateway';
import { BioinfoCourseHeroSvg, ChapterBadgeSvg } from '../components/bio/BioinfoCourseVisuals';
import BioinfoInteractiveLab from '../components/bio/BioinfoInteractiveLab';
import { openGlobalAgentCopilot } from '../utils/agentPageContext';

const PdfViewer = lazy(() => import('../components/PdfViewer'));

const { Paragraph, Text, Title } = Typography;

type PlatformMode = 'theory' | 'lab' | 'terminal';
type ChapterTabKey = 'notes' | 'slides' | 'quiz' | 'lab';

const COURSE_BY_MODE: Record<'theory' | 'lab', BioinfoCourseMeta> = {
  theory: BIOINFORMATICS_3123214,
  lab: BIOINFORMATICS_LAB_2026,
};

function answerAlertType(isRight: boolean, isWrong: boolean): 'success' | 'error' | 'warning' {
  if (isRight) return 'success';
  if (isWrong) return 'error';
  return 'warning';
}

function resolveInitialMode(params: URLSearchParams): PlatformMode {
  const tab = params.get('tab');
  const course = params.get('course');
  if (tab === 'terminal') return 'terminal';
  if (course === 'lab' || course === BIOINFORMATICS_LAB_2026.id) return 'lab';
  const ch = params.get('chapter');
  if (ch && BIOINFORMATICS_LAB_2026.chapters.some((c) => c.id === ch)) return 'lab';
  return 'theory';
}

function chapterMatchesQuery(ch: CourseChapter, q: string): boolean {
  if (!q) return true;
  const hay = [
    ch.code,
    ch.titleEn,
    ch.titleZh,
    ch.overview,
    ...ch.tags,
    ...ch.sections.flatMap((s) => [s.title, s.summary, ...s.keyPoints]),
    ...ch.formulas.flatMap((f) => [f.name, f.expression, f.meaning]),
    ...ch.caseStudies.flatMap((c) => [c.title, c.detail]),
    ...ch.reviewQuestions,
  ]
    .join(' ')
    .toLowerCase();
  return hay.includes(q);
}

export default function Bioinfo() {
  const navigate = useNavigate();
  const { message } = App.useApp();
  const { resolved, primary } = useThemeMode();
  const [params, setParams] = useSearchParams();

  const [mode, setMode] = useState<PlatformMode>(() => resolveInitialMode(params));
  const activeCourse: BioinfoCourseMeta =
    mode === 'lab' ? COURSE_BY_MODE.lab : COURSE_BY_MODE.theory;

  const defaultChapterId = activeCourse.chapters[0]?.id ?? 'ch01';
  const unitLabel = activeCourse.unitLabel ?? '章';
  const slideUnitLabel = activeCourse.slideUnitLabel ?? '页原版课件';

  // 多课程独立持久化进度（按 courseId 隔离存储，避免跨课程污染）
  const [progressByCourse, setProgressByCourse] = useState<Record<string, BioinfoCourseProgress>>(
    () => ({
      [BIOINFORMATICS_3123214.id]: loadCourseProgress(BIOINFORMATICS_3123214.id, 'ch01'),
      [BIOINFORMATICS_LAB_2026.id]: loadCourseProgress(BIOINFORMATICS_LAB_2026.id, 'lab01'),
    }),
  );

  const progress = progressByCourse[activeCourse.id] ??
    loadCourseProgress(activeCourse.id, defaultChapterId);

  const [activeChapterId, setActiveChapterId] = useState<string>(() => {
    const requested = params.get('chapter');
    if (requested && activeCourse.chapters.some((c) => c.id === requested)) {
      return requested;
    }
    const saved = progress.lastChapterId;
    return activeCourse.chapters.some((c) => c.id === saved) ? saved : defaultChapterId;
  });

  const [chapterTab, setChapterTab] = useState<ChapterTabKey>('notes');
  const [searchText, setSearchText] = useState('');

  // 外部 PTY 实训平台 iframe 状态
  const [reloadAt, setReloadAt] = useState(0);
  const [fullscreen, setFullscreen] = useState(false);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  // 同步外部 URL 参数变化（支持深度链接直达指定课程与章节）
  useEffect(() => {
    const nextMode = resolveInitialMode(params);
    setMode(nextMode);
    if (nextMode !== 'terminal') {
      const targetCourse = COURSE_BY_MODE[nextMode];
      const requestedCh = params.get('chapter');
      if (requestedCh && targetCourse.chapters.some((c) => c.id === requestedCh)) {
        setActiveChapterId(requestedCh);
      }
    }
  }, [params]);

  // 切换课程时自动校准当前选中章节并清空上一课程搜索词
  useEffect(() => {
    if (mode === 'terminal') return;
    setSearchText('');
    setChapterTab('notes');
    const course = COURSE_BY_MODE[mode];
    const requestedCh = params.get('chapter');
    if (requestedCh && course.chapters.some((c) => c.id === requestedCh)) {
      setActiveChapterId(requestedCh);
      return;
    }
    const saved = progressByCourse[course.id]?.lastChapterId;
    const validSaved = saved && course.chapters.some((c) => c.id === saved);
    setActiveChapterId(validSaved ? saved : course.chapters[0].id);
  }, [mode]); // eslint-disable-line react-hooks/exhaustive-deps

  const updateProgress = useCallback(
    (updater: (prev: BioinfoCourseProgress) => BioinfoCourseProgress) => {
      const courseId = activeCourse.id;
      const fallbackChapterId = activeCourse.chapters[0]?.id ?? 'ch01';
      setProgressByCourse((allPrev) => {
        const current = allPrev[courseId] ?? loadCourseProgress(courseId, fallbackChapterId);
        const next = updater(current);
        saveCourseProgress(next, courseId);
        return { ...allPrev, [courseId]: next };
      });
    },
    [activeCourse.id, activeCourse.chapters],
  );

  const selectChapter = useCallback(
    (chapterId: string) => {
      setActiveChapterId(chapterId);
      setChapterTab('notes');
      updateProgress((prev) => ({ ...prev, lastChapterId: chapterId }));
      const nextParams = new URLSearchParams(params);
      nextParams.delete('tab');
      nextParams.set('course', mode === 'lab' ? 'lab' : 'theory');
      nextParams.set('chapter', chapterId);
      setParams(nextParams, { replace: true });
    },
    [mode, params, setParams, updateProgress],
  );

  const filteredChapters = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return activeCourse.chapters.filter((ch) => chapterMatchesQuery(ch, q));
  }, [activeCourse.chapters, searchText]);

  const activeChapter = useMemo(() => {
    return (
      activeCourse.chapters.find((c) => c.id === activeChapterId) ?? activeCourse.chapters[0]
    );
  }, [activeCourse.chapters, activeChapterId]);

  const validChapterIdSet = useMemo(
    () => new Set(activeCourse.chapters.map((c) => c.id)),
    [activeCourse.chapters],
  );

  // 严格限定在当前课程有效章节集合内计算进度，杜绝跨课程/过期数据导致的 >100% 悖论
  const completedCount = useMemo(
    () => progress.completedChapterIds.filter((id) => validChapterIdSet.has(id)).length,
    [progress.completedChapterIds, validChapterIdSet],
  );
  const totalChapters = activeCourse.chapters.length;
  const completionPct = totalChapters > 0 ? Math.round((completedCount / totalChapters) * 100) : 0;
  const isCurrentCompleted = progress.completedChapterIds.includes(activeChapter.id);

  const totalQuizQuestions = useMemo(
    () => activeCourse.chapters.reduce((sum, c) => sum + c.quizzes.length, 0),
    [activeCourse.chapters],
  );

  const totalQuizCorrect = useMemo(() => {
    return activeCourse.chapters.reduce((sum, ch) => {
      const q = progress.quizzes[ch.id];
      return sum + (q?.submitted ? Math.min(q.score, ch.quizzes.length) : 0);
    }, 0);
  }, [activeCourse.chapters, progress.quizzes]);

  // 只要存在任一维度进度（已完成章节 / 已作答自测 / 已勾选自查项），就允许重置
  const hasAnyProgress = useMemo(() => {
    if (completedCount > 0) return true;
    const hasQuiz = activeCourse.chapters.some((ch) => {
      const q = progress.quizzes[ch.id];
      return Boolean(q && (q.submitted || Object.keys(q.answers).length > 0));
    });
    if (hasQuiz) return true;
    return activeCourse.chapters.some(
      (ch) => (progress.checkedReviewItems[ch.id]?.length ?? 0) > 0,
    );
  }, [activeCourse.chapters, completedCount, progress.checkedReviewItems, progress.quizzes]);

  const toggleChapterComplete = (chapterId: string) => {
    updateProgress((prev) => {
      const exists = prev.completedChapterIds.includes(chapterId);
      const completedChapterIds = exists
        ? prev.completedChapterIds.filter((id) => id !== chapterId)
        : [...prev.completedChapterIds, chapterId];
      return { ...prev, completedChapterIds };
    });
  };

  const handleQuizSelect = (chapterId: string, qId: string, optionIdx: number) => {
    updateProgress((prev) => {
      const existing = prev.quizzes[chapterId] ?? {
        answers: {},
        submitted: false,
        score: 0,
        total: 0,
      };
      // 已提交后锁定选项，避免误点单选直接把已提交成绩清零
      if (existing.submitted) return prev;
      return {
        ...prev,
        quizzes: {
          ...prev.quizzes,
          [chapterId]: {
            ...existing,
            answers: { ...existing.answers, [qId]: optionIdx },
          },
        },
      };
    });
  };

  const handleQuizSubmit = (ch: CourseChapter) => {
    const current = progress.quizzes[ch.id] ?? {
      answers: {},
      submitted: false,
      score: 0,
      total: ch.quizzes.length,
    };
    let score = 0;
    for (const q of ch.quizzes) {
      if (current.answers[q.id] === q.answerIndex) score += 1;
    }
    updateProgress((prev) => ({
      ...prev,
      quizzes: {
        ...prev.quizzes,
        [ch.id]: {
          answers: current.answers,
          submitted: true,
          score,
          total: ch.quizzes.length,
        },
      },
    }));
    const prefix = unitLabel === '实验' ? `实验 ${ch.number}` : `第 ${ch.number} ${unitLabel}`;
    message.success(`${prefix} 自测完成：${score} / ${ch.quizzes.length} 题正确`);
  };

  const handleQuizReset = (chapterId: string) => {
    updateProgress((prev) => {
      const nextQuizzes = { ...prev.quizzes };
      delete nextQuizzes[chapterId];
      return { ...prev, quizzes: nextQuizzes };
    });
  };

  const toggleReviewItem = (chapterId: string, question: string) => {
    updateProgress((prev) => {
      const cur = prev.checkedReviewItems[chapterId] ?? [];
      const next = cur.includes(question) ? cur.filter((x) => x !== question) : [...cur, question];
      return {
        ...prev,
        checkedReviewItems: { ...prev.checkedReviewItems, [chapterId]: next },
      };
    });
  };

  // 外部 PTY 实训工作区（保持与旧版 100% 兼容）
  const iframeSrc = useMemo(() => {
    const target = mode === 'terminal' ? '/apps/bioinfo/workspace' : '/apps/bioinfo/';
    return `/apps/bioinfo/api/v1/auth/login?redirect=${encodeURIComponent(target)}`;
  }, [mode]);

  const pushTheme = useCallback(() => {
    const target = frameRef.current?.contentWindow;
    if (!target) return;
    let targetOrigin = '*';
    try {
      targetOrigin = new URL(iframeSrc, window.location.origin).origin;
    } catch {
      /* 通配来源即可 */
    }
    target.postMessage({ type: 'labspace:theme', mode: resolved, primary }, targetOrigin);
  }, [iframeSrc, resolved, primary]);

  useEffect(() => {
    const wrap = wrapRef.current;
    const onChange = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onChange);
    return () => {
      document.removeEventListener('fullscreenchange', onChange);
      if (document.fullscreenElement === wrap) void document.exitFullscreen();
    };
  }, []);

  const toggleFullscreen = async () => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    if (document.fullscreenElement) {
      await document.exitFullscreen();
    } else {
      await wrap.requestFullscreen();
    }
  };

  const currentQuizState = progress.quizzes[activeChapter.id] ?? {
    answers: {},
    submitted: false,
    score: 0,
    total: activeChapter.quizzes.length,
  };
  const answeredCount = activeChapter.quizzes.filter(
    (q) => currentQuizState.answers[q.id] !== undefined,
  ).length;
  const checkedReviews = progress.checkedReviewItems[activeChapter.id] ?? [];

  const handleModeSwitch = (nextMode: PlatformMode) => {
    setMode(nextMode);
    const nextParams = new URLSearchParams(params);
    if (nextMode === 'terminal') {
      nextParams.set('tab', 'terminal');
      nextParams.delete('course');
      nextParams.delete('chapter');
    } else {
      nextParams.delete('tab');
      nextParams.set('course', nextMode);
      const course = COURSE_BY_MODE[nextMode];
      const saved = progressByCourse[course.id]?.lastChapterId;
      const validSaved = saved && course.chapters.some((c) => c.id === saved);
      nextParams.set('chapter', validSaved ? saved : course.chapters[0].id);
    }
    setParams(nextParams, { replace: true });
  };

  const copilotPromptForMode =
    mode === 'terminal'
      ? '我正在使用生物信息实验实训 PTY 终端（含 BLAST+、Clustal Omega、MUSCLE 5、HMMER 3、IQ-TREE 2 与 Python/Biopython），请帮我诊断常用生信命令行参数、FASTA 清洗脚本或比对构树报错。'
      : activeChapter.copilotPrompt;

  return (
    <PageShell
      title="生物信息学习平台"
      description="理论核心课（Bioinformatics 3123214）· 生物信息学实验（实验一 ～ 实验五）· PTY 实训终端"
      extra={
        <Space wrap size={8}>
          <Segmented
            value={mode}
            onChange={(val) => handleModeSwitch(val as PlatformMode)}
            options={[
              { label: '理论课 · 3123214', value: 'theory', icon: <BookOutlined /> },
              { label: '实验实训 · 1–5 讲', value: 'lab', icon: <ExperimentOutlined /> },
              { label: '实训终端 (PTY)', value: 'terminal', icon: <CodeOutlined /> },
            ]}
          />
          <Button
            type="primary"
            icon={<RobotOutlined />}
            onClick={() =>
              openGlobalAgentCopilot({
                prompt: copilotPromptForMode,
              })
            }
          >
            {mode === 'terminal' ? 'AI 终端排障' : 'AI 助教精讲'}
          </Button>
        </Space>
      }
    >
      {mode === 'terminal' ? (
        <div
          ref={wrapRef}
          style={{
            position: 'relative',
            height: fullscreen ? '100dvh' : 'calc(100dvh - 200px)',
            minHeight: 500,
            border: fullscreen ? 0 : '1px solid var(--d509-border-soft)',
            borderRadius: fullscreen ? 0 : 'var(--d509-radius-lg)',
            overflow: 'hidden',
            background: 'var(--d509-surface)',
          }}
        >
          <Flex
            gap={4}
            style={{
              position: 'absolute',
              top: 10,
              right: 12,
              zIndex: 2,
              padding: 4,
              borderRadius: 10,
              background: 'var(--ant-color-bg-elevated, var(--d509-surface))',
              border: '1px solid var(--d509-border-soft)',
              boxShadow: '0 2px 10px rgba(15, 23, 42, 0.14)',
            }}
          >
            <Tooltip title="刷新">
              <Button
                type="text"
                size="small"
                icon={<ReloadOutlined />}
                aria-label="刷新"
                onClick={() => setReloadAt((n) => n + 1)}
              />
            </Tooltip>
            <Tooltip title={fullscreen ? '退出全屏' : '全屏'}>
              <Button
                type="text"
                size="small"
                icon={<FullscreenOutlined />}
                aria-label={fullscreen ? '退出全屏' : '全屏'}
                onClick={toggleFullscreen}
              />
            </Tooltip>
            <Tooltip title="新窗口打开">
              <Button
                type="text"
                size="small"
                icon={<ExportOutlined />}
                aria-label="新窗口打开"
                href={iframeSrc}
                target="_blank"
                rel="noreferrer"
              />
            </Tooltip>
          </Flex>
          <iframe
            key={`${iframeSrc}#${reloadAt}`}
            ref={frameRef}
            src={iframeSrc}
            title="生信实验实训平台 PTY 工作区"
            onLoad={pushTheme}
            style={{ display: 'block', width: '100%', height: '100%', border: 0 }}
            allow="clipboard-read; clipboard-write; fullscreen"
            allowFullScreen
          />
        </div>
      ) : (
        <Flex vertical gap={16}>
          {/* 课程总览 Hero 卡片 */}
          <Card
            style={{
              borderColor: 'var(--d509-border-soft)',
              background: 'var(--d509-surface)',
            }}
          >
            <Row gutter={[20, 16]} align="middle">
              <Col xs={24} md={16}>
                <Flex vertical gap={8}>
                  <Space wrap size={6}>
                    <Tag color="blue">{activeCourse.code}</Tag>
                    <Tag color="purple">{activeCourse.institution}</Tag>
                    <Tag color="cyan">{activeCourse.term}</Tag>
                    <Tag color="green">
                      {totalChapters} {unitLabel} · {activeCourse.totalSlides} {slideUnitLabel}
                    </Tag>
                  </Space>
                  <Title level={3} style={{ margin: 0 }}>
                    {activeCourse.titleEn} · {activeCourse.titleZh}
                  </Title>
                  <Paragraph type="secondary" style={{ marginBottom: 4 }}>
                    主讲 / 指导：<strong>{activeCourse.instructor}</strong>（
                    {activeCourse.instructorEmail} · {activeCourse.office}，
                    {activeCourse.officeHours}）
                    <br />
                    教学安排：{activeCourse.schedule}
                  </Paragraph>
                  <Flex wrap="wrap" align="center" gap={16} style={{ marginTop: 4 }}>
                    <div style={{ minWidth: 200, flex: '1 1 220px', maxWidth: 320 }}>
                      <Flex justify="space-between" style={{ marginBottom: 2 }}>
                        <Text type="secondary" style={{ fontSize: 12 }}>
                          本课程学习进度（{completedCount}/{totalChapters} {unitLabel}）
                        </Text>
                        <Text strong style={{ fontSize: 12 }}>
                          {completionPct}%
                        </Text>
                      </Flex>
                      <Progress percent={completionPct} showInfo={false} size="small" />
                    </div>
                    <Tag
                      icon={<CheckCircleOutlined />}
                      color={totalQuizCorrect > 0 ? 'success' : 'default'}
                    >
                      随堂自测累计答对 {totalQuizCorrect} / {totalQuizQuestions} 题
                    </Tag>
                    {hasAnyProgress && (
                      <Popconfirm
                        title="确认重置当前课程进度？"
                        description="将清空本课程的已完成标记、自测成绩与复习自查清单，不影响另一门课程。"
                        okText="确认重置"
                        cancelText="取消"
                        onConfirm={() => {
                          const fresh = resetCourseProgress(activeCourse.id, defaultChapterId);
                          setProgressByCourse((prev) => ({
                            ...prev,
                            [activeCourse.id]: fresh,
                          }));
                          message.info(`已重置《${activeCourse.titleZh}》本地学习进度`);
                        }}
                      >
                        <Button size="small" type="link" danger>
                          重置进度
                        </Button>
                      </Popconfirm>
                    )}
                  </Flex>
                </Flex>
              </Col>
              <Col xs={24} md={8}>
                <Flex justify="center">
                  <BioinfoCourseHeroSvg />
                </Flex>
              </Col>
            </Row>

            <Collapse
              ghost
              style={{ marginTop: 12 }}
              items={[
                {
                  key: 'syllabus',
                  label: (
                    <Space size={6}>
                      <ReadOutlined />
                      <span>
                        {activeCourse.syllabusTitle ??
                          `展开课程大纲：考核权重（${activeCourse.grading.regularTotal}% + ${activeCourse.grading.finalTotal}%）、指定教材与在线平台`}
                      </span>
                    </Space>
                  ),
                  children: (
                    <Row gutter={[16, 12]}>
                      <Col xs={24} lg={10}>
                        <Card
                          size="small"
                          title={`成绩构成（平时 ${activeCourse.grading.regularTotal}% + 考核 ${activeCourse.grading.finalTotal}%）`}
                        >
                          <Flex vertical gap={8}>
                            {activeCourse.grading.breakdown.map((g) => (
                              <div key={g.label}>
                                <Flex justify="space-between">
                                  <Text style={{ fontSize: 13 }}>{g.label}</Text>
                                  <Text strong style={{ fontSize: 13 }}>
                                    {g.weight}%
                                  </Text>
                                </Flex>
                                <Progress percent={g.weight} showInfo={false} size="small" />
                              </div>
                            ))}
                            <Text type="secondary" style={{ fontSize: 12 }}>
                              {activeCourse.grading.note} · 在线教学平台：{' '}
                              <a
                                href={activeCourse.onlinePlatform.url}
                                target="_blank"
                                rel="noreferrer"
                              >
                                {activeCourse.onlinePlatform.name}
                              </a>
                            </Text>
                          </Flex>
                        </Card>
                      </Col>
                      <Col xs={24} lg={14}>
                        <Card size="small" title="指定教材与推荐参考书">
                          <Flex vertical gap={10}>
                            {activeCourse.textbooks.map((tb) => (
                              <div
                                key={tb.title}
                                style={{
                                  padding: '8px 10px',
                                  borderRadius: 8,
                                  background: 'var(--d509-surface-subtle)',
                                  border: '1px solid var(--d509-border-soft)',
                                }}
                              >
                                <Space size={6} wrap>
                                  <Tag color={tb.role === 'required' ? 'volcano' : 'geekblue'}>
                                    {tb.role === 'required' ? '指定教材' : '推荐参考'}
                                  </Tag>
                                  <Text strong>{tb.title}</Text>
                                </Space>
                                <div style={{ fontSize: 12, marginTop: 4 }}>
                                  <Text type="secondary">
                                    {tb.authors} · {tb.editionAndPublisher}
                                  </Text>
                                  {tb.zhEdition && (
                                    <div>
                                      <Text type="secondary">中文译本：{tb.zhEdition}</Text>
                                    </div>
                                  )}
                                </div>
                              </div>
                            ))}
                          </Flex>
                        </Card>
                      </Col>
                    </Row>
                  ),
                },
              ]}
            />
          </Card>

          {/* 课程主体：左侧章节/实验导航 + 右侧四合一精讲/课件/自测/演算工作区 */}
          <Row gutter={[16, 16]} align="top">
            <Col xs={24} lg={8} xl={7}>
              <Card
                size="small"
                title={
                  <Space size={6}>
                    {mode === 'lab' ? <ExperimentOutlined /> : <BookOutlined />}
                    <span>
                      {mode === 'lab'
                        ? `实验实训目录（共 ${totalChapters} 讲）`
                        : `课程章节目录（共 ${totalChapters} 章）`}
                    </span>
                  </Space>
                }
                extra={
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    {filteredChapters.length} / {totalChapters}
                  </Text>
                }
              >
                <Input
                  allowClear
                  prefix={<SearchOutlined />}
                  placeholder={
                    activeCourse.searchPlaceholder ??
                    '检索知识点（如 BLOSUM62、N50、TPM、GWAS）'
                  }
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  style={{ marginBottom: 12 }}
                />

                {filteredChapters.length === 0 ? (
                  <Empty
                    description={`未匹配到相关${unitLabel}知识点`}
                    image={Empty.PRESENTED_IMAGE_SIMPLE}
                  />
                ) : (
                  <Flex vertical gap={8}>
                    {filteredChapters.map((ch) => {
                      const active = ch.id === activeChapter.id;
                      const done = progress.completedChapterIds.includes(ch.id);
                      const quizRec = progress.quizzes[ch.id];
                      const itemTitle =
                        mode === 'lab' ? ch.titleZh : `Ch.${ch.number} ${ch.titleZh}`;
                      return (
                        <button
                          key={ch.id}
                          type="button"
                          onClick={() => selectChapter(ch.id)}
                          aria-current={active ? 'true' : undefined}
                          style={{
                            width: '100%',
                            textAlign: 'left',
                            cursor: 'pointer',
                            padding: '10px 12px',
                            borderRadius: 10,
                            border: active
                              ? `1.5px solid var(--ant-color-primary, ${tokens.colorPrimary})`
                              : '1px solid var(--d509-border-soft)',
                            background: active
                              ? 'var(--d509-surface-subtle)'
                              : 'var(--d509-surface)',
                            color: 'inherit',
                            transition: 'border-color 0.18s ease, background 0.18s ease',
                          }}
                        >
                          <Flex gap={10} align="center">
                            <ChapterBadgeSvg chapterNum={ch.number} size={36} />
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <Flex justify="space-between" align="center" gap={6}>
                                <Text
                                  strong
                                  style={{
                                    fontSize: 13,
                                    overflow: 'hidden',
                                    textOverflow: 'ellipsis',
                                    whiteSpace: 'nowrap',
                                  }}
                                >
                                  {itemTitle}
                                </Text>
                                {done && (
                                  <CheckCircleFilled
                                    style={{ color: palette.brand.green600, fontSize: 14, flexShrink: 0 }}
                                  />
                                )}
                              </Flex>
                              <Text
                                type="secondary"
                                style={{
                                  display: 'block',
                                  fontSize: 11.5,
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                {ch.titleEn}
                              </Text>
                              <Space size={6} style={{ marginTop: 4 }} wrap>
                                <Tag style={{ margin: 0, fontSize: 11 }}>{ch.slideCount} 页</Tag>
                                <Tag style={{ margin: 0, fontSize: 11 }}>
                                  ~{ch.estimatedMinutes} min
                                </Tag>
                                {quizRec?.submitted && (
                                  <Tag
                                    color={
                                      quizRec.score === quizRec.total ? 'success' : 'processing'
                                    }
                                    style={{ margin: 0, fontSize: 11 }}
                                  >
                                    自测 {quizRec.score}/{quizRec.total}
                                  </Tag>
                                )}
                              </Space>
                            </div>
                          </Flex>
                        </button>
                      );
                    })}
                  </Flex>
                )}
              </Card>
            </Col>

            <Col xs={24} lg={16} xl={17}>
              <Card>
                {/* 当前章节顶部信息栏（去除与顶栏重复的 AI 按钮，仅保留进度标记与 PDF 下载） */}
                <Flex justify="space-between" align="flex-start" wrap="wrap" gap={12}>
                  <Flex gap={12} align="center" style={{ flex: '1 1 320px', minWidth: 0 }}>
                    <ChapterBadgeSvg chapterNum={activeChapter.number} size={46} />
                    <div style={{ minWidth: 0 }}>
                      <Space size={6} wrap>
                        <Tag color="blue">{activeChapter.code}</Tag>
                        <Tag>
                          {activeChapter.slideCount} {slideUnitLabel}
                        </Tag>
                        <Tag>预计 {activeChapter.estimatedMinutes} 分钟</Tag>
                      </Space>
                      <Title level={4} style={{ margin: '4px 0 2px' }}>
                        {activeChapter.titleZh}
                      </Title>
                      <Text type="secondary">{activeChapter.titleEn}</Text>
                    </div>
                  </Flex>

                  <Space wrap size={8}>
                    <Button
                      type={isCurrentCompleted ? 'default' : 'primary'}
                      icon={isCurrentCompleted ? <CheckCircleFilled /> : <CheckCircleOutlined />}
                      onClick={() => toggleChapterComplete(activeChapter.id)}
                    >
                      {isCurrentCompleted ? `已完成本${unitLabel}` : '标记已学'}
                    </Button>
                    <Button
                      icon={<DownloadOutlined />}
                      href={activeChapter.pdfUrl}
                      download={activeChapter.pdfFileName}
                    >
                      下载 PDF
                    </Button>
                  </Space>
                </Flex>

                <Paragraph style={{ marginTop: 12, marginBottom: 10 }}>
                  {activeChapter.overview}
                </Paragraph>

                <Space wrap size={[6, 6]} style={{ marginBottom: 12 }}>
                  {activeChapter.tags.map((tag) => (
                    <Tag key={tag} color="geekblue">
                      {tag}
                    </Tag>
                  ))}
                </Space>

                <Tabs
                  activeKey={chapterTab}
                  onChange={(k) => setChapterTab(k as ChapterTabKey)}
                  items={[
                    {
                      key: 'notes',
                      label: (
                        <Space size={6}>
                          <ReadOutlined />
                          <span>{mode === 'lab' ? '实验指南与标杆复盘' : '精讲笔记与知识图谱'}</span>
                        </Space>
                      ),
                      children: (
                        <Flex vertical gap={16}>
                          {/* 核心知识板块 */}
                          {activeChapter.sections.map((sec) => (
                            <Card
                              key={sec.title}
                              size="small"
                              title={
                                <Flex vertical gap={2}>
                                  <span>{sec.title}</span>
                                  {sec.subtitle && (
                                    <Text
                                      type="secondary"
                                      style={{ fontSize: 12, fontWeight: 400 }}
                                    >
                                      {sec.subtitle}
                                    </Text>
                                  )}
                                </Flex>
                              }
                            >
                              <Paragraph style={{ marginBottom: 10 }}>{sec.summary}</Paragraph>
                              <ul style={{ margin: 0, paddingLeft: 20, lineHeight: 1.75 }}>
                                {sec.keyPoints.map((pt) => (
                                  <li key={pt} style={{ marginBottom: 4 }}>
                                    <Text>{pt}</Text>
                                  </li>
                                ))}
                              </ul>
                            </Card>
                          ))}

                          {/* 核心公式与命令模板 */}
                          {activeChapter.formulas.length > 0 && (
                            <Card
                              size="small"
                              title={
                                mode === 'lab'
                                  ? '关键命令模板与定量换算公式'
                                  : '核心数学公式与定量模型'
                              }
                            >
                              <Row gutter={[12, 12]}>
                                {activeChapter.formulas.map((f) => (
                                  <Col xs={24} md={12} key={f.name}>
                                    <div
                                      style={{
                                        height: '100%',
                                        padding: '10px 12px',
                                        borderRadius: 10,
                                        background: 'var(--d509-surface-subtle)',
                                        border: '1px solid var(--d509-border-soft)',
                                      }}
                                    >
                                      <Text strong style={{ display: 'block', marginBottom: 6 }}>
                                        {f.name}
                                      </Text>
                                      <code
                                        style={{
                                          display: 'block',
                                          padding: '6px 8px',
                                          borderRadius: 6,
                                          background: 'var(--d509-surface)',
                                          border: '1px solid var(--d509-border-soft)',
                                          fontSize: 12.5,
                                          wordBreak: 'break-word',
                                          marginBottom: 6,
                                        }}
                                      >
                                        {f.expression}
                                      </code>
                                      <Text type="secondary" style={{ fontSize: 12.5 }}>
                                        {f.meaning}
                                      </Text>
                                    </div>
                                  </Col>
                                ))}
                              </Row>
                            </Card>
                          )}

                          {/* 对比矩阵表 */}
                          {activeChapter.tables.map((tbl) => (
                            <Card key={tbl.title} size="small" title={tbl.title}>
                              <Table
                                size="small"
                                pagination={false}
                                scroll={{ x: 'max-content' }}
                                dataSource={tbl.rows.map((r, idx) => {
                                  const obj: Record<string, string> = {
                                    key: `${tbl.title}-${idx}`,
                                  };
                                  tbl.columns.forEach((_, cIdx) => {
                                    obj[`c${cIdx}`] = r[cIdx] ?? '';
                                  });
                                  return obj;
                                })}
                                columns={tbl.columns.map((colTitle, cIdx) => ({
                                  title: colTitle,
                                  dataIndex: `c${cIdx}`,
                                  key: `c${cIdx}`,
                                  render: (val: string) =>
                                    cIdx === 0 ? <Text strong>{val}</Text> : <span>{val}</span>,
                                }))}
                              />
                            </Card>
                          ))}

                          {/* 经典案例与避坑实录 */}
                          {activeChapter.caseStudies.length > 0 && (
                            <Card
                              size="small"
                              title={
                                mode === 'lab'
                                  ? '实验排雷与深度案例（Pitfalls & Case Studies）'
                                  : '课堂经典科研案例（Case Studies）'
                              }
                            >
                              <Flex vertical gap={10}>
                                {activeChapter.caseStudies.map((cs) => (
                                  <div
                                    key={cs.title}
                                    style={{
                                      padding: '10px 12px',
                                      borderRadius: 10,
                                      background: 'var(--d509-surface-subtle)',
                                      border: '1px solid var(--d509-border-soft)',
                                    }}
                                  >
                                    <Space wrap size={6} style={{ marginBottom: 4 }}>
                                      <Tag color="purple">{cs.tag}</Tag>
                                      <Text strong>{cs.title}</Text>
                                    </Space>
                                    <Paragraph style={{ margin: 0, fontSize: 13 }}>
                                      {cs.detail}
                                    </Paragraph>
                                  </div>
                                ))}
                              </Flex>
                            </Card>
                          )}

                          {/* 联动工具与扩展资源 */}
                          <Card size="small" title="LabSpace 工作台联动与官方实践入口">
                            <Row gutter={[12, 12]}>
                              {activeChapter.resources.map((res) => (
                                <Col xs={24} sm={12} key={res.label}>
                                  <div
                                    style={{
                                      padding: '10px 12px',
                                      borderRadius: 10,
                                      border: '1px solid var(--d509-border-soft)',
                                      background: 'var(--d509-surface-subtle)',
                                      height: '100%',
                                    }}
                                  >
                                    <Flex justify="space-between" align="center" gap={8}>
                                      <Space size={6}>
                                        <Tag color={res.type === 'labspace' ? 'blue' : 'default'}>
                                          {res.type === 'labspace' ? '站内联动' : '官方门户'}
                                        </Tag>
                                        <Text strong style={{ fontSize: 13 }}>
                                          {res.label}
                                        </Text>
                                      </Space>
                                      {res.type === 'labspace' ? (
                                        <Button
                                          size="small"
                                          type="link"
                                          icon={<ExperimentOutlined />}
                                          onClick={() => navigate(res.target)}
                                        >
                                          前往
                                        </Button>
                                      ) : (
                                        <Button
                                          size="small"
                                          type="link"
                                          icon={<LinkOutlined />}
                                          href={res.target}
                                          target="_blank"
                                          rel="noreferrer"
                                        >
                                          打开
                                        </Button>
                                      )}
                                    </Flex>
                                    <Text
                                      type="secondary"
                                      style={{ fontSize: 12, display: 'block', marginTop: 4 }}
                                    >
                                      {res.note}
                                    </Text>
                                  </div>
                                </Col>
                              ))}
                            </Row>
                          </Card>
                        </Flex>
                      ),
                    },
                    {
                      key: 'slides',
                      label: (
                        <Space size={6}>
                          <FilePdfOutlined />
                          <span>
                            {mode === 'lab'
                              ? `原版指导书 PDF (${activeChapter.slideCount}p)`
                              : `原版课件 PDF (${activeChapter.slideCount}p)`}
                          </span>
                        </Space>
                      ),
                      children: (
                        <Suspense
                          fallback={
                            <Flex justify="center" align="center" style={{ height: 420 }}>
                              <Spin description="正在加载原生 PDF 渲染引擎…" />
                            </Flex>
                          }
                        >
                          <PdfViewer
                            src={activeChapter.pdfUrl}
                            name={activeChapter.pdfFileName}
                            height={640}
                          />
                        </Suspense>
                      ),
                    },
                    {
                      key: 'quiz',
                      label: (
                        <Space size={6}>
                          <CheckCircleOutlined />
                          <span>随堂自测与思考题</span>
                          <Badge
                            count={`${activeChapter.quizzes.length}题`}
                            color={`var(--ant-color-primary, ${tokens.colorPrimary})`}
                          />
                        </Space>
                      ),
                      children: (
                        <Flex vertical gap={16}>
                          <Card
                            size="small"
                            title={`${mode === 'lab' ? `实验 ${activeChapter.number}` : `第 ${activeChapter.number} 章`}随堂自测（共 ${activeChapter.quizzes.length} 题）`}
                            extra={
                              <Space size={8}>
                                {currentQuizState.submitted && (
                                  <Tag
                                    color={
                                      currentQuizState.score === activeChapter.quizzes.length
                                        ? 'success'
                                        : 'processing'
                                    }
                                  >
                                    得分：{currentQuizState.score} / {activeChapter.quizzes.length}
                                  </Tag>
                                )}
                                <Button
                                  size="small"
                                  disabled={
                                    !currentQuizState.submitted && answeredCount === 0
                                  }
                                  onClick={() => handleQuizReset(activeChapter.id)}
                                >
                                  重做本题组
                                </Button>
                              </Space>
                            }
                          >
                            <Flex vertical gap={14}>
                              {activeChapter.quizzes.map((q, qIdx) => {
                                const picked = currentQuizState.answers[q.id];
                                const isRight =
                                  currentQuizState.submitted && picked === q.answerIndex;
                                const isWrong =
                                  currentQuizState.submitted &&
                                  picked !== undefined &&
                                  picked !== q.answerIndex;
                                return (
                                  <div
                                    key={q.id}
                                    style={{
                                      padding: '12px 14px',
                                      borderRadius: 10,
                                      background: 'var(--d509-surface-subtle)',
                                      border: '1px solid var(--d509-border-soft)',
                                    }}
                                  >
                                    <Text strong style={{ display: 'block', marginBottom: 8 }}>
                                      {qIdx + 1}. {q.question}
                                    </Text>
                                    <Radio.Group
                                      value={picked}
                                      disabled={currentQuizState.submitted}
                                      onChange={(e) =>
                                        handleQuizSelect(
                                          activeChapter.id,
                                          q.id,
                                          e.target.value as number,
                                        )
                                      }
                                      style={{ width: '100%' }}
                                    >
                                      <Flex vertical gap={6}>
                                        {q.options.map((opt, optIdx) => (
                                          <Radio key={opt} value={optIdx}>
                                            <span>
                                              {String.fromCharCode(65 + optIdx)}. {opt}
                                            </span>
                                          </Radio>
                                        ))}
                                      </Flex>
                                    </Radio.Group>
                                    {currentQuizState.submitted && (
                                      <Alert
                                        style={{ marginTop: 10 }}
                                        type={answerAlertType(isRight, isWrong)}
                                        showIcon
                                        title={
                                          isRight
                                            ? '回答正确'
                                            : `参考答案：${String.fromCharCode(65 + q.answerIndex)}`
                                        }
                                        description={q.explanation}
                                      />
                                    )}
                                  </div>
                                );
                              })}
                              <Flex justify="space-between" align="center" wrap="wrap" gap={8}>
                                <Text type="secondary" style={{ fontSize: 12 }}>
                                  {currentQuizState.submitted
                                    ? '已交卷锁定选项，点击右上角「重做本题组」可重新作答'
                                    : `已作答 ${answeredCount} / ${activeChapter.quizzes.length} 题`}
                                </Text>
                                <Button
                                  type="primary"
                                  onClick={() => handleQuizSubmit(activeChapter)}
                                  disabled={currentQuizState.submitted || answeredCount === 0}
                                >
                                  {currentQuizState.submitted
                                    ? '已提交评分'
                                    : `提交评分并查看解析（${answeredCount}/${activeChapter.quizzes.length}）`}
                                </Button>
                              </Flex>
                            </Flex>
                          </Card>

                          <Card
                            size="small"
                            title={
                              mode === 'lab'
                                ? '实验报告思考题与自查清单'
                                : 'What Should You Learn?（原版课件章末复习自查清单）'
                            }
                            extra={
                              <Text type="secondary" style={{ fontSize: 12 }}>
                                已掌握 {checkedReviews.length} /{' '}
                                {activeChapter.reviewQuestions.length}
                              </Text>
                            }
                          >
                            <Flex vertical gap={10}>
                              {activeChapter.reviewQuestions.map((rq) => {
                                const checked = checkedReviews.includes(rq);
                                return (
                                  <Flex
                                    key={rq}
                                    justify="space-between"
                                    align="center"
                                    gap={10}
                                    wrap="wrap"
                                    style={{
                                      padding: '8px 10px',
                                      borderRadius: 8,
                                      background: 'var(--d509-surface-subtle)',
                                      border: '1px solid var(--d509-border-soft)',
                                    }}
                                  >
                                    <Checkbox
                                      checked={checked}
                                      onChange={() => toggleReviewItem(activeChapter.id, rq)}
                                      style={{ flex: '1 1 240px' }}
                                    >
                                      <Text delete={checked}>{rq}</Text>
                                    </Checkbox>
                                    <Button
                                      size="small"
                                      type="link"
                                      icon={<RobotOutlined />}
                                      onClick={() =>
                                        openGlobalAgentCopilot({
                                          prompt: `请结合《${activeCourse.titleZh}》${activeChapter.code}（${activeChapter.titleZh}），详细解答以下思考题并给出关键核验要点：\n\n${rq}`,
                                        })
                                      }
                                    >
                                      AI 解答
                                    </Button>
                                  </Flex>
                                );
                              })}
                            </Flex>
                          </Card>
                        </Flex>
                      ),
                    },
                    {
                      key: 'lab',
                      label: (
                        <Space size={6}>
                          <CalculatorOutlined />
                          <span>随堂算法演算</span>
                        </Space>
                      ),
                      children: (
                        <BioinfoInteractiveLab
                          chapterNumber={
                            activeChapter.interactiveLabType ?? activeChapter.number
                          }
                        />
                      ),
                    },
                  ]}
                />
              </Card>
            </Col>
          </Row>
        </Flex>
      )}
    </PageShell>
  );
}