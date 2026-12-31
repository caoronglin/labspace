/**
 * 后端 API 客户端。
 *
 * 约定：
 * - 会话 Cookie 为 HttpOnly，浏览器自动携带，前端不读取。
 * - 所有写操作需要 CSRF 双提交：请求头 `X-CSRF-Token` 携带
 *   `GET /api/v1/auth/csrf` 返回的 token。
 * - 后端返回 401 时跳转到门户 OIDC 登录入口并带上 `back` 参数。
 */

// 应用挂在门户同源子路径 /apps/bioinfo/ 下（vite base），
// API 请求统一带上前缀，由门户 nginx 剩掉前缀后转发给后端。
const API_BASE = `${import.meta.env.BASE_URL}api/v1`;

export class ApiError extends Error {
  status: number;
  detail: string;

  constructor(status: number, detail: string) {
    super(detail);
    this.status = status;
    this.detail = detail;
  }
}

let csrfToken: string | null = null;

export async function fetchCsrfToken(force = false): Promise<string> {
  if (csrfToken && !force) return csrfToken;
  const res = await fetch(`${API_BASE}/auth/csrf`, { credentials: 'include' });
  if (!res.ok) throw new ApiError(res.status, '无法获取 CSRF 令牌');
  const data = await res.json();
  csrfToken = data.csrfToken ?? data.token ?? null;
  if (!csrfToken) throw new ApiError(res.status, 'CSRF 令牌为空');
  return csrfToken;
}

export function clearCsrfToken(): void {
  csrfToken = null;
}

function buildQuery(params?: Record<string, unknown>): string {
  if (!params) return '';
  const usp = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value === undefined || value === null || value === '') return;
    usp.append(key, String(value));
  });
  const qs = usp.toString();
  return qs ? `?${qs}` : '';
}

async function parseError(res: Response): Promise<never> {
  let detail = `请求失败（HTTP ${res.status}）`;
  try {
    const body = await res.json();
    if (typeof body?.detail === 'string') detail = body.detail;
    else if (Array.isArray(body?.detail)) detail = body.detail.map((d: { msg?: string }) => d.msg ?? '').join('；') || detail;
  } catch {
    /* 忽略解析失败 */
  }
  if (res.status === 401) {
    // pathname 自带 /apps/bioinfo 前缀，后端回调后 302 回同前缀的站内路径即可。
    const back = window.location.pathname + window.location.search;
    if (!window.location.pathname.startsWith(`${import.meta.env.BASE_URL}login`)) {
      const loginUrl = new URL(`${import.meta.env.BASE_URL}login`, window.location.origin);
      loginUrl.searchParams.set('back', back);
      window.location.assign(loginUrl.toString());
    }
  }
  throw new ApiError(res.status, detail);
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  params?: Record<string, unknown>;
  form?: FormData;
  raw?: boolean;
}

export async function request<T = unknown>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, params, form } = options;
  const headers: Record<string, string> = {};
  let payload: BodyInit | undefined;

  if (form) {
    payload = form;
  } else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }

  if (method !== 'GET') {
    const token = await fetchCsrfToken();
    headers['X-CSRF-Token'] = token;
  }

  const res = await fetch(`${API_BASE}${path}${buildQuery(params)}`, {
    method,
    headers,
    body: payload,
    credentials: 'include',
  });

  if (!res.ok) return parseError(res);
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  if (!text) return undefined as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    // SAFETY: 非 JSON 成功响应按纯文本透传；调用方选择泛型 T 即承诺该接口返回文本。
    return text as unknown as T;
  }
}

// ------------------------------------------------------------------ 类型定义

export type Role = 'administrator' | 'instructor' | 'teaching_assistant' | 'student';

export interface UserProfile {
  studentNo?: string | null;
  major?: string | null;
  grade?: string | null;
  institution?: string | null;
  advisor?: string | null;
  phone?: string | null;
  bio?: string | null;
  interests?: string | null;
}

export interface WorkspaceRef {
  slug: string;
  path: string;
}

export interface CurrentUser {
  id: string;
  username: string;
  displayName: string;
  email: string;
  avatar?: string;
  roles: Role[];
  primaryRole: Role;
  status: string;
  locale?: string;
  lastLoginAt?: string | null;
  workspace?: WorkspaceRef | null;
  profile: UserProfile;
}

