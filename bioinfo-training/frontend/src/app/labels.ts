/**
 * 状态文案映射：后端返回英文状态码，前端统一转成中文短语。
 * 专有名词（如 FASTQ）保持原样。
 */

export const USER_STATUS_LABELS: Record<string, string> = {
  active: '正常',
  inactive: '已停用',
  disabled: '已停用',
  pending: '待激活',
  locked: '已锁定',
};

export const CONTENT_STATUS_LABELS: Record<string, string> = {
  published: '已发布',
  draft: '草稿',
  archived: '已归档',
  active: '已启用',
  inactive: '已停用',
  disabled: '已停用',
};

export const ASSIGNMENT_STATUS_LABELS: Record<string, string> = {
  published: '已发布',
  draft: '草稿',
  closed: '已截止',
  archived: '已归档',
};

export const SUBMISSION_STATUS_LABELS: Record<string, string> = {
  draft: '草稿',
  submitted: '待批阅',
  reviewed: '已批阅',
  returned: '已退回',
  graded: '已评分',
};

export const PROGRESS_STATUS_LABELS: Record<string, string> = {
  in_progress: '进行中',
  completed: '已完成',
  not_started: '未开始',
  pending: '待处理',
  submitted: '已提交',
  graded: '已批阅',
  reviewed: '已批阅',
  rejected: '需重做',
};

export const SESSION_STATUS_LABELS: Record<string, string> = {
  active: '运行中',
  stopped: '已停止',
  exited: '已退出',
  failed: '异常退出',
};

export const ENROLLMENT_STATUS_LABELS: Record<string, string> = {
  enrolled: '已加入',
  completed: '已完成',
  dropped: '已退出',
  active: '学习中',
};

function pick(map: Record<string, string>, value?: string | null): string {
  if (!value) return '—';
  return map[value] ?? value;
}

export const userStatusText = (value?: string | null) => pick(USER_STATUS_LABELS, value);
export const contentStatusText = (value?: string | null) => pick(CONTENT_STATUS_LABELS, value);
export const assignmentStatusText = (value?: string | null) => pick(ASSIGNMENT_STATUS_LABELS, value);
export const submissionStatusText = (value?: string | null) => pick(SUBMISSION_STATUS_LABELS, value);
export const progressStatusText = (value?: string | null) => pick(PROGRESS_STATUS_LABELS, value);
export const sessionStatusText = (value?: string | null) => pick(SESSION_STATUS_LABELS, value);
export const enrollmentStatusText = (value?: string | null) => pick(ENROLLMENT_STATUS_LABELS, value);

export const COURSE_CATEGORY_LABELS: Record<string, string> = {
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
  bioinformatics: '生物信息学',
};

export const courseCategoryText = (value?: string | null) =>
  value ? COURSE_CATEGORY_LABELS[value] ?? value : '—';

export const ACTIVITY_ACTION_LABELS: Record<string, string> = {
  'auth.login': '登录平台',
  'auth.logout': '退出登录',
  'user.profile.update': '更新个人资料',
  'terminal.start': '启动工作区终端',
  'terminal.stop': '停止工作区终端',
  'admin.terminal.stop': '管理员停止终端',
  'submission.create': '提交作业',
  'submission.review': '批阅作业',
  'submission.autograde': '自动评分',
  'lab.create': '创建实验',
  'dataset.create': '创建数据集',
  'course.enroll': '加入课程',
  'course.lesson.complete': '完成课时',
  'course.progress.update': '更新学习进度',
  'admin.user.status': '修改用户状态',
  'admin.user.roles': '修改用户角色',
};

export const activityActionText = (value?: string | null) => {
  if (!value) return '—';
  return ACTIVITY_ACTION_LABELS[value] ?? value;
};

export const ACTIVITY_TARGET_LABELS: Record<string, string> = {
  terminal_session: '工作区终端',
  submission: '作业提交',
  lab: '实践实验',
  dataset: '数据集',
  user: '用户账号',
  course: '课程',
  lesson: '课时',
  file: '文件',
  announcement: '公告',
};

/** 目标类型未知时返回空串而不是露出的原始英文枚举码。 */
export const activityTargetText = (value?: string | null) => {
  if (!value) return '';
  return ACTIVITY_TARGET_LABELS[value] ?? '';
};

export const LAB_CATEGORY_LABELS: Record<string, string> = {
  genome: '基因组',
  rnaseq: 'RNA-seq',
  maseq: '测序分析',
  variant: '变异检测',
};

export const labCategoryText = (value?: string | null) =>
  value ? LAB_CATEGORY_LABELS[value] ?? value : '—';

export const DATASET_CATEGORY_LABELS: Record<string, string> = {
  raw: '原始数据',
  reference: '参考基因组',
  annotation: '注释',
  databases: '数据库',
};

export const datasetCategoryText = (value?: string | null) =>
  value ? DATASET_CATEGORY_LABELS[value] ?? value : '—';

export const RESOURCE_PROFILE_LABELS: Record<string, string> = {
  standard: '标准档',
  advanced: '进阶档',
};

export const resourceProfileText = (value?: string | null) =>
  value ? RESOURCE_PROFILE_LABELS[value] ?? value : '—';
