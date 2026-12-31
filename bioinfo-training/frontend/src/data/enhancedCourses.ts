/**
 * 已并入平台的两门经典课程的结构化互动内容。
 *
 * 数据真源来自平台课程种子（后端 courses 表），这里只补充交互层需要的结构化字段：
 * 章节精讲分块、公式、对比表、案例、复习自查题、随堂自测题库与互动演算类型。
 * 只有课程编号命中这两个编号时才启用；普通课程仍走平台原始的课时内容渲染。
 */
import { BIOINFORMATICS_3123214, type BioinfoCourseMeta, type CourseChapter } from './bioinformaticsCourse';
import { BIOINFORMATICS_LAB_2026 } from './bioinformaticsLabCourse';

export type { BioinfoCourseMeta, CourseChapter };
export type EnhancedCourse = BioinfoCourseMeta;

export const ENHANCED_COURSES: Record<string, BioinfoCourseMeta> = {
  '3123214': BIOINFORMATICS_3123214,
  'BIOINFO-LAB': BIOINFORMATICS_LAB_2026,
};

export function getEnhancedCourse(code?: string | null): BioinfoCourseMeta | null {
  if (!code) return null;
  return ENHANCED_COURSES[code] ?? null;
}

export function getEnhancedChapter(code: string | null | undefined, position: number): CourseChapter | null {
  const course = getEnhancedCourse(code);
  if (!course) return null;
  return course.chapters.find((chapter) => chapter.number === position) ?? course.chapters[position - 1] ?? null;
}

export function isLabCourse(code?: string | null): boolean {
  return code === BIOINFORMATICS_LAB_2026.code;
}

export function quizUnitLabel(code?: string | null): string {
  return isLabCourse(code) ? '实验' : '章';
}