export interface CourseSummary {
  id: string;
  code: string;
  title: string;
  category: string;
  summary?: string;
  objectives?: string[];
  status: string;
  isPublic: boolean;
  estimatedHours?: number;
  instructorId?: string | null;
  moduleCount: number;
  lessonCount: number;
  enrolled: boolean;
  progress: number;
  createdAt?: string | null;
}

export interface CourseLesson {
  id: string;
  title: string;
  position: number;
  content: string;
  labId?: string | null;
  completed: boolean;
  progress: number;
}

export interface FormativeState {
  answers: Record<string, number>;
  submitted: boolean;
  checkedReviews: string[];
}

export interface PracticeSnapshot {
  revision: number;
  contentKey: string;
  state: FormativeState;
  updatedAt?: string | null;
}

export interface PracticeResponse { canSync: boolean; record: PracticeSnapshot | null }

export interface CourseModule {
  id: string;
  title: string;
  position: number;
  description?: string | null;
  content?: string | null;
  lessons: CourseLesson[];
}

export interface CourseAssignment {
  id: string;
  title: string;
  dueAt?: string | null;
  requiredFiles: string[];
  maxScore: number;
  status: string;
}

export interface CourseDetail extends CourseSummary {
  modules: CourseModule[];
  assignments: CourseAssignment[];
  nextLessonId?: string | null;
  readiness: {
    ready: boolean;
    checks: { key: string; label: string; passed: boolean }[];
  };
}

export interface LabChecklist {
  canRecord: boolean;
  items: { key: string; completed: boolean }[];
}

export interface LabSelfCheck { question: string; options: string[]; answer_index: number; explanation: string }

export interface LabSummary {
  id: string;
  slug: string;
  title: string;
  category: string;
  summary?: string;
  introduction?: string;
  objectives?: string[];
  background?: string;
  steps?: { id: string; title: string; command?: string; description?: string; expected_output?: string; expectedOutput?: string; self_check?: LabSelfCheck }[];
  checklist?: LabChecklist;
  classChecklist?: { enrolled: number; completed: number[] };
  expectedOutput?: string;
  validationCriteria?: string[];
  submissionRequirements?: Record<string, unknown>;
  environment: { id: string; version: string };
  resourceProfile: string;
  datasets?: string[];
  courseId?: string | null;
  status: string;
  durationMinutes?: number;
}

export interface AssignmentSummary {
  id: string;
  labId?: string | null;
  courseId?: string | null;
  title: string;
  description?: string;
  dueAt?: string | null;
  requiredFiles?: string[];
  maxScore?: number;
  status: string;
  createdBy?: string | null;
  uploadRules?: {maxFileBytes: number; maxTotalBytes: number; maxFiles: number; acceptedFormats: string[]};
}

export interface DatasetSummary {
  id: string;
  slug: string;
  name: string;
  category?: string;
  organism?: string;
  technology?: string;
  fileFormat?: string;
  referenceVersion?: string;
  description?: string;
  path: string;
  sizeBytes?: number;
  fileCount?: number;
  visibility: string;
  courseId?: string | null;
  isActive: boolean;
}

export interface WorkspaceInfo {
  slug: string;
  path: string;
  subdirs: string[];
  sizeBytes: number;
  sizeText: string;
  quotaBytes: number;
  quotaText: string;
  fileCount: number;
  usagePercent: number;
  lastActiveAt?: string | null;
  sharedRoot: string;
  sharedDirs: Record<string, string>;
  mambaEnv: { name: string; path: string };
}

export interface WorkspaceTreeEntry {
  name: string;
  path: string;
  isDir: boolean;
  sizeBytes: number;
  modifiedAt?: string | null;
}

export interface TerminalSession {
  id: string;
  userId?: string;
  status: string;
  resourceProfile: string;
  unitName?: string;
  cgroupPath?: string;
  pid?: number;
  shell?: string;
  cwd?: string;
  clientCount?: number;
  lastActivityAt?: string | null;
  startedAt?: string | null;
  stoppedAt?: string | null;
  exitReason?: string;
  environmentVersion?: string;
}

