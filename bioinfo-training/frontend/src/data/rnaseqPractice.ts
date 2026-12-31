import { SCBP_PRACTICE } from './scbpPractice';
/**
 * RNA-seq 实训课程的随堂练习与互动演算数据。
 *
 * 与后端种子 backend/seed/courses/BIO-RNASEQ-101.yaml / BIO-RNASEQ-201.yaml
 * 的模块顺序一一对应；只对这两门实训课启用，其它课程保留平台原始课时渲染。
 */

export interface PracticeQuiz {
  id: string;
  question: string;
  options: string[];
  answerIndex: number;
  explanation: string;
}

export interface ModulePractice {
  labType:
    | 'phred' | 'fai' | 'fastp' | 'cigar' | 'deseq2' | 'ora' | 'coverage' | 'hmm' | 'splice'
    | 'sc_data' | 'sc_qc' | 'sc_cluster' | 'sc_velocity' | 'sc_de'
    | 'sc_grn' | 'sc_atac' | 'sc_spatial' | 'sc_cite' | 'sc_tcr';
  quizzes: PracticeQuiz[];
}

export const RNASEQ_PRACTICE: Record<string, Record<number, ModulePractice>> = {
  'BIO-RNASEQ-101': {
    1: {
      labType: 'phred',
      quizzes: [
        {
          id: 'q101-1-1',
          question: 'Phred 质量值 Q30 对应的单碱基错误率是多少？',
          options: ['1%', '0.1%', '0.01%', '10%'],
          answerIndex: 1,
          explanation: 'Q = −10·log₁₀(p) ⇒ p = 10^(−30/10) = 0.001，即 0.1%（99.9% 准确率）。',
        },
        {
          id: 'q101-1-2',
          question: '双端 FASTQ 的 R1/R2 行序必须一一对应，原因是什么？',
          options: [
            '为了压缩文件更小',
            '比对器按同名配对同一片段的两端，打乱顺序会造成错配',
            '为了碱基数相同',
            '为了让 Q30 更高',
          ],
          answerIndex: 1,
          explanation: 'R1 与 R2 记录同一个 DNA 片段的两端；去掉 /1、/2 后 read 名相同，行序错乱会让比对器把不同片段拼在一起。',
        },
        {
          id: 'q101-1-3',
          question: 'fastp 中 -q 20 -u 40 的含义是？',
          options: [
            '只保留 Q≥40 的碱基，允许 20% 低质量',
            '单个碱基 Q<20 记为不合格；一条 read 不合格碱基超过 40% 则整条丢弃',
            '长度少于 20 bp 且 GC 高于 40% 的 read 丢弃',
            'Q20 以上统计，Q40 以上写报告',
          ],
          answerIndex: 1,
          explanation: '-q 是“不合格碱基”阈值，-u 是每条 read 允许的不合格碱基比例上限；两者共同控制修剪强度。',
        },
      ],
    },
    2: {
      labType: 'fai',
      quizzes: [
        {
          id: 'q101-2-1',
          question: '.fai 索引第 3 列与第 4 列分别表示什么？',
          options: [
            '序列长度与 GC 含量',
            '首个碱基的文件字节偏移与每行碱基数',
            '染色体名与测序深度',
            '起始坐标与终止坐标',
          ],
          answerIndex: 1,
          explanation: '.fai 五列依次是：序列名、长度、首碱基字节偏移、每行碱基数(linebases)、每行字节数(linewidth)。',
        },
        {
          id: 'q101-2-2',
          question: 'samtools faidx 抽取 chr1:1000-2000 得到多少碱基（1-based 闭区间）？',
          options: ['999', '1000', '1001', '2000'],
          answerIndex: 2,
          explanation: '1-based 闭区间长度 = end − start + 1 = 2000 − 1000 + 1 = 1001 bp。',
        },
        {
          id: 'q101-2-3',
          question: '修改参考 FASTA 后为什么必须重建 .fai？',
          options: [
            '因为 .fai 会随 FASTA 自动更新',
            '因为字节偏移与行长已改变，旧索引会读到错位序列',
            '因为 samtools 只能读一次索引',
            '因为 .fai 存着碱基质量值',
          ],
          answerIndex: 1,
          explanation: '.fai 记录的是文件级字节偏移；FASTA 内容或折行变化后偏移失效，不重建会抽取错误片段。',
        },
      ],
    },
    3: {
      labType: 'fastp',
      quizzes: [
        {
          id: 'q101-3-1',
          question: 'RNA-seq 实验设计通常要求每组至少 3 个生物学重复，主要为了？',
          options: [
            '让总 reads 数看起来更多',
            '估计组内生物学变异，支撑负二项模型的离散度估计',
            '避免建库失败',
            '提高 GC 含量',
          ],
          answerIndex: 1,
          explanation: '没有生物学重复就无法区分“处理效应”与“个体差异”，DESeq2/edgeR 的离散度收缩也依赖重复。',
        },
        {
          id: 'q101-3-2',
          question: '为什么每个原始数据文件建议保存 sha256sum 与命令记录？',
          options: [
            '让文件更大',
            '确保结果可追溯、可复现，排查版本与污染问题',
            '替代质控报告',
            '满足 samtools 要求',
          ],
          answerIndex: 1,
          explanation: '可复现性要求固定输入、软件版本与参数；校验和能证明原始数据未被意外改写。',
        },
      ],
    },
  },
  'BIO-RNASEQ-201': {
    1: {
      labType: 'cigar',
      quizzes: [
        {
          id: 'q201-1-1',
          question: '剪接比对 CIGAR 中的字母 N 表示什么？',
          options: ['模糊碱基', 'Read 跨越参考基因组上的内含子（跳过区域）', '软剪切', '碱基插入'],
          answerIndex: 1,
          explanation: 'HISAT2/STAR/minimap2 splice 用 N 表示 skipped region，即成熟 mRNA read 跨越的基因组内含子。',
        },
        {
          id: 'q201-1-2',
          question: 'samtools view -F 260 过滤掉了哪些记录？',
          options: [
            '仅未比对 read',
            '未比对(4)与次级比对(256)',
            '所有重复 read',
            '所有 MAPQ=0 的 read',
          ],
          answerIndex: 1,
          explanation: 'FLAG 按位组合：260 = 4（unmapped）+ 256（secondary），-F 表示排除这两类，只留下主比对且已比对的记录。',
        },
        {
          id: 'q201-1-3',
          question: '同物种常规 RNA-seq 比对率偏低时，最先应排查？',
          options: [
            '直接调低 Q 阈值',
            '参考基因组版本/染色体命名与 reads 是否一致、接头残留与 rRNA 污染',
            '把所有 reads 重新随机排序',
            '改用 UPGMA 建树',
          ],
          answerIndex: 1,
          explanation: '版本与命名不一致（chr1 vs 1）、接头未修剪、rRNA 比例高是最常见的比对率下降原因，应先看 fastp/idxstats。',
        },
      ],
    },
    2: {
      labType: 'deseq2',
      quizzes: [
        {
          id: 'q201-2-1',
          question: 'DESeq2 差异表达分析的输入矩阵必须是？',
          options: ['TPM 小数矩阵', 'FPKM 小数矩阵', '原始整数 Counts 矩阵', 'Log2 变换后的 Z-score'],
          answerIndex: 2,
          explanation: 'DESeq2 用负二项分布建模原始计数，并内置 Median-of-Ratios 组成偏倚校正；TPM/FPKM 会破坏计数模型假设。',
        },
        {
          id: 'q201-2-2',
          question: 'DESeq2 输出的 padj 与 pvalue 的关系是？',
          options: ['padj 总是小于 pvalue', 'padj 是多重检验校正后的值，通常 ≥ pvalue', '两者完全等价', 'padj 只用于质控'],
          answerIndex: 1,
          explanation: 'padj 为 BH-FDR 校正结果，控制全基因组假发现率；不应直接用 pvalue 筛选差异基因。',
        },
        {
          id: 'q201-2-3',
          question: '为何 DESeq2 要求设计公式中包含批次等协变量？',
          options: [
            '让运行更慢',
            '避免批次效应与处理效应混杂造成假阳性/假阴性',
            '增加 counts 数值',
            '替代生物学重复',
          ],
          answerIndex: 1,
          explanation: '若批次与处理组混杂，模型无法区分效应来源；应在设计公式中显式纳入已知批次。',
        },
      ],
    },
    3: {
      labType: 'ora',
      quizzes: [
        {
          id: 'q201-3-1',
          question: 'ORA（超几何检验）与 GSEA 的核心差别是？',
          options: [
            'ORA 不需要注释库，GSEA 需要',
            'ORA 依赖显著基因阈值，GSEA 用全基因排序捕捉协同微调',
            '两者数学上完全等价',
            'GSEA 只能用于单细胞',
          ],
          answerIndex: 1,
          explanation: 'ORA 丢弃未过阈值的基因；GSEA 用全基因排序计算富集分数，对微弱但同向变化的通路更敏感。',
        },
        {
          id: 'q201-3-2',
          question: '可复现的结果交付至少应包含哪些内容？',
          options: [
            '只给显著差异基因列表',
            '全量结果表 + 阈值/设计说明 + 脚本与软件版本 + 图与校验和',
            '只给截图',
            '只给原始 FASTQ',
          ],
          answerIndex: 1,
          explanation: '没有设计公式、过滤规则、阈值和版本信息，他人无法从原始数据复现同一张结果表。',
        },
      ],
    },
  },
};

export function getModulePractice(code: string, position: number): ModulePractice | null {
  if (code === 'SC-BEST-PRACTICES') return SCBP_PRACTICE[position] ?? null;
  return RNASEQ_PRACTICE[code]?.[position] ?? null;
}
