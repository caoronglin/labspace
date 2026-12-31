interface LearningPath { prerequisites: string; evidence: string }
const PATHS: Record<string, LearningPath> = {
  '3123214': {prerequisites:'分子生物学、遗传学和基础统计。', evidence:'能够对多个分析方法作比较，并对数据、假设、质量与局限给出解释。'},
  'BIOINFO-LAB': {prerequisites:'建议同步学习生物信息学理论课。', evidence:'每个实验保留自己的输入记录、观察结果和合理性说明；完成实验报告与反思题。'},
  'BIO-RNASEQ-101': {prerequisites:'Linux 终端的基础文件操作；无需先学高级课程。', evidence:'形成明确的数据清单、质控解释和可复核的实验记录。'},
  'BIO-RNASEQ-201': {prerequisites:'建议完成 BIO-RNASEQ-101 或具备相当的数据格式和质控基础。', evidence:'提交可复核的结果与分析报告，说明样本条件、统计假设和不确定性。'},
  'SC-BEST-PRACTICES': {prerequisites:'建议熟悉基本统计、RNA-seq 概念以及数据表和矩阵。', evidence:'能够解释不同单细胞数据结构、质量控制和方法选择的依据及局限。'},
};
export const learningPath = (code: string): LearningPath => PATHS[code] ?? {
  prerequisites:'先阅读课程介绍和教学目标，必要时向教师确认基础要求。',
  evidence:'按课程要求提交相应实践记录或作业；用反馈检查能否解释自己的结果。',
};