export interface SubmissionFile {
  id: string;
  filename: string;
  sizeBytes: number;
  checksum?: string;
  createdAt?: string | null;
}

export interface SubmissionReview {
  id: string;
  reviewerId?: string | null;
  source?: 'manual' | 'auto';
  status: string;
  score?: number;
  feedback?: string;
  createdAt?: string | null;
}

export interface Submission {
  id: string;
  assignmentId: string;
  userId: string;
  status: string;
  notes?: string;
  submittedAt?: string | null;
  score?: number;
  attempt?: number;
  files: SubmissionFile[];
  reviews: SubmissionReview[];
}

export interface DashboardPayload {
  user: { username: string; displayName: string; roles: Role[] };
  courses: {
    id: string;
    code: string;
    title: string;
    category: string;
    progress: number;
    moduleCount: number;
    lessonCount: number;
    nextLessonId?: string | null;
    nextLessonTitle?: string | null;
  }[];
  learning: { averageProgress: number; enrolledCourses: number; pendingAssignments: number };
  pendingAssignments: {
    id: string;
    title: string;
    dueAt?: string | null;
    requiredFiles?: string[];
    courseId?: string | null;
    /** 「去提交」跳转用的实验 id（/submissions 按它过滤作业）。 */
    labId?: string | null;
  }[];
  workspace: {
    slug?: string | null;
    path?: string | null;
    sizeBytes: number;
    sizeText: string;
    quotaBytes: number;
    quotaText: string;
    usagePercent: number;
    fileCount: number;
  };
  terminal: {
    active: boolean;
    sessionId?: string | null;
    profile?: string | null;
    startedAt?: string | null;
    activeSessions: number;
    maxSessions: number;
  };
  recentActivity: { id: string; action: string; createdAt?: string | null; targetType?: string | null }[];
  announcements: { id: string; level: string; title: string; body?: string; createdAt?: string | null }[];
  teaching?: { pendingReviews: number; studentCount: number; courseCount: number };
  generatedAt: string;
}

export interface AdminOverview {
  users: { total: number; activeStudents: number };
  terminal: { activeSessions: number; runtimeSessions: number; maxSessions: number };
  courses: { total: number; activeAssignments: number };
  submissions: { pending: number };
  workspace: { count: number; usedBytes: number; usedText: string };
  system: {
    cpuPercent: number;
    cpuCores: number;
    memory: Record<string, number>;
    disk: Record<string, number>;
    kernel: string;
    failedUnits: string[];
  };
  environment: { id: string; version: string; path: string };
  generatedAt: string;
}

export interface NotificationItem {
  id: string;
  level: string;
  title: string;
  body?: string;
  link?: string;
  isRead: boolean;
  createdAt?: string | null;
}

// ------------------------------------------------------------------ 接口方法

