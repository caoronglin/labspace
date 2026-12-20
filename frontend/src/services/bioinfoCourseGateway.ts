/**
 * 生物信息学习平台学习进度持久化网关（隔离浏览器存储副作用，支持多课程独立进度）。
 */

export interface ChapterQuizProgress {
  answers: Record<string, number>;
  submitted: boolean;
  score: number;
  total: number;
}

export interface BioinfoCourseProgress {
  completedChapterIds: string[];
  checkedReviewItems: Record<string, string[]>;
  quizzes: Record<string, ChapterQuizProgress>;
  lastChapterId: string;
}

const LEGACY_STORAGE_KEY = 'labspace:bioinfo-course:3123214:v1';

function storageKeyFor(courseId: string): string {
  if (courseId === 'bioinformatics-3123214') return LEGACY_STORAGE_KEY;
  return `labspace:bioinfo-course:${courseId}:v1`;
}

function makeDefaultProgress(defaultChapterId: string): BioinfoCourseProgress {
  return {
    completedChapterIds: [],
    checkedReviewItems: {},
    quizzes: {},
    lastChapterId: defaultChapterId,
  };
}

export function loadCourseProgress(
  courseId = 'bioinformatics-3123214',
  defaultChapterId = 'ch01',
): BioinfoCourseProgress {
  try {
    const raw = window.localStorage.getItem(storageKeyFor(courseId));
    if (!raw) return makeDefaultProgress(defaultChapterId);
    const parsed = JSON.parse(raw) as Partial<BioinfoCourseProgress>;
    return {
      completedChapterIds: Array.isArray(parsed.completedChapterIds) ? parsed.completedChapterIds : [],
      checkedReviewItems:
        parsed.checkedReviewItems && typeof parsed.checkedReviewItems === 'object'
          ? parsed.checkedReviewItems
          : {},
      quizzes: parsed.quizzes && typeof parsed.quizzes === 'object' ? parsed.quizzes : {},
      lastChapterId: typeof parsed.lastChapterId === 'string' ? parsed.lastChapterId : defaultChapterId,
    };
  } catch {
    return makeDefaultProgress(defaultChapterId);
  }
}

export function saveCourseProgress(
  progress: BioinfoCourseProgress,
  courseId = 'bioinformatics-3123214',
): void {
  try {
    window.localStorage.setItem(storageKeyFor(courseId), JSON.stringify(progress));
  } catch {
    /* 隐私模式或存储配额不足时静默降级 */
  }
}

export function resetCourseProgress(
  courseId = 'bioinformatics-3123214',
  defaultChapterId = 'ch01',
): BioinfoCourseProgress {
  try {
    window.localStorage.removeItem(storageKeyFor(courseId));
  } catch {
    /* 静默降级 */
  }
  return makeDefaultProgress(defaultChapterId);
}
