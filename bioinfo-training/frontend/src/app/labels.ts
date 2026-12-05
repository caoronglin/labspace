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
