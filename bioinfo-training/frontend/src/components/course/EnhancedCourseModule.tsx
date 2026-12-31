import { useAuth } from '../../app/AuthContext';
import { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  App,
  Button,
  Card,
  Checkbox,
  Col,
  Flex,
  Progress,
  Row,
  Radio,
  Space,
  Table,
  Tabs,
  Tag,
  Typography,
} from 'antd';
import {
  BookOutlined,
  CheckCircleFilled,
  CheckCircleOutlined,
  CloseCircleFilled,
  DownloadOutlined,
  EllipsisOutlined,
  ExperimentOutlined,
  FilePdfOutlined,
  LinkOutlined,
  PlayCircleOutlined,
  MinusCircleFilled,
  ReloadOutlined,
  RobotOutlined,
} from '@ant-design/icons';
import InteractiveLab from './InteractiveLab';
import PracticeSyncBar, { allowedAnswers, practiceContentKey } from './PracticeSyncBar';
import CourseLecture,{LectureMechanism} from './CourseLecture';
import type { CourseChapter } from '../../data/enhancedCourses';
import { isLabCourse } from '../../data/enhancedCourses';
import type { CourseLesson, CourseModule } from '../../services/api';

interface PersistedQuizState {
  answers: Record<string, number>;
  submitted: boolean;
  score: number;
  checkedReviews: string[];
}

const EMPTY_STATE: PersistedQuizState = {
  answers: {},
  submitted: false,
  score: 0,
  checkedReviews: [],
};

function loadQuizState(key: string): PersistedQuizState {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return { ...EMPTY_STATE };
    const parsed = JSON.parse(raw) as Partial<PersistedQuizState>;
    return {
      answers: parsed.answers && typeof parsed.answers === 'object' ? parsed.answers : {},
      submitted: Boolean(parsed.submitted),
      score: typeof parsed.score === 'number' ? parsed.score : 0,
      checkedReviews: Array.isArray(parsed.checkedReviews) ? parsed.checkedReviews : [],
    };
  } catch {
    return { ...EMPTY_STATE };
  }
}

function saveQuizState(key: string, state: PersistedQuizState): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(state));
  } catch {
    /* 隐私模式或存储配额不足时静默降级 */
  }
}

/** 把思考题交给门户 AI 助手（同源 iframe 中写 sessionStorage 后跳到 /agent）。 */
function askAgent(prompt: string, source: string): void {
  try {
    sessionStorage.setItem(
      'labspace.agent.handoff',
      JSON.stringify({
        version: 1,
        source,
        title: '课程思考题',
        prompt,
        createdAt: new Date().toISOString(),
      }),
    );
  } catch {
    /* 无法写入交接信箱时仍然尝试直接打开助手页 */
  }
  try {
    const target = window.top ?? window;
    target.location.assign('/agent');
  } catch {
    window.open('/agent', '_blank', 'noopener,noreferrer');
  }
}

interface EnhancedCourseModuleProps {
  courseId: string;
  courseCode: string;
  chapter: CourseChapter;
  module: CourseModule;
  enrolled: boolean;
  requestedLessonId?: string | null;
  nextLessonId?: string | null;
  completingLessonId?: string | null;
  onCompleteLesson: (lessonId: string, completed: boolean) => void;
  /** 交卷后可直接进入下一模块；最后一章不传。 */
  onNextModule?: () => void;
  nextModuleTitle?: string;
}

function LessonCompleteBar({
  lesson,
  enrolled,
  completingLessonId,
  onCompleteLesson,
}: {
  lesson?: CourseLesson;
  enrolled: boolean;
  completingLessonId?: string | null;
  onCompleteLesson: (lessonId: string, completed: boolean) => void;
}) {
  if (!lesson || !enrolled) return null;
  return (
    <Flex justify="flex-end" wrap gap={8} className="bio-enhanced-complete">
      <Space size={8} wrap>
        {lesson.completed ? <Tag color="green">已完成本节</Tag> : null}
        <Button
          size="small"
          type={lesson.completed ? 'default' : 'primary'}
          loading={completingLessonId === lesson.id}
          onClick={() => onCompleteLesson(lesson.id, !lesson.completed)}
        >
          {lesson.completed ? '取消完成' : '标记本节完成'}
        </Button>
      </Space>
    </Flex>
  );
}