export const api = {
  // 认证
  me: () => request<CurrentUser>('/auth/me'),
  loginUrl: (back?: string) =>
    `${API_BASE}/auth/login${back ? `?back=${encodeURIComponent(back)}` : ''}`,
  logout: () => request<{ ok: boolean }>('/auth/logout', { method: 'POST' }),
  csrf: () => request<{ csrfToken: string }>('/auth/csrf'),

  // 仪表盘
  dashboard: () => request<DashboardPayload>('/dashboard'),

  // 课程
  courses: (params?: { category?: string; keyword?: string; mine?: boolean }) =>
    request<{ items: CourseSummary[] }>('/courses', { params }),
  createCourse: (body: {
    code: string;
    title: string;
    category: string;
    summary?: string;
    objectives?: string[];
    estimatedHours?: number;
    isPublic?: boolean;
  }) => request<CourseSummary>('/courses', { method: 'POST', body }),
  updateCourse: (
    id: string,
    body: {
      code?: string;
      title?: string;
      category?: string;
      summary?: string;
      objectives?: string[];
      estimatedHours?: number;
      isPublic?: boolean;
      status?: 'draft' | 'published' | 'archived';
    },
  ) => request<CourseSummary>(`/courses/${id}`, { method: 'PATCH', body }),
  publishCourse: (id: string) =>
    request<CourseSummary>(`/courses/${id}/publish`, { method: 'POST' }),
  createCourseModule: (courseId: string, body: { title: string; description?: string; content?: string }) =>
    request<{ id: string; title: string; position: number }>(`/courses/${courseId}/modules`, { method: 'POST', body }),
  updateCourseModule: (courseId: string, moduleId: string, body: { title?: string; description?: string; content?: string }) =>
    request<{ id: string; title: string; position: number }>(`/courses/${courseId}/modules/${moduleId}`, { method: 'PATCH', body }),
  deleteCourseModule: (courseId: string, moduleId: string) =>
    request<{ ok: boolean }>(`/courses/${courseId}/modules/${moduleId}`, { method: 'DELETE' }),
  createCourseLesson: (courseId: string, moduleId: string, body: { title: string; content?: string; labId?: string | null }) =>
    request<{ id: string; title: string; position: number }>(`/courses/${courseId}/modules/${moduleId}/lessons`, { method: 'POST', body }),
  updateCourseLesson: (courseId: string, lessonId: string, body: { title?: string; content?: string; labId?: string | null }) =>
    request<{ id: string; title: string; position: number }>(`/courses/${courseId}/lessons/${lessonId}`, { method: 'PATCH', body }),
  deleteCourseLesson: (courseId: string, lessonId: string) =>
    request<{ ok: boolean }>(`/courses/${courseId}/lessons/${lessonId}`, { method: 'DELETE' }),
  completeCourseLesson: (courseId: string, lessonId: string, completed: boolean) =>
    request<{ ok: boolean; completed: boolean; progress: number }>(`/courses/${courseId}/lessons/${lessonId}/progress`, { method: 'POST', body: { completed } }),
  coursePractice: (courseId: string, moduleId: string) =>
    request<PracticeResponse>(`/courses/${courseId}/modules/${moduleId}/practice-state`),
  saveCoursePractice: (courseId: string, moduleId: string, expectedRevision: number, contentKey: string, state: FormativeState) =>
    request<PracticeResponse>(`/courses/${courseId}/modules/${moduleId}/practice-state`, {
      method: 'PUT', body: { expectedRevision, contentKey, state },
    }),
  deleteCourse: (id: string) =>
    request<{ ok: boolean }>(`/courses/${id}`, { method: 'DELETE' }),
  courseCategories: () =>
    request<{ items: { value: string; label: string; count: number }[] }>('/courses/categories'),
  course: (id: string) => request<CourseDetail>(`/courses/${id}`),
  enrollCourse: (id: string) =>
    request<{ ok: boolean }>(`/courses/${id}/enroll`, { method: 'POST' }),
  updateCourseProgress: (id: string, progress: number) =>
    request<{ ok: boolean; progress: number }>(`/courses/${id}/progress`, {
      method: 'POST',
      body: { progress },
    }),
  myCourseProgress: () => request<{ items: Record<string, unknown>[] }>('/courses/progress/mine'),

  // 实验与作业
  labs: (params?: { category?: string; courseId?: string }) =>
    request<{ items: LabSummary[] }>('/labs', { params }),
  lab: (id: string) => request<LabSummary>(`/labs/${id}`),
  setLabStep: (labId: string, stepKey: string, completed: boolean) =>
    request<LabChecklist>(`/labs/${labId}/steps/${stepKey}/progress`, { method: 'PUT', body: { completed } }),
  createLab: (body: Partial<LabSummary>) => request<LabSummary>('/labs', { method: 'POST', body }),
  assignments: (params?: { courseId?: string; labId?: string }) =>
    request<{ items: AssignmentSummary[] }>('/assignments', { params }),
  createAssignment: (body: {
    title: string;
    courseId?: string | null;
    labId?: string | null;
    description?: string;
    dueAt?: string | null;
    requiredFiles?: string[];
    maxScore?: number;
  }) => request<AssignmentSummary>('/assignments', { method: 'POST', body }),

  // 数据集
  datasets: (params?: { category?: string; organism?: string }) =>
    request<{ items: DatasetSummary[] }>('/datasets', { params }),
  dataset: (id: string) => request<DatasetSummary & Record<string, unknown>>(`/datasets/${id}`),
  createDataset: (body: {
    slug: string;
    name: string;
    category?: string;
    organism?: string;
    technology?: string;
    fileFormat?: string;
    referenceVersion?: string;
    description?: string;
    path: string;
    visibility?: string;
    courseId?: string | null;
  }) => request<DatasetSummary>('/datasets', { method: 'POST', body }),

  // 工作区
  workspace: () => request<WorkspaceInfo>('/workspaces/me'),
  workspaceTree: (path?: string) =>
    request<{ path: string; entries: WorkspaceTreeEntry[] }>('/workspaces/me/tree', {
      params: { path },
    }),
  uploadFile: (file: File, path?: string) => {
    const form = new FormData();
    form.append('file', file);
    if (path) form.append('path', path);
    return request<{ ok: boolean; path: string; sizeBytes: number }>('/workspaces/me/upload', {
      method: 'POST',
      form,
    });
  },
  deleteWorkspaceFile: (path: string) =>
    request<{ ok: boolean }>('/workspaces/me/files', { method: 'DELETE', body: { path } }),
  downloadUrl: (path: string) =>
    `${API_BASE}/workspaces/me/download?path=${encodeURIComponent(path)}`,
  /** 工作区文件内联预览（代码 / 文本）：返回 kind/language/text/truncated。 */
  previewFile: (path: string) =>
    request<{
      kind: 'code' | 'text' | 'binary' | 'too-large';
      language: string;
      text: string;
      truncated: boolean;
      size: number;
      name: string;
    }>(`/workspaces/me/preview?path=${encodeURIComponent(path)}`),

  // 终端
  terminalSessions: () => request<{ items: TerminalSession[] }>('/terminal/sessions'),
  currentTerminalSession: () => request<{ session: TerminalSession | null }>('/terminal/sessions/current'),
  startTerminalSession: (body?: { resourceProfile?: string; cols?: number; rows?: number }) =>
    request<{ session: TerminalSession; reused: boolean }>('/terminal/sessions', {
      method: 'POST',
      body: body ?? {},
    }),
  stopTerminalSession: (id: string) =>
    request<{ ok: boolean }>(`/terminal/sessions/${id}/stop`, { method: 'POST' }),
  resizeTerminalSession: (id: string, cols: number, rows: number) =>
    request<{ ok: boolean }>(`/terminal/sessions/${id}/resize`, {
      method: 'POST',
      body: { cols, rows },
    }),
  terminalCapacity: () =>
    request<{
      activeSessions: number;
      maxSessions: number;
      memoryBytes: number;
      totalMemoryMb: number;
      reservedMemoryMb: number;
      totalCpus: number;
      idleTimeoutMinutes: number;
      maxSessionsPerUser: number;
    }>('/terminal/capacity'),

  // 提交
  submissions: (params?: { assignmentId?: string; mine?: boolean }) =>
    request<{ items: Submission[] }>('/submissions', { params }),
  submission: (id: string) => request<Submission>(`/submissions/${id}`),
  createSubmission: (assignmentId: string, notes: string, files: File[]) => {
    const form = new FormData();
    form.append('assignmentId', assignmentId);
    form.append('notes', notes);
    files.forEach((f) => form.append('files', f));
    return request<Submission>('/submissions', { method: 'POST', form });
  },
  reviewSubmission: (id: string, body: { status: string; score?: number; feedback?: string }) =>
    request<Submission>(`/submissions/${id}/review`, { method: 'POST', body }),
  autoGradeSubmission: (id: string) =>
    request<{
      submission: Submission;
      grading: {
        score: number;
        maxScore: number;
        checks: { label: string; passed: boolean; detail: string }[];
        feedback: string;
      };
    }>(`/submissions/${id}/auto-grade`, { method: 'POST' }),
  submissionFileUrl: (submissionId: string, fileId: string) =>
    `${API_BASE}/submissions/${submissionId}/files/${fileId}`,

  // 用户
  myProfile: () => request<CurrentUser>('/users/me'),
  updateProfile: (body: Partial<UserProfile>) =>
    request<{ ok: boolean }>('/users/me/profile', { method: 'PUT', body }),
  myProgress: () =>
    request<{
      progress: Record<string, unknown>[];
      enrollments: { courseId: string; status: string; progress: number; enrolledAt?: string | null }[];
    }>('/users/me/progress'),
  mySubmissions: () => request<{ items: Record<string, unknown>[] }>('/users/me/submissions'),

  // 教学管理
  teachingOverview: () =>
    request<{
      students: number;
      courses: number;
      labs: number;
      publishedAssignments: number;
      pendingReviews: number;
      submissionStorageBytes: number;
      submissionStorageText: string;
      generatedAt?: string | null;
    }>('/teaching/overview'),
  teachingStudents: (params?: { keyword?: string }) =>
    request<{
      items: {
        id: string;
        username: string;
        displayName: string;
        email: string;
        status: string;
        lastLoginAt?: string | null;
        studentNo?: string | null;
        major?: string | null;
        grade?: string | null;
        institution?: string | null;
        enrolledCourses: number;
        averageProgress: number;
        submissionCount: number;
      }[];
      total: number;
    }>('/teaching/students', { params }),
  teachingCourses: () =>
    request<{
      items: {
        id: string;
        code: string;
        title: string;
        category: string;
        summary?: string;
        status: string;
        isPublic: boolean;
        estimatedHours?: number;
        instructorId?: string | null;
        enrolledCount: number;
        assignmentCount: number;
        labCount: number;
        createdAt?: string | null;
      }[];
    }>('/teaching/courses'),
  teachingAssignments: () =>
    request<{
      items: {
        id: string;
        labId?: string | null;
        courseId?: string | null;
        title: string;
        description?: string;
        dueAt?: string | null;
        requiredFiles?: string[];
        maxScore?: number;
        status: string;
        submissionCount: number;
        pendingReviewCount: number;
      }[];
    }>('/teaching/assignments'),

  // 管理端
  adminOverview: () => request<AdminOverview>('/admin/overview'),
  adminUsers: (params?: { keyword?: string; role?: string }) =>
    request<{ items: Record<string, unknown>[] }>('/admin/users', { params }),
  adminSetUserStatus: (id: string, status: string) =>
    request<{ ok: boolean }>(`/admin/users/${id}/status`, { method: 'POST', body: { status } }),
  adminSetUserRoles: (id: string, roles: string[]) =>
    request<{ ok: boolean }>(`/admin/users/${id}/roles`, { method: 'POST', body: { roles } }),
  adminAudit: (params?: { action?: string; limit?: number }) =>
    request<{ items: Record<string, unknown>[]; total?: number }>('/admin/audit', { params }),
  adminResourceProfiles: () =>
    request<{
      items: {
        key: string;
        name: string;
        cpuQuota: string;
        memoryMax: string;
        memorySwapMax: string;
        tasksMax: number;
        workspaceQuotaBytes: number;
        isDefault: boolean;
        description?: string;
      }[];
    }>('/admin/resource-profiles'),
  adminEnvironments: () =>
    request<{
      items: {
        id: string;
        environmentId: string;
        version: string;
        path: string;
        manifestChecksum?: string;
        packages?: string[];
        status: string;
        installedBy?: string;
        createdAt?: string | null;
      }[];
    }>('/admin/environments'),
  adminTerminalSessions: () => request<{ items: Record<string, unknown>[] }>('/admin/terminal-sessions'),
  adminStopTerminalSession: (id: string) =>
    request<{ ok: boolean }>(`/admin/terminal-sessions/${id}/stop`, { method: 'POST' }),
  adminNotifications: () => request<{ items: NotificationItem[] }>('/admin/notifications'),
  markNotificationsRead: (ids: string[]) =>
    request<{ ok: boolean }>('/admin/notifications/read', { method: 'POST', body: { ids } }),
  adminEnrollments: () => request<{ items: Record<string, unknown>[] }>('/admin/enrollments'),
};

// ------------------------------------------------------------------ WebSocket

export function terminalSocketUrl(sessionId: string): string {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  // WebSocket 路径同样带上子路径前缀，门户只需按 /apps/bioinfo 一条规则转发。
  return `${proto}//${window.location.host}${import.meta.env.BASE_URL}ws/v1/terminal/${sessionId}`;
}