export default function EnhancedCourseModule({
  courseId,
  courseCode,
  chapter,
  module,
  enrolled,
  requestedLessonId,
  nextLessonId,
  completingLessonId,
  onCompleteLesson,
  onNextModule,
  nextModuleTitle,
}: EnhancedCourseModuleProps) {
  const { message } = App.useApp();
  const labCourse = isLabCourse(courseCode);
  const notesLesson = module.lessons.find((lesson) => lesson.position === 1) ?? module.lessons[0];
  const quizLesson = module.lessons.find((lesson) => lesson.position === 2) ?? module.lessons[1];

  const { user } = useAuth();
  const storageKey = `bio:enhanced:${user?.id ?? "anonymous"}:${courseId}:${chapter.id}:v2`;
  const [quizState, setQuizState] = useState<PersistedQuizState>(() => loadQuizState(storageKey));
  const [tab, setTab] = useState<string>(() => {
    if (quizLesson && requestedLessonId === quizLesson.id) return 'quiz';
    if (quizLesson && nextLessonId === quizLesson.id && notesLesson?.completed) return 'quiz';
    if (notesLesson && requestedLessonId === notesLesson.id) return 'notes';
    return 'lecture';
  });

  useEffect(() => {
    saveQuizState(storageKey, quizState);
  }, [storageKey, quizState]);

  useEffect(() => {
    if (quizLesson && requestedLessonId === quizLesson.id) setTab('quiz');
    else if (notesLesson && requestedLessonId === notesLesson.id) setTab('notes');
  }, [requestedLessonId, quizLesson?.id, notesLesson?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const answeredCount = useMemo(
    () => chapter.quizzes.filter((q) => quizState.answers[q.id] !== undefined).length,
    [chapter.quizzes, quizState.answers],
  );

  const selectAnswer = (questionId: string, optionIndex: number) => {
    setQuizState((prev) => (prev.submitted ? prev : { ...prev, answers: { ...prev.answers, [questionId]: optionIndex } }));
  };

  const submitQuiz = () => {
    let score = 0;
    for (const question of chapter.quizzes) {
      if (quizState.answers[question.id] === question.answerIndex) score += 1;
    }
    setQuizState((prev) => ({ ...prev, submitted: true, score }));
    const prefix = labCourse ? `实验 ${chapter.number}` : `第 ${chapter.number} 章`;
    message.success(`${prefix} 自测完成：${score} / ${chapter.quizzes.length} 题正确`);
  };

  const resetQuiz = () => {
    setQuizState((prev) => ({ ...EMPTY_STATE, checkedReviews: prev.checkedReviews }));
  };

  /** 只重做错题：保留已答对的选项，清除错误作答并解锁。 */
  const retryWrong = () => {
    setQuizState((prev) => {
      const answers: Record<string, number> = {};
      for (const question of chapter.quizzes) {
        if (prev.answers[question.id] === question.answerIndex) {
          answers[question.id] = prev.answers[question.id];
        }
      }
      return { ...prev, answers, submitted: false, score: 0 };
    });
    message.info('已保留答对的题目，错题可以重新作答');
  };

  const summaryPoints = useMemo(
    () => Array.from(new Set(chapter.sections.flatMap((section) => section.keyPoints))).slice(0, 8),
    [chapter.sections],
  );

  const toggleReview = (question: string) => {
    setQuizState((prev) => ({
      ...prev,
      checkedReviews: prev.checkedReviews.includes(question)
        ? prev.checkedReviews.filter((item) => item !== question)
        : [...prev.checkedReviews, question],
    }));
  };

  const pdfUrl = chapter.pdfUrl;

  const notesContent = (
    <Flex vertical gap={14} className="bio-enhanced-module">
      <Flex justify="space-between" align="center" gap={10} wrap>
        <Space size={6} wrap>
          <Tag color="geekblue">{chapter.code}</Tag>
          <Tag>{chapter.slideCount} {labCourse ? '页实验指导书' : '页原版课件'}</Tag>
          <Tag>预计 {chapter.estimatedMinutes} 分钟</Tag>
        </Space>
        <Button size="small" icon={<DownloadOutlined />} href={pdfUrl} target="_blank" rel="noreferrer">
          原版 PDF
        </Button>
      </Flex>
      <Typography.Paragraph className="bio-enhanced-overview">{chapter.overview}</Typography.Paragraph>
      <Space size={[6, 6]} wrap>
        {chapter.tags.map((tag) => (
          <Tag key={tag} color="geekblue" variant="filled">
            {tag}
          </Tag>
        ))}
      </Space>

      {chapter.sections.length > 1 ? (
        <nav className="bio-notes-outline" aria-label="本节导览">
          <span className="bio-notes-outline-label">本节导览</span>
          {chapter.sections.map((section, index) => (
            <button
              key={section.title}
              type="button"
              onClick={() =>
                document
                  .getElementById(`bio-note-${chapter.id}-${index}`)
                  ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
              }
            >
              {index + 1}. {section.title}
            </button>
          ))}
        </nav>
      ) : null}

      {chapter.sections.map((section, index) => (
        <Card
          key={section.title}
          id={`bio-note-${chapter.id}-${index}`}
          size="small"
          className="bio-notes-card"
          title={
            <Flex vertical gap={2}>
              <h3 className="bio-note-section-title">{section.title}</h3>
              {section.subtitle ? (
                <Typography.Text type="secondary" style={{ fontSize: 12, fontWeight: 400 }}>
                  {section.subtitle}
                </Typography.Text>
              ) : null}
            </Flex>
          }
        >
          <Typography.Paragraph style={{ marginBottom: 10 }}>{section.summary}</Typography.Paragraph>
          <ul className="bio-keypoints">
            {section.keyPoints.map((point) => (
              <li key={point}>{point}</li>
            ))}
          </ul>
        </Card>
      ))}

      {chapter.formulas.length > 0 && (
        <Card size="small" title={labCourse ? '关键命令模板与定量换算公式' : '核心公式与定量模型'}>
          <Row gutter={[12, 12]}>
            {chapter.formulas.map((formula) => (
              <Col xs={24} md={12} key={formula.name}>
                <div className="bio-formula-card">
                  <Typography.Text strong style={{ display: 'block', marginBottom: 6 }}>
                    {formula.name}
                  </Typography.Text>
                  <code>{formula.expression}</code>
                  <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
                    {formula.meaning}
                  </Typography.Text>
                </div>
              </Col>
            ))}
          </Row>
        </Card>
      )}

      {chapter.tables.map((table) => (
        <Card key={table.title} size="small" title={table.title}>
          <Table
            size="small"
            pagination={false}
            scroll={{ x: 'max-content' }}
            rowKey={(record) => String(record.key)}
            dataSource={table.rows.map((row, index) => {
              const record: Record<string, string> = { key: `${table.title}-${index}` };
              table.columns.forEach((_, colIndex) => {
                record[`c${colIndex}`] = row[colIndex] ?? '';
              });
              return record;
            })}
            columns={table.columns.map((columnTitle, colIndex) => ({
              title: columnTitle,
              dataIndex: `c${colIndex}`,
              key: `c${colIndex}`,
              render: (value: string) =>
                colIndex === 0 ? <Typography.Text strong>{value}</Typography.Text> : <span>{value}</span>,
            }))}
          />
        </Card>
      ))}

      {chapter.caseStudies.length > 0 && (
        <Card size="small" title={labCourse ? '实验排雷与深度案例' : '课堂经典科研案例'}>
          <Flex vertical gap={10}>
            {chapter.caseStudies.map((caseStudy) => (
              <div key={caseStudy.title} className="bio-case-card">
                <Space size={6} wrap style={{ marginBottom: 4 }}>
                  <Tag color="purple">{caseStudy.tag}</Tag>
                  <Typography.Text strong>{caseStudy.title}</Typography.Text>
                </Space>
                <Typography.Paragraph style={{ margin: 0, fontSize: 13 }}>
                  {caseStudy.detail}
                </Typography.Paragraph>
              </div>
            ))}
          </Flex>
        </Card>
      )}

      {chapter.resources.length > 0 && (
        <Card size="small" title="工作台联动与官方实践入口">
          <Row gutter={[12, 12]}>
            {chapter.resources.map((resource) => (
              <Col xs={24} sm={12} key={resource.label}>
                <div className="bio-resource-card">
                  <Flex justify="space-between" align="center" gap={8}>
                    <Space size={6} wrap>
                      <Tag color={resource.type === 'labspace' ? 'blue' : 'default'}>
                        {resource.type === 'labspace' ? '站内联动' : '官方门户'}
                      </Tag>
                      <Typography.Text strong style={{ fontSize: 13 }}>
                        {resource.label}
                      </Typography.Text>
                    </Space>
                    <Button
                      size="small"
                      type="link"
                      icon={resource.type === 'labspace' ? <ExperimentOutlined /> : <LinkOutlined />}
                      href={resource.target}
                      target="_blank"
                      rel="noreferrer"
                    >
                      打开
                    </Button>
                  </Flex>
                  <Typography.Text type="secondary" style={{ fontSize: 12, display: 'block', marginTop: 4 }}>
                    {resource.note}
                  </Typography.Text>
                </div>
              </Col>
            ))}
          </Row>
        </Card>
      )}

      <Card
        size="small"
        className="bio-summary-card"
        title="本章要点回顾"
        extra={
          <Button size="small" type="primary" ghost onClick={() => setTab('quiz')}>
            去自测
          </Button>
        }
      >
        <ul className="bio-keypoints bio-summary-points">
          {summaryPoints.map((point) => (
            <li key={point}>{point}</li>
          ))}
        </ul>
        {chapter.formulas.length > 0 ? (
          <div className="bio-summary-formulas">
            <span>核心公式：</span>
            {chapter.formulas.map((formula) => (
              <Tag key={formula.name}>{formula.name}</Tag>
            ))}
          </div>
        ) : null}
      </Card>

      <LessonCompleteBar
        lesson={notesLesson}
        enrolled={enrolled}
        completingLessonId={completingLessonId}
        onCompleteLesson={onCompleteLesson}
      />
    </Flex>
  );

  const quizContent = (
    <Flex vertical gap={14} className="bio-enhanced-module">
      <PracticeSyncBar courseId={courseId} moduleId={module.id} enabled={enrolled}
        contentKey={practiceContentKey('enhanced', [chapter.quizzes, chapter.reviewQuestions])}
        state={{answers: quizState.answers, submitted: quizState.submitted, checkedReviews: quizState.checkedReviews}}
        onRestore={(value) => {
          const answers = allowedAnswers(value.answers, chapter.quizzes);
          setQuizState({ answers, submitted: value.submitted,
            score: value.submitted ? chapter.quizzes.filter((q) => answers[q.id] === q.answerIndex).length : 0,
            checkedReviews: value.checkedReviews.filter((question) => chapter.reviewQuestions.includes(question)) });
        }}/>
      <Card
        size="small"
        title={`${labCourse ? `实验 ${chapter.number}` : `第 ${chapter.number} 章`}随堂自测（共 ${chapter.quizzes.length} 题）`}
        extra={
          <Space size={8} wrap>
            {quizState.submitted ? (
              <Tag color={quizState.score === chapter.quizzes.length ? 'success' : 'processing'}>
                得分：{quizState.score} / {chapter.quizzes.length}
              </Tag>
            ) : null}
            {quizState.submitted && quizState.score < chapter.quizzes.length ? (
              <Button size="small" onClick={retryWrong}>
                重做错题
              </Button>
            ) : null}
            <Button
              size="small"
              icon={<ReloadOutlined />}
              disabled={!quizState.submitted && answeredCount === 0}
              onClick={resetQuiz}
            >
              重做
            </Button>
          </Space>
        }
      >
        <Flex vertical gap={12}>
          <div className="bio-quiz-progress">
            <Flex justify="space-between" align="center" gap={8}>
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                已作答 {answeredCount} / {chapter.quizzes.length}
              </Typography.Text>
              {quizState.submitted ? (
                <Typography.Text strong style={{ fontSize: 12 }}>
                  正确 {quizState.score} / {chapter.quizzes.length}
                </Typography.Text>
              ) : null}
            </Flex>
            <Progress
              percent={Math.round((answeredCount / chapter.quizzes.length) * 100)}
              showInfo={false}
              size="small"
              strokeColor={{ '0%': '#2563eb', '100%': '#0f9f8f' }}
            />
          </div>
          {chapter.quizzes.map((question, questionIndex) => {
            const picked = quizState.answers[question.id];
            const isRight = quizState.submitted && picked === question.answerIndex;
            const isWrong =
              quizState.submitted && picked !== undefined && picked !== question.answerIndex;
            return (
              <div
                key={question.id}
                className={`bio-quiz-question${isRight ? ' is-right' : ''}${isWrong ? ' is-wrong' : ''}`}
              >
                <Flex justify="space-between" align="flex-start" gap={8} style={{ marginBottom: 8 }}>
                  <Typography.Text strong style={{ flex: 1 }}>
                    {questionIndex + 1}. {question.question}
                  </Typography.Text>
                  {quizState.submitted ? (
                    <span
                      className={`bio-quiz-status${isRight ? ' is-right' : isWrong ? ' is-wrong' : ''}`}
                      aria-label={isRight ? '回答正确' : isWrong ? '回答错误' : '未作答'}
                    >
                      {isRight ? <CheckCircleFilled /> : isWrong ? <CloseCircleFilled /> : <MinusCircleFilled />}
                    </span>
                  ) : picked !== undefined ? (
                    <Tag style={{ marginInlineEnd: 0 }}>已选</Tag>
                  ) : null}
                </Flex>
                <Radio.Group
                  value={picked}
                  disabled={quizState.submitted}
                  onChange={(event) => selectAnswer(question.id, event.target.value as number)}
                  style={{ width: '100%' }}
                >
                  <Flex vertical gap={4} className="bio-quiz-options">
                    {question.options.map((option, optionIndex) => (
                      <Radio key={`${question.id}-${optionIndex}`} value={optionIndex}>
                        <span>
                          {String.fromCharCode(65 + optionIndex)}. {option}
                        </span>
                      </Radio>
                    ))}
                  </Flex>
                </Radio.Group>
                {quizState.submitted ? (
                  <Alert
                    style={{ marginTop: 10 }}
                    type={isRight ? 'success' : isWrong ? 'error' : 'warning'}
                    showIcon
                    title={
                      isRight
                        ? '回答正确'
                        : `参考答案：${String.fromCharCode(65 + question.answerIndex)}`
                    }
                    description={question.explanation}
                  />
                ) : null}
              </div>
            );
          })}
          <Flex justify="space-between" align="center" wrap gap={8}>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {quizState.submitted
                ? '已交卷锁定选项，可点击右上角「重做」重新作答'
                : `已作答 ${answeredCount} / ${chapter.quizzes.length} 题`}
            </Typography.Text>
            <Button
              type="primary"
              onClick={submitQuiz}
              disabled={quizState.submitted || answeredCount === 0}
            >
              {quizState.submitted
                ? '已提交评分'
                : `提交评分并查看解析（${answeredCount}/${chapter.quizzes.length}）`}
            </Button>
          </Flex>
        </Flex>
      </Card>

      <Card
        size="small"
        title={labCourse ? '实验报告思考题与自查清单' : '章末复习自查清单'}
        extra={
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            已掌握 {quizState.checkedReviews.length} / {chapter.reviewQuestions.length}
          </Typography.Text>
        }
      >
        <Flex vertical gap={8}>
          {chapter.reviewQuestions.map((question) => {
            const checked = quizState.checkedReviews.includes(question);
            return (
              <div
                key={question}
                className={`bio-review-item${checked ? ' is-checked' : ''}`}
              >
                <Checkbox checked={checked} onChange={() => toggleReview(question)}>
                  <Typography.Text delete={checked}>{question}</Typography.Text>
                </Checkbox>
                <Button
                  size="small"
                  type="link"
                  icon={<RobotOutlined />}
                  onClick={() =>
                    askAgent(
                      `请结合课程「${module.title}」（${chapter.titleZh}），详细解答以下思考题并给出关键核验要点：\n\n${question}`,
                      `/apps/bioinfo/courses/${courseId}`,
                    )
                  }
                >
                  AI 解答
                </Button>
              </div>
            );
          })}
        </Flex>
      </Card>

      <LessonCompleteBar
        lesson={quizLesson}
        enrolled={enrolled}
        completingLessonId={completingLessonId}
        onCompleteLesson={onCompleteLesson}
      />

      {quizState.submitted && onNextModule ? (
        <Flex justify="flex-end">
          <Button type="primary" onClick={onNextModule}>
            学习下一章{nextModuleTitle ? `：${nextModuleTitle}` : ''}
          </Button>
        </Flex>
      ) : null}
    </Flex>
  );

  const labContent = (
    <div className="bio-enhanced-module">
      <InteractiveLab chapterNumber={chapter.interactiveLabType ?? chapter.number} />
    </div>
  );

  const pdfContent = (
    <Flex vertical gap={10} className="bio-enhanced-module">
      <Flex justify="space-between" align="center" gap={8} wrap>
        <Typography.Text type="secondary">
          {chapter.pdfFileName} · {chapter.slideCount} {labCourse ? '页实验指导书' : '页原版课件'}
        </Typography.Text>
        <Space size={8} wrap>
          <Button size="small" icon={<DownloadOutlined />} href={pdfUrl} download={chapter.pdfFileName}>
            下载 PDF
          </Button>
          <Button size="small" icon={<LinkOutlined />} href={pdfUrl} target="_blank" rel="noreferrer">
            新窗口打开
          </Button>
        </Space>
      </Flex>
      <iframe className="bio-pdf-frame" src={pdfUrl} title={chapter.pdfFileName} />
    </Flex>
  );

  return (
    <div className="bio-module-panel">
      {notesLesson ? <span id={`lesson-${notesLesson.id}`} className="bio-lesson-anchor" /> : null}
      {quizLesson ? <span id={`lesson-${quizLesson.id}`} className="bio-lesson-anchor" /> : null}
      <Tabs
        className="bio-module-tabs"
        more={{ icon: <EllipsisOutlined aria-label="更多页签" /> }}
        activeKey={tab}
        onChange={setTab}
        destroyOnHidden
        items={[
          { key: 'lecture', label: <Space size={6}><PlayCircleOutlined/><span>互动课件</span></Space>, children: <CourseLecture code={courseCode} module={module} chapter={chapter} questions={chapter.quizzes} lab={<InteractiveLab chapterNumber={chapter.interactiveLabType??chapter.number}/>} onSource={()=>setTab('notes')} onQuiz={()=>setTab('quiz')}/> },
          {
            key: 'notes',
            label: (
              <Space size={6}>
                <BookOutlined />
                <span>{labCourse ? '实验指南与复盘' : '精讲笔记'}</span>
              </Space>
            ),
            children: notesContent,
          },
          {
            key: 'quiz',
            label: (
              <Space size={6}>
                <CheckCircleOutlined />
                <span>随堂自测</span>
                <Tag style={{ marginInlineEnd: 0 }}>{chapter.quizzes.length} 题</Tag>
              </Space>
            ),
            children: quizContent,
          },
          {
            key: 'lab',
            label: (
              <Space size={6}>
                <ExperimentOutlined />
                <span>互动演算</span>
              </Space>
            ),
            children: labContent,
          },
          {
            key: 'animation',
            label: (
              <Space size={6}>
                <PlayCircleOutlined />
                <span>动画讲解</span>
              </Space>
            ),
            children: (
              <LectureMechanism code={courseCode} position={chapter.number}/>
            ),
          },
          {
            key: 'pdf',
            label: (
              <Space size={6}>
                <FilePdfOutlined />
                <span>原版资料</span>
              </Space>
            ),
            children: pdfContent,
          },
        ]}
      />
    </div>
  );
}
