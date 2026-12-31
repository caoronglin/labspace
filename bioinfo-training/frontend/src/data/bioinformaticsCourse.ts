/**
 * Bioinformatics (3123214) — 西北农林科技大学 2026 秋季全英文生物信息学课程全套结构化数据。
 *
 * 完整收录第 1–8 章（共 746 页原版英文课件）的课程大纲、双语核心精讲、关键公式、
 * 对比矩阵、经典科研案例、随堂思考题、自测题库与 LabSpace 工作台联动入口。
 */

export interface CourseTextbook {
  role: 'required' | 'recommended';
  title: string;
  authors: string;
  editionAndPublisher: string;
  zhEdition?: string;
}

export interface ChapterSection {
  title: string;
  subtitle?: string;
  summary: string;
  keyPoints: string[];
}

export interface FormulaCard {
  name: string;
  expression: string;
  meaning: string;
}

export interface ComparisonTable {
  title: string;
  columns: string[];
  rows: string[][];
}

export interface CaseStudy {
  title: string;
  tag: string;
  detail: string;
}

export interface QuizQuestion {
  id: string;
  question: string;
  options: string[];
  answerIndex: number;
  explanation: string;
}

export interface CourseResourceLink {
  label: string;
  type: 'labspace' | 'external';
  target: string;
  note: string;
}

export interface CourseChapter {
  id: string;
  number: number;
  interactiveLabType?: number;
  code: string;
  titleEn: string;
  titleZh: string;
  pdfFileName: string;
  pdfUrl: string;
  slideCount: number;
  estimatedMinutes: number;
  tags: string[];
  overview: string;
  sections: ChapterSection[];
  formulas: FormulaCard[];
  tables: ComparisonTable[];
  caseStudies: CaseStudy[];
  reviewQuestions: string[];
  quizzes: QuizQuestion[];
  resources: CourseResourceLink[];
  copilotPrompt: string;
}

export interface BioinfoCourseMeta {
  id: string;
  code: string;
  titleEn: string;
  titleZh: string;
  institution: string;
  term: string;
  instructor: string;
  instructorEmail: string;
  office: string;
  officeHours: string;
  schedule: string;
  onlinePlatform: { name: string; url: string };
  totalSlides: number;
  unitLabel?: string;
  slideUnitLabel?: string;
  syllabusTitle?: string;
  searchPlaceholder?: string;
  grading: {
    regularTotal: number;
    finalTotal: number;
    breakdown: { label: string; weight: number }[];
    note: string;
  };
  textbooks: CourseTextbook[];
  chapters: CourseChapter[];
}

export const BIOINFORMATICS_3123214: BioinfoCourseMeta = {
  id: 'bioinformatics-3123214',
  code: '3123214',
  titleEn: 'Bioinformatics',
  titleZh: '生物信息学（3123214）',
  institution: '西北农林科技大学 · NWAFU',
  term: '2026 秋季学期（Week 1–13）',
  instructor: '庞红侠',
  instructorEmail: 'phx@nwsuaf.edu.cn',
  office: '理科楼 E529',
  officeHours: '周二 16:30（Tue. 16:30）',
  schedule: '第 1–13 周 · 周一 5–6 节（9304） / 周五 7–8 节（9304）',
  onlinePlatform: {
    name: '课堂派（Ketangpai）',
    url: 'https://www.ketangpai.com/',
  },
  totalSlides: 746,
  grading: {
    regularTotal: 40,
    finalTotal: 60,
    breakdown: [
      { label: '平时课堂提问 Questions', weight: 30 },
      { label: '平时作业 Assignment', weight: 10 },
      { label: '阶段测验 Quizzes', weight: 30 },
      { label: '期末考试 Final', weight: 30 },
    ],
    note: '成绩构成参考首课大纲（Not final yet）',
  },
  textbooks: [
    {
      role: 'required',
      title: 'Bioinformatics and Functional Genomics',
      authors: 'Jonathan Pevsner',
      editionAndPublisher: '3rd Edition, Wiley-Blackwell, 2015',
      zhEdition: '《生物信息学与功能基因组学（原著第三版）》，田卫东、赵兴明主译',
    },
    {
      role: 'recommended',
      title: 'Understanding Bioinformatics',
      authors: 'Marketa Zvelebil & Jeremy O. Baum',
      editionAndPublisher: 'Garland Science, 2008',
      zhEdition: '《理解生物信息学》',
    },
    {
      role: 'recommended',
      title: 'Bioinformatics: Sequence and Genome Analysis',
      authors: 'David W. Mount',
      editionAndPublisher: '2nd Edition, Cold Spring Harbor Laboratory Press, 2006',
      zhEdition: '《生物信息学：序列与基因组分析》',
    },
  ],
  chapters: [
    {
      id: 'ch01',
      number: 1,
      code: 'Chapter 01',
      titleEn: 'Introduction to Bioinformatics & NCBI',
      titleZh: '生物信息学导论与 NCBI 数据库检索',
      pdfFileName: '01 Bioinformatics (3123214).pdf',
      pdfUrl: '/apps/bioinfo/legacy-courses/bioinformatics-3123214/ch01-intro.pdf',
      slideCount: 74,
      estimatedMinutes: 55,
      tags: ['导论', '多组学', '诺奖案例', 'NCBI', 'RefSeq', 'GenBank', 'FASTA', 'Entrez'],
      overview:
        '建立生物信息学跨学科框架（生物学 × 计算机 × 统计学），回顾从蛋白测序、人类基因组计划到 T2T 完整基因组与 AI 时代的演进历程，并通过三项诺贝尔奖级里程碑理解计算生物学价值，系统掌握 NCBI 核心库、RefSeq 编号规范、GenBank/FASTA 格式与 Entrez 布尔检索语法。',
      sections: [
        {
          title: '1. 什么是生物信息学与学科演进',
          subtitle: 'Interdisciplinary Roots & Sequencing Cost Collapse',
          summary:
            '面对人类 3.1×10⁹ bp 基因组变异定位、未知蛋白三维结构预测与 1 克土壤宏基因组解析等纯湿实验难以独自完成的挑战，生物信息学成为生命科学核心引擎。',
          keyPoints: [
            '发展脉络：1950s 蛋白测序（PIR、PAM、Needleman–Wunsch）→ 1970s DNA 测序（GenBank/EMBL/DDBJ、BLAST、HMMER、CASP）→ 1990–2003 人类基因组计划（2001 草图 ~90%、2003 99% 常染色质、2022 T2T 无间隙完整图谱）。',
            '测序成本从 HGP 的 27 亿美元降至 2017 年约 1,000 美元，下降速度远超摩尔定律；公共基因组数据库中原核生物数量居首（GOLD 统计超 20.9 万）。',
            '多组学中心法则视角：Genome（DNA）→ Transcriptome（mRNA + tRNA/rRNA/Small RNA/lncRNA/circRNA）→ Proteome → Metabolome → Phenotype。',
            'AI 时代学习法则：能把方法讲给同伴听（Teach）、不仅问怎么用更问为什么（Ask Why）、手绘算法流程（Sketch）、动手跑工具（Run Tools）。',
          ],
        },
        {
          title: '2. NCBI 数据库生态与 RefSeq 体系',
          subtitle: 'NCBI Core Databases & Reference Sequence Project',
          summary:
            'NCBI 汇聚 PubMed（3,600 万+文献）、GenBank、BLAST、Gene、Protein、Genome、Taxonomy、GEO、SRA、OMIM、CDD 与 RefSeq 等核心生命科学基础设施。',
          keyPoints: [
            'GenBank 为提交者驱动的原始档案库，存在冗余与注释标准不一；RefSeq 则是非冗余（Non-redundant）、核酸-蛋白严格关联且持续人工/流水线审编的参考序列库。',
            '牢记 RefSeq 前缀区分“人工审编（Curated）”与“自动预测（Predicted）”：NM_/NR_/NP_/NC_/NG_ 对比 XM_/XR_/XP_/WP_。',
            '序列文件一律采用纯文本 ASCII（禁用 Word 富文本），GenBank 记录完整注释与文献，FASTA 以 > 注释行 + 序列行服务各类分析程序。',
          ],
        },
        {
          title: '3. GenBank 结构与 Entrez 精准检索',
          subtitle: 'GenBank Anatomy & Boolean Entrez Queries',
          summary:
            '理解 GenBank 三大区块（Header / FEATURES / ORIGIN）和 12 个物种分区代码（PRI、ROD、PLN、BCT 等），利用限定符与布尔运算符构建高精度 Entrez 检索式。',
          keyPoints: [
            'Header 包含 LOCUS、DEFINITION、ACCESSION、VERSION、KEYWORDS（含 MANE 临床精选转录本）、SOURCE/ORGANISM、REFERENCE；FEATURES 标明 source、gene、exon、CDS 与 regulatory 坐标。',
            'ORIGIN 区按每块 10 个碱基、每行 6 块（60 bp）排版，并以 // 结束。',
            'Entrez 语法：Term[qualifier] 配合全大写 AND / OR / NOT，典型示例："Homo sapiens"[Organism] AND myoglobin[title] AND refseq[filter]。',
          ],
        },
      ],
      formulas: [
        {
          name: '人类基因组规模与单碱基搜索空间',
          expression: 'G_human ≈ 3.1 × 10⁹ bp；序列-结构鸿沟 ≈ 230,000 (PDB) / 250,000,000+ (UniProtKB) ≈ 0.09%',
          meaning: '说明纯实验手段无法覆盖海量序列空间，必须依赖高通量计算与深度学习建模。',
        },
        {
          name: 'Entrez 标准复合检索语法',
          expression: '"Species Name"[Organism] AND keyword[title] AND refseq[filter]',
          meaning: '通过字段限定符 [orgn]/[gene]/[title]/[filter] 与布尔逻辑显著减少检索噪音。',
        },
      ],
      tables: [
        {
          title: 'RefSeq 序列编号前缀速查表',
          columns: ['前缀', '分子类型', '审编状态', '典型用途'],
          rows: [
            ['NM_ / NR_', 'mRNA / 非编码 RNA', '人工审编（Curated）', '标准转录本与 lncRNA/miRNA 参考'],
            ['NP_', '蛋白质序列', '人工审编（Curated）', '与 NM_ 严格对应的标准蛋白参考'],
            ['NC_', '完整基因组 / 染色体 / 质粒', '人工审编（Curated）', '参考基因组组装与线粒体/叶绿体基因组'],
            ['NG_', '基因组功能区域', '人工审编（Curated）', '基因座、假基因或基因簇参考区段'],
            ['XM_ / XR_ / XP_', '真核预测 mRNA / ncRNA / 蛋白', '自动预测（Predicted）', '真核基因组注释流水线（Gnomon）产物'],
            ['WP_', '原核非冗余蛋白', '跨菌株汇总', '细菌/古菌跨基因组共享蛋白序列'],
          ],
        },
        {
          title: 'GenBank 格式 vs FASTA 格式对比',
          columns: ['对比维度', 'GenBank (.gb / .gbk)', 'FASTA (.fa / .fasta / .fna / .faa)'],
          rows: [
            ['结构组成', 'Header + COMMENT + FEATURES + ORIGIN ... //', '单行描述头（>ID 描述）+ 折行序列文本'],
            ['注释丰富度', '极高（含基因坐标、CDS、文献、分类学）', '极简（仅包含头部简短标识）'],
            ['典型适用场景', '归档审阅、基因结构解析、载体图谱', 'BLAST、比对、建树与绝大多数生信软件输入'],
          ],
        },
      ],
      caseStudies: [
        {
          title: '2022 诺贝尔生理学或医学奖：古 DNA 与灭绝古人类基因组',
          tag: 'Svante Pääbo',
          detail:
            '克服 >99% 微生物污染、胞嘧啶脱氨损伤（C→U→T）及 <50 bp 高度碎片化难题，完成尼安德特人（2010）与丹尼索瓦人（2012）基因组测序；揭示现代欧亚人群携带 1–4% 尼安德特人、大洋洲人群携带 1–6% 丹尼索瓦人基因渗入，以及藏族高原适应基因 EPAS1、TLR 免疫基因簇、SLC16A11 与新冠重症相关 LZTFL1。',
        },
        {
          title: '2023 诺贝尔生理学或医学奖：COVID-19 mRNA 疫苗极速设计',
          tag: 'Karikó & Weissman',
          detail:
            '2020-01-11 病毒基因组公开，仅 2 天后（01-13）完成 mRNA-1273 序列设计，65 天进入人体首剂注射；依托 5′ 帽与 poly(A) 尾、N1-甲基假尿苷（m1Ψ）修饰降低免疫原性、密码子优化、UTR 工程化及 LNP 递送。',
        },
        {
          title: '2024 诺贝尔化学奖：AlphaFold2 与蛋白质从头设计',
          tag: 'Baker / Hassabis / Jumper',
          detail:
            'AlphaFold2 在 CASP14（2020）达到 GDT_TS > 90 原子级精度，核心由 48 层 Evoformer + 8 层 Structure Module + 3 轮 Recycling 组成；David Baker 团队则开创了 TOP7 等从头蛋白设计（De Novo Design）范式。',
        },
      ],
      reviewQuestions: [
        'What is bioinformatics, and why can biology alone not solve modern genome-scale problems?',
        'What is NCBI, and which core databases serve sequences, literature, expression, and raw reads?',
        'How is RefSeq different from GenBank? Distinguish NM_/NP_/NC_ from XM_/XP_/WP_.',
        'What information is stored inside a GenBank record (Header, FEATURES, ORIGIN)?',
        'Why is FASTA preferred as the input format for downstream bioinformatics tools?',
        'How do you construct and refine a precise Entrez text query using qualifiers and Boolean operators?',
      ],
      quizzes: [
        {
          id: 'ch01-q1',
          question: '以下哪组 RefSeq 编号前缀均代表经过人工审编（Curated）的参考序列？',
          options: [
            'XM_、XR_、XP_',
            'NM_、NP_、NC_',
            'WP_、XM_、NP_',
            'NR_、XP_、NG_',
          ],
          answerIndex: 1,
          explanation: 'NM_（mRNA）、NR_（ncRNA）、NP_（蛋白）、NC_（完整染色体/基因组）、NG_（基因组区段）均为人工审编序列；X 开头前缀为真核自动预测模型序列。',
        },
        {
          id: 'ch01-q2',
          question: '古 DNA 测序中造成末端高频 C→T 假突变的典型分子损伤机制是？',
          options: [
            'DNA 聚合酶滑链',
            '胞嘧啶脱氨（C → U → T）',
            '紫外线嘧啶二聚体交联',
            '鸟嘌呤甲基化断裂',
          ],
          answerIndex: 1,
          explanation: '古 DNA 单链悬垂末端易发生胞嘧啶脱氨变为尿嘧啶（U），测序扩增后读取为胸腺嘧啶（T），形成特征性的 C→T 损伤谱。',
        },
        {
          id: 'ch01-q3',
          question: '若要在 NCBI Nucleotide 中精准检索人类肌红蛋白的 RefSeq 参考记录，最规范的 Entrez 检索式是？',
          options: [
            'Homo sapiens + myoglobin + refseq',
            '"Homo sapiens"[Organism] AND myoglobin[title] AND refseq[filter]',
            'human OR myoglobin NOT genbank',
            'myoglobin[species] AND human[filter]',
          ],
          answerIndex: 1,
          explanation: 'Entrez 要求使用方括号限定字段（[Organism]、[title]、[filter]），多词物种名用双引号包裹，并用大写布尔词 AND 连接。',
        },
      ],
      resources: [
        { label: 'NCBI RefSeq 官方门户', type: 'external', target: 'https://www.ncbi.nlm.nih.gov/refseq/', note: '官方非冗余参考序列文档与检索入口' },
        { label: 'LabSpace 生信工具箱', type: 'labspace', target: '/bio-tools', note: '直接体验 FASTA 序列统计、格式转换与 ORF 分析' },
        { label: 'LabSpace 生信导航', type: 'labspace', target: '/bio-nav', note: '探索 212+ 开源生信数据库与分析工具' },
      ],
      copilotPrompt:
        '请作为《Bioinformatics (3123214)》第 1 章课程助教，系统梳理 NCBI GenBank 与 RefSeq 的区别、RefSeq 常见前缀含义，并给我 3 个实用的 Entrez 检索式练习题。',
    },
    {
      id: 'ch02',
      number: 2,
      code: 'Chapter 02',
      titleEn: 'Pairwise Sequence Alignment (PSA)',
      titleZh: '双序列比对、动态规划与打分矩阵',
      pdfFileName: '02 PSA.pdf',
      pdfUrl: '/apps/bioinfo/legacy-courses/bioinformatics-3123214/ch02-psa.pdf',
      slideCount: 103,
      estimatedMinutes: 70,
      tags: ['同源性', 'Needleman-Wunsch', 'Smith-Waterman', 'PAM', 'BLOSUM62', '仿射空位', 'EVD'],
      overview:
        '厘清同源（Homology，二元属性）与趋同（Homoplasy）、直系/并系/异同源关系；彻底掌握全局比对（Needleman–Wunsch）与局部比对（Smith–Waterman）动态规划三步法，理解 PAM 与 BLOSUM 替代矩阵构建逻辑及编号相反规律、仿射空位罚分与极值分布（Gumbel EVD）显著性评估。',
      sections: [
        {
          title: '1. 同源性概念与进化关系辨析',
          subtitle: 'Homology vs Homoplasy · Orthologs, Paralogs & Xenologs',
          summary:
            '同源性指拥有共同祖先（分歧进化），是“是/否”的二元定性结论，绝不可说“70% 同源”；定量描述必须使用序列一致性（Identity）或相似性（Similarity）。',
          keyPoints: [
            'Homoplasy / Analogy（趋同进化）：无共同祖先但功能/形态相似，如蝙蝠/鸟/蜜蜂翅膀、瓶子草科与猪笼草科捕虫笼、胰蛋白酶与枯草杆菌蛋白酶的 His-Ser-Asp 催化三联体。',
            'Orthologs（直系同源）：由物种分化（Speciation）产生，通常保留相同功能；Paralogs（并系同源）：由基因复制（Duplication）产生，易发生功能分化或假基因化（如人 16/11 号染色体 α/β 珠蛋白基因簇）；Xenologs（异同源）：由水平基因转移（HGT）引入。',
            'DNA vs 蛋白比对：随机匹配概率 1/4 vs 1/20，且遗传密码存在简并性（64 密码子 → 20 氨基酸 + 3 终止），编码区 DNA 应优先翻译为蛋白再比对以防空位撕裂密码子。',
          ],
        },
        {
          title: '2. 动态规划算法：Needleman–Wunsch 与 Smith–Waterman',
          subtitle: 'Initialization → Matrix Fill → Traceback',
          summary:
            '基于 Richard Bellman 动态规划思想，在 (M+1)×(N+1) 矩阵中通过子问题最优解回溯全局或局部最优比对。',
          keyPoints: [
            'Needleman–Wunsch（1970，全局比对）：首行首列按空位罚分累加初始化，递推取左上/上/左最大值，最优分在右下角，回溯至 [0,0]；适合长度相近、全长同源的序列。',
            'Smith–Waterman（1981，局部比对）：首行首列初始化为 0，递推增加 0 选项（负分归零重启），从全矩阵最高分单元出发回溯至 0 停止；适合发掘保守结构域或长短悬殊序列。',
            '课堂手算例题：GAATTCAGTTA（M=11）与 GGATCGA（N=7），参数 match +5、mismatch -3、gap -4 → 全局最优分 11，局部最优分 14（存在 4 条等价最优局部比对路径）。',
          ],
        },
        {
          title: '3. 替代矩阵（PAM / BLOSUM）、空位罚分与统计显著性',
          subtitle: 'Scoring Matrices, Affine Gap Penalty & Gumbel EVD',
          summary:
            '合理打分矩阵体现进化替换频率与理化性质保守性，仿射空位罚分鼓励连续生物学插入缺失，Gumbel 极值分布判定比对是否显著优于随机。',
          keyPoints: [
            'PAM（Margaret Dayhoff, 1978）：基于 71 个高一致（>85%）蛋白家族的 1,572 次突变构建；PAM1 表示每 100 位点发生 1 次替换，经马尔可夫乘方 (PAM1)^N 外推至 PAM250；编号越小越近缘（PAM30 近、PAM250 远）。',
            'BLOSUM（Henikoff & Henikoff, 1992）：直接统计 2,000+ 无空位保守模块（BLOCKS），按聚类阈值降权冗余序列；BLOSUM62 最常用；编号越大越近缘（BLOSUM80/90 近、BLOSUM45 远，与 PAM 方向恰好相反）。',
            '统计显著性与经验三区：经序列打乱（Shuffling，保持长度与组成）服从右偏 Gumbel 极值分布（EVD）；经验分区分为安全区（Safe zone）、暮光区（Twilight zone，~20–35%）与午夜区（Midnight zone，<20%）。',
          ],
        },
      ],
      formulas: [
        {
          name: 'Needleman–Wunsch（全局）与 Smith–Waterman（局部）递推式',
          expression: 'NW: S[i,j] = max(S[i-1,j-1]+s(a_i,b_j), S[i-1,j]-g, S[i,j-1]-g)  |  SW: 额外与 0 取 max',
          meaning: '时间与空间复杂度均为 O(MN)；局部比对通过下界截断 0 实现高分保守片段自动重启。',
        },
        {
          name: '线性空位罚分 vs 仿射空位罚分（Affine Gap Penalty）',
          expression: '线性: w_x = g·x   |   仿射: W_x = g + e·x  （如 BLOSUM62 常用 g=7, e=1）',
          meaning: '高开启罚分 g 抑制零散空位，低延伸罚分 e 允许连续 indel，更符合生物学机制。',
        },
        {
          name: 'BLOSUM / PAM 对数几率打分（Log-Odds Score）',
          expression: 's_ij = log₂(q_ij / e_ij)  （PAM 对称化: S_ab = (LOD_{a→b} + LOD_{b→a}) / 2）',
          meaning: '观测替换频率 q_ij 高于随机期望 e_ij 时得正分，反之为负分。',
        },
      ],
      tables: [
        {
          title: 'PAM 矩阵 vs BLOSUM 矩阵核心对比（必考）',
          columns: ['对比项', 'PAM（Dayhoff, 1978）', 'BLOSUM（Henikoff, 1992）'],
          rows: [
            ['构建依据', '全局比对、高一致（>85%）近缘家族进化模型', '无空位局部保守模块（BLOCKS）直接统计'],
            ['外推方式', '由 PAM1 经马尔可夫链乘方 (PAM1)^N 外推', '各矩阵由不同聚类阈值直接独立统计，无外推'],
            ['编号与进化距离', '数字越大 → 亲缘越远（PAM30 近，PAM250 远）', '数字越大 → 亲缘越近（BLOSUM80 近，BLOSUM45 远）'],
            ['典型默认选择', 'PAM250（远缘）/ PAM30（短近缘）', 'BLOSUM62（通用默认，约对应 PAM160）'],
          ],
        },
        {
          title: '全局比对（Global）vs 局部比对（Local）',
          columns: ['特征', 'Needleman–Wunsch（全局）', 'Smith–Waterman（局部）'],
          rows: [
            ['矩阵初始化', '首行首列按 -g, -2g, ... 递减', '首行首列全部填 0'],
            ['递推下界', '可为负数', '截断为 ≥ 0'],
            ['最优解位置与回溯', '右下角出发，回溯至左上角 [0,0]', '全矩阵最大值出发，遇 0 终止'],
            ['适用场景', '全长同源、长度相近序列', '局部保守结构域、长短悬殊或含重组序列'],
          ],
        },
      ],
      caseStudies: [
        {
          title: '蛋白理化分组与 EMBOSS 比对符号规范',
          tag: 'Similarity vs Identity',
          detail:
            'DNA 比对中 Identity = Similarity；蛋白质中则按脂肪族（I/L/V/M/P）、芳香族（F/W/Y）、正电荷（R/K/H）、负电荷（D/E）、小侧链（G/A/S/T/C）与酰胺（N/Q）评估相似性。EMBOSS 符号中 "|" 表完全一致，":" 表强相似，"." 表弱相似。',
        },
        {
          title: '趋同进化经典分子实例：胰蛋白酶 vs 枯草杆菌蛋白酶',
          tag: 'Convergent Evolution',
          detail:
            'Trypsin 与 Subtilisin 在整体三维折叠和一级序列上完全无同源关系，却独立演化出几乎一致的 His-Ser-Asp 催化三联体活性中心，警示不能仅凭功能相似推断同源。',
        },
      ],
      reviewQuestions: [
        'Why is homology a binary (yes/no) statement rather than a percentage, and how do orthologs, paralogs, and xenologs differ?',
        'Why should protein-coding DNA sequences generally be translated into amino acids before alignment?',
        'Walk through Initialization, Matrix Fill, and Traceback for both Needleman–Wunsch and Smith–Waterman.',
        'Why do PAM and BLOSUM numbering directions run opposite to each other, and when do you pick BLOSUM62 vs BLOSUM45 vs BLOSUM80?',
        'Why is an affine gap penalty (g + e·x) biologically superior to a linear gap penalty?',
        'Why do random alignment scores follow a Gumbel Extreme Value Distribution rather than a normal distribution?',
      ],
      quizzes: [
        {
          id: 'ch02-q1',
          question: '比对两条亲缘关系较远（一致性约 20–30%）的蛋白质序列时，以下哪组矩阵搭配最合适？',
          options: [
            'PAM30 或 BLOSUM90',
            'PAM250 或 BLOSUM45',
            'PAM30 或 BLOSUM45',
            'PAM250 或 BLOSUM90',
          ],
          answerIndex: 1,
          explanation: 'PAM 编号越大越适合远缘（PAM250），BLOSUM 编号越小越适合远缘（BLOSUM45）；两者编号方向相反。',
        },
        {
          id: 'ch02-q2',
          question: '在 Smith–Waterman 局部比对动态规划中，回溯（Traceback）的起点和终点分别是？',
          options: [
            '起点为右下角单元，终点为 [0,0]',
            '起点为矩阵最大得分单元，终点为遇到得分 0 的单元',
            '起点为 [0,0]，终点为右下角单元',
            '起点为最后一行最大值，终点为第一列',
          ],
          answerIndex: 1,
          explanation: '局部比对在全矩阵中定位最高分单元格开始回溯，遇到 0 即停止，从而提取最高分局部保守片段。',
        },
        {
          id: 'ch02-q3',
          question: '关于同源性（Homology）与相似性（Similarity）的叙述，下列哪项是正确的？',
          options: [
            '两条序列一致性为 65%，因此它们具有 65% 的同源性',
            '由基因复制产生的同源基因称为直系同源（Orthologs）',
            '同源性是二元进化推论（同源或不同源），定量只能报告 Identity 或 Similarity',
            'DNA 比对中 Similarity 通常远高于 Identity',
          ],
          answerIndex: 2,
          explanation: '同源性不可量化；基因复制产生并系同源（Paralogs），物种分化产生直系同源（Orthologs）；DNA 序列 Identity 与 Similarity 等价。',
        },
        {
          id: 'ch02-q4',
          question: '使用课堂示例 GAATTCAGTTA 与 GGATCGA（+5 匹配、-3 错配、-4 线性空位），全局比对与局部比对的最优得分分别是？',
          options: ['全局 11，局部 14', '全局 14，局部 11', '全局 9，局部 15', '全局 12，局部 12'],
          answerIndex: 0,
          explanation: '可在下方“随堂演算”标签中直接运行动态规划引擎实时验证：全局 Needleman–Wunsch 最优分 = 11，局部 Smith–Waterman 最优分 = 14。',
        },
      ],
      resources: [
        { label: 'EMBOSS Pairwise Alignment', type: 'external', target: 'https://www.ebi.ac.uk/jdispatcher/psa', note: 'EBI 官方 Needle（全局）与 Water（局部）在线比对' },
        { label: 'LabSpace 生信工具箱', type: 'labspace', target: '/bio-tools', note: '进行序列翻译、双序列比对与理化性质计算' },
      ],
      copilotPrompt:
        '请结合《Bioinformatics (3123214)》第 2 章内容，用直观步骤演示 Needleman–Wunsch 与 Smith–Waterman 的差异，并帮我总结 PAM 与 BLOSUM 矩阵的考试易错点。',
    },
    {
      id: 'ch03',
      number: 3,
      code: 'Chapter 03',
      titleEn: 'Database Similarity Search: BLAST',
      titleZh: '数据库相似性搜索与 BLAST 算法体系',
      pdfFileName: '03.BLAST.pdf',
      pdfUrl: '/apps/bioinfo/legacy-courses/bioinformatics-3123214/ch03-blast.pdf',
      slideCount: 70,
      estimatedMinutes: 55,
      tags: ['BLAST', '种子扩展', 'Two-Hit', 'Bit Score', 'E-value', 'PSI-BLAST', 'DELTA-BLAST'],
      overview:
        '剖析动态规划全库搜索的计算瓶颈，掌握 Altschul (1990/1997) 启发式 BLAST“建词表 → 扫描 → 双命中扩展”三阶段引擎、五大基础程序选型、Bit Score 与 E-value 统计模型，以及用于远缘同源发掘的 PSI-BLAST（PSSM 迭代）与 DELTA-BLAST（CDD 结构域先验）策略。',
      sections: [
        {
          title: '1. 灵敏度、特异性与 BLAST 启发式三步法',
          subtitle: 'List → Scan → Extend (Two-Hit HSP)',
          summary:
            '全库精确动态规划耗时不可接受，BLAST 以极小灵敏度折损换取数量级加速，核心围绕灵敏度（Sensitivity）与特异性（Specificity）的权衡。',
          keyPoints: [
            '混淆矩阵指标：Sensitivity = TP / (TP + FN)（少漏真同源），Specificity = TN / (FP + TN)（少报假阳性）。',
            'Step 1 List：将长为 L 的查询拆成 L−w+1 个重叠词；BLASTN 要求精确匹配（默认 w=11），BLASTP 基于 BLOSUM62 生成得分 ≥ T 的邻域词表（示意 w=3 共有 20³=8,000 候选三肽）。',
            'Step 2 & 3 Scan & Extend：1997 版引入双命中法（Two-Hit Method）——仅在同一对角线距离 A 内出现两个词命中时才双向延伸为 HSP，大幅削减无用扩展。',
            '参数权衡规律：提高词长 w、邻域阈值 T 或 HSP 得分阈值 S → 速度更快、特异性更高，但灵敏度下降。',
          ],
        },
        {
          title: '2. 五大基础 BLAST 程序与 Bit Score / E-value 统计',
          subtitle: 'Program Selection & Karlin–Altschul Statistics',
          summary:
            '正确选择查询与数据库翻译方向（1/2/6/36 种阅读框组合），区分依赖矩阵的原始分 S 与跨库可比的比特分 S′，并准确解读期望值 E-value。',
          keyPoints: [
            '原始分 S 不可跨替代矩阵直接比较；标准化比特分 S′ = (λS − ln K) / ln 2 消除矩阵参数差异，可直接横向对比。',
            'E-value 表示在大小为 m×n 的搜索空间中，纯粹随机出现得分 ≥ S 的期望命中数；E 越小越可信。',
            '短查询悖论：极短序列（如 20 bp 引物）即使 100% 匹配，E-value 仍可能偏大——因为短序列上限得分 S 极小，指数项 e^(−λS) 远大于线性因子 m 的缩小幅度。',
          ],
        },
        {
          title: '3. 高级 BLAST（PSI / DELTA）与实战调参策略',
          subtitle: 'PSSM Iteration, Profile Corruption & True Homolog Criteria',
          summary:
            '面对暮光区远缘蛋白，用位置特异性打分矩阵（PSSM）迭代放大保守位点信号，并综合多维证据判定真同源。',
          keyPoints: [
            'PSI-BLAST：首轮 BLASTP（w=3）→ 收录 E < 0.005 命中做多序列比对 → 构建 L×20 的 PSSM → 迭代重搜直至收敛；风险为“谱污染（Profile Corruption）”，需收紧 E 阈值、过滤低复杂度区并人工核查。',
            'DELTA-BLAST：先经 RPS-BLAST 检索保守结构域库（CDD）直接构建 PSSM，单轮即可获得接近 PSI-BLAST 多轮的高灵敏度。',
            '真同源综合判据：除低 E-value 外，还须看比对覆盖度（Query Coverage）、双向最佳命中（RBH）、功能/三维结构及基因组共线性（Synteny）。替代工具：FASTA、BLAT、HMMER。',
          ],
        },
      ],
      formulas: [
        {
          name: '灵敏度（Sensitivity）与特异性（Specificity）',
          expression: 'Sensitivity = TP / (TP + FN)   |   Specificity = TN / (FP + TN)',
          meaning: '提高阈值降低假阳性（提特异性），但可能漏掉远缘真同源（降灵敏度）。',
        },
        {
          name: '标准化比特分（Bit Score）与期望值（E-value）',
          expression: "S' = (λS − ln K) / ln 2   |   E = K·m·n·e^(−λS) = m·n·2^(−S')",
          meaning: 'm 为有效查询长度，n 为有效数据库总长度；E-value 随数据库规模 n 线性增大，随 Bit Score 指数衰减。',
        },
        {
          name: 'PSI-BLAST 位置特异性打分矩阵（PSSM）',
          expression: 'S_ui = log(p_ui / f_i)',
          meaning: 'p_ui 为第 u 位观测氨基酸 i 的加权频率，f_i 为背景频率，精准刻画关键催化/结构位点保守性。',
        },
      ],
      tables: [
        {
          title: '五大基础 BLAST 程序选型矩阵',
          columns: ['程序', '查询序列', '目标数据库', '比较框数', '典型场景'],
          rows: [
            ['BLASTN', '核酸 (DNA)', '核酸 (DNA)', '2（正负链）', '基因组定位、近缘种核酸检索（megablast w=28 vs blastn w=11）'],
            ['BLASTP', '蛋白质', '蛋白质', '1', '蛋白功能注释、同源蛋白家族检索（远缘首选）'],
            ['BLASTX', '核酸（六框翻译）', '蛋白质', '6', '新测转录本/cDNA 寻找已知同源蛋白或发现移码'],
            ['TBLASTN', '蛋白质', '核酸（六框翻译）', '6', '用已知蛋白在未注释基因组/EST 库中挖掘新基因'],
            ['TBLASTX', '核酸（六框翻译）', '核酸（六框翻译）', '36', '远缘物种间未注释核酸编码区比对（计算开销最大）'],
          ],
        },
        {
          title: 'BLAST 检索结果过多 vs 过少的实战调参指南',
          columns: ['遇到的困境', '数据库与过滤策略', '算法参数与矩阵调整'],
          rows: [
            ['命中过多（噪音大）', '切取单一结构域查询；改用 RefSeq/Swiss-Prot；限定 Organism', '降低 E 阈值；增大词长 w；改用严格矩阵（BLOSUM90 / PAM30）'],
            ['命中过少（漏远缘）', '扩大至 nr 库；取消物种限制；蛋白序列替代核酸查询', '放宽 E 阈值；减小词长 w；改用宽松矩阵（BLOSUM45 / PAM250）；启用 PSI/DELTA-BLAST 或 HMMER'],
          ],
        },
      ],
      caseStudies: [
        {
          title: 'PSI-BLAST 跨家族发掘珠蛋白远缘同源体',
          tag: 'NP_000509 (β-globin)',
          detail:
            '以人类 β-珠蛋白（NP_000509）为起点：第 1 轮常规搜索主要检出 α/β 珠蛋白与细胞珠蛋白（Cytoglobin）；第 2 轮基于 PSSM 成功发掘序列一致性低于 25% 的肌红蛋白（Myoglobin）与神经珠蛋白（Neuroglobin）；第 3 轮趋于收敛。',
        },
      ],
      reviewQuestions: [
        'Explain the three phases of BLAST (List, Scan, Extend) and how the 1997 Two-Hit method accelerates extension.',
        'How do word size w, neighborhood threshold T, and HSP threshold S trade off speed, sensitivity, and specificity?',
        'When should you choose BLASTN, BLASTP, BLASTX, TBLASTN, or TBLASTX?',
        'Why is Bit Score comparable across different scoring matrices while raw score S is not?',
        'Why can a 100%-identical 18 bp query still produce a surprisingly large E-value?',
        'Compare PSI-BLAST and DELTA-BLAST, and explain how to prevent Profile Corruption.',
      ],
      quizzes: [
        {
          id: 'ch03-q1',
          question: '手里有一段新测得的植物未知转录本 DNA 序列，希望在蛋白数据库中查找其可能编码的功能同源蛋白，应选用？',
          options: ['BLASTN', 'BLASTP', 'BLASTX', 'TBLASTN'],
          answerIndex: 2,
          explanation: 'BLASTX 将查询核酸序列按六框翻译成蛋白质，再与蛋白质数据库比对，最适合鉴定未知转录本编码功能。',
        },
        {
          id: 'ch03-q2',
          question: '当增大 BLASTP 的词长 w 或邻域词阈值 T 时，检索表现会如何变化？',
          options: [
            '速度变慢，灵敏度升高',
            '速度变快，灵敏度降低，特异性升高',
            '速度变快，灵敏度与特异性同时升高',
            '对速度和灵敏度均无影响',
          ],
          answerIndex: 1,
          explanation: '增大 w 或 T 减少种子命中次数，显著加速搜索并降低假阳性（提特异性），但更容易漏掉远缘低一致同源序列（降灵敏度）。',
        },
        {
          id: 'ch03-q3',
          question: '若数据库有效长度 n 扩大为原来的 4 倍，而同一条比对的 Bit Score S′ 保持不变，其 E-value 将如何变化？',
          options: ['缩小为 1/4', '保持不变', '扩大为原来的 4 倍', '扩大为原来的 16 倍'],
          answerIndex: 2,
          explanation: '由 E = m·n·2^(−S′) 可知，E-value 与有效数据库长度 n 成正比，数据库扩大 4 倍则随机期望命中数变为 4 倍。',
        },
      ],
      resources: [
        { label: 'NCBI BLAST 官方在线平台', type: 'external', target: 'https://blast.ncbi.nlm.nih.gov/Blast.cgi', note: '在线运行 BLASTN/P/X、PSI-BLAST 与 DELTA-BLAST' },
        { label: 'LabSpace 生信导航', type: 'labspace', target: '/bio-nav', note: '查看 DIAMOND / MMseqs2 / HMMER 等高速同源检索工具' },
      ],
      copilotPrompt:
        '请结合《Bioinformatics (3123214)》第 3 章内容，帮我深入解释 BLAST 的 Two-Hit 机制、短序列查询为何 E-value 偏大，以及如何避免 PSI-BLAST 的 Profile Corruption。',
    },
    {
      id: 'ch04',
      number: 4,
      code: 'Chapter 04',
      titleEn: 'Multiple Sequence Alignment & Protein Families',
      titleZh: '多序列比对（MSA）、马尔可夫模型与 Profile HMM',
      pdfFileName: '04.MSA.pdf',
      pdfUrl: '/apps/bioinfo/legacy-courses/bioinformatics-3123214/ch04-msa.pdf',
      slideCount: 80,
      estimatedMinutes: 65,
      tags: ['MSA', 'Clustal', 'MAFFT', 'MUSCLE', 'PSSM', 'Markov Chain', 'CpG Island', 'Profile HMM', 'Pfam'],
      overview:
        '突破精确多维动态规划 O(m^N) 的维度灾难，掌握渐进式比对（ClustalW/Omega、T-Coffee、ProbCons）与迭代式比对（MAFFT、MUSCLE）核心思想；从 PSSM 伪计数过渡到马尔可夫链（CpG 岛识别）与隐马尔可夫模型（HMM / Profile HMM），理解 Pfam、InterPro 等蛋白结构域家族数据库引擎。',
      sections: [
        {
          title: '1. 多序列比对：渐进式 vs 一致性 vs 迭代式',
          subtitle: 'SP-Score, Progressive Freezing & Tree-Edge Refinement',
          summary:
            '同时比对 3 条以上同源序列可清晰凸显保守催化残基（如 W、C）、锌指 Motif 与跨膜螺旋；受限于精确 DP 的 O(m^N) 复杂度，主流采用启发式策略。',
          keyPoints: [
            '配对和打分（Sum-of-Pairs, SP-score）：对 MSA 每一列的所有两两组合得分求和。',
            '渐进式比对（Progressive，如 ClustalW/Omega）：两两距离（1 − identity）→ 构建指导树（NJ）→ 沿树渐进合并；速度快、可扩展，但存在致命缺陷“一旦引入空位永不修正（Once a gap, always a gap）”。',
            '一致性改进（T-Coffee 扩展成对文库、ProbCons Pair-HMM）与迭代式优化（MAFFT 结合快速傅里叶变换 FFT 与树边剖分；MUSCLE 三阶段：k-mer 初稿 → Kimura 改进树 → 树边迭代精修），用树边切分规避 2^(N−1)−1 组合爆炸。',
          ],
        },
        {
          title: '2. 序列轮廓（PSSM）与马尔可夫链（CpG 岛分类）',
          subtitle: 'Pseudocounts & Two-Chain Log-Odds Classifier',
          summary:
            '将 MSA 转化为概率轮廓矩阵（PSSM）以发掘家族成员，并用无记忆性状态转移矩阵识别哺乳动物启动子区的 CpG 岛。',
          keyPoints: [
            '伪计数（Pseudocounts）：解决小样本 MSA 中某氨基酸观测次数为 0 导致 log(0) 崩溃的问题，分为静态背景频率法与基于 BLOSUM 替代概率的动态伪计数法。',
            'CpG 岛生物学背景：全基因组 5-甲基胞嘧啶（5mC）自发脱氨致 C→T 使 CpG 二核苷酸严重匮乏，唯独管家基因启动子区保持非甲基化而富集 CpG。',
            'CpG 分类器：构建“岛内（+）”与“岛外（−）”两套 4×4 马尔可夫转移矩阵，合成对数几率矩阵 β_st = log₂(P_+ / P_−) 对任意窗口打分。',
          ],
        },
        {
          title: '3. 隐马尔可夫模型（HMM）与 Profile HMM（PHMM）',
          subtitle: 'Match / Insert / Delete States & Domain Databases',
          summary:
            '当状态序列不可直接观测（如基因组中自动扫描 CpG 岛边界，或跨物种识别含插入缺失的蛋白结构域）时，HMM 成为核心概率图模型。',
          keyPoints: [
            'HMM 五元组 (S, A, T, E, π)：隐藏状态集合、发射符号表、状态转移概率矩阵、发射概率矩阵与初始状态分布；赌场公平/灌铅骰子与 8 状态 CpG 扫描器（A+/C+/G+/T+ 与 A−/C−/G−/T−）保留二核苷酸转移信息。',
            'Profile HMM 三类状态：Match（M，保守列发射）、Insert（I，带自环处理不定长插入）、Delete（D，静默态不发射字符，允许跳过保守列）；因原始路径概率随序列长度衰减，统一使用含伪计数的 Log-Odds 评分。',
            '核心蛋白家族与结构域库：InterPro（综合门户）、Pfam（PHMM 核心）、CDD、SMART、PROSITE、PANTHER。',
          ],
        },
      ],
      formulas: [
        {
          name: '多维精确动态规划复杂度与组合切分数',
          expression: 'Exact DP: O(m^N)   |   迭代树边优化避免 2^(N−1) − 1 次穷举二分',
          meaning: '当 N > 4 时精确 DP 不可行，因此必须依赖渐进式或树边迭代启发算法。',
        },
        {
          name: 'CpG 岛马尔可夫对数几率打分',
          expression: 'S(x) = Σ log₂( P_+(x_i | x_{i-1}) / P_-(x_i | x_{i-1}) )',
          meaning: 'S(x) > 0 倾向判定为 CpG 岛，S(x) < 0 倾向非岛背景区域。',
        },
        {
          name: 'Profile HMM 伪计数概率估计（以 4 碱基为例）',
          expression: 'p = (n + 1/4) / (N + 1)   （20 氨基酸通用 Laplace/背景先验: (n_a + b·f_a) / (N + b)）',
          meaning: '避免零概率导致整条对齐路径对数似然变为 −∞。',
        },
      ],
      tables: [
        {
          title: '主流多序列比对算法与代表软件对比',
          columns: ['策略类型', '代表软件', '核心机制', '优势与局限'],
          rows: [
            ['渐进式（Progressive）', 'ClustalW / ClustalOmega', '两两距离 → NJ 指导树 → 逐步合并', '极快可扩展；早期错误固化（Once a gap, always a gap）'],
            ['一致性（Consistency）', 'T-Coffee / ProbCons', '扩展成对库 / Pair-HMM 传递一致性', '精度高；时间与内存开销大，适合中小规模'],
            ['迭代式（Iterative）', 'MAFFT / MUSCLE', 'FFT 加速 / 树边反复拆解重比对', '兼顾高精度与大样本吞吐，科研主力首选'],
          ],
        },
        {
          title: 'Profile HMM 三类核心状态对比（SH3 结构域示意）',
          columns: ['状态', '是否发射符号', '自环转移', '生物学含义'],
          rows: [
            ['Match (M_k)', '是（20 种氨基酸概率分布）', '无', '结构域第 k 个保守比对列'],
            ['Insert (I_k)', '是（通常近似背景频率）', '有（如 SH3 的 I6 自环 0.85）', '允许两个保守列间出现可变长度环区插入'],
            ['Delete (D_k)', '否（静默状态 Silent）', '无', '允许跳过第 k 个保守列（如 SH3 的 D1/D13）'],
          ],
        },
      ],
      caseStudies: [
        {
          title: 'SH3 蛋白结构域 Profile HMM 建模解剖',
          tag: '14 Match States',
          detail:
            '课件以 14 个 Match 状态的 SH3 结构域为例：在可变环区对应的 Insert 态 I6 具备高达 0.85 的自环概率以容纳长插入片段，同时通过静默 Delete 态 D1 与 D13 优雅跳过缺失端位点。',
        },
      ],
      reviewQuestions: [
        'Why is exact dynamic programming impractical for MSA, and how does Sum-of-Pairs (SP-score) evaluate a column?',
        'What is the "once a gap, always a gap" flaw in progressive alignment, and how do T-Coffee, MAFFT, and MUSCLE address it?',
        'Why are pseudocounts mandatory when building a PSSM or Profile HMM from a finite MSA?',
        'Explain the biological origin of CpG islands and how two 4×4 Markov chains classify a genomic window.',
        'List the 5 components of an HMM and explain why the CpG scanner needs 8 hidden states instead of 2.',
        'Describe Match, Insert, and Delete states in a Profile HMM and name major protein domain databases (Pfam, InterPro, CDD).',
      ],
      quizzes: [
        {
          id: 'ch04-q1',
          question: '渐进式多序列比对（如 ClustalW）最著名的算法局限是？',
          options: [
            '无法处理超过 4 条序列',
            '一旦在早期步骤引入空位或错配，后续步骤无法修正（Once a gap, always a gap）',
            '必须预先知道蛋白三维结构',
            '只能用于 DNA 序列不能用于蛋白质',
          ],
          answerIndex: 1,
          explanation: '渐进式比对沿指导树贪心合并，早期合并的组块被冻结，错误会一路向上传播；迭代法（MAFFT/MUSCLE）通过树边拆解重比对解决该问题。',
        },
        {
          id: 'ch04-q2',
          question: '在基因组 CpG 岛扫描隐马尔可夫模型（HMM）中，为什么设计为 8 个隐藏状态（A+/C+/G+/T+ 与 A−/C−/G−/T−）而非仅 2 个状态（+ 与 −）？',
          options: [
            '为了降低计算量',
            '因为 2 状态模型无法表达相邻碱基间的二核苷酸转移概率（如 C→G 富集）',
            '因为 DNA 有 8 种天然碱基',
            '为了强制每条序列长度是 8 的倍数',
          ],
          answerIndex: 1,
          explanation: 'CpG 岛的核心特征是二核苷酸条件转移概率 P(G|C) 显著高于非岛区；将每个碱基拆成 +/− 双态后，状态转移矩阵即可直接刻画二核苷酸依赖。',
        },
        {
          id: 'ch04-q3',
          question: '在 Profile HMM 架构中，哪一种状态属于“静默状态（Silent state）”，不发射任何氨基酸或碱基符号？',
          options: ['Match (M) 状态', 'Insert (I) 状态', 'Delete (D) 状态', 'Begin 之后的全部状态'],
          answerIndex: 2,
          explanation: 'Delete (D) 状态不发射字符，用于表达查询序列在某个保守位点发生了缺失。',
        },
      ],
      resources: [
        { label: 'InterPro / Pfam 蛋白结构域门户', type: 'external', target: 'https://www.ebi.ac.uk/interpro/', note: '基于 Profile HMM 检索蛋白家族与结构域' },
        { label: 'LabSpace 生信工具箱', type: 'labspace', target: '/bio-tools', note: '体验多序列比对与保守 Motif 分析' },
      ],
      copilotPrompt:
        '请结合《Bioinformatics (3123214)》第 4 章内容，对比 ClustalOmega、T-Coffee、MAFFT 与 MUSCLE 的算法差异，并通俗解释 Profile HMM 的 Match/Insert/Delete 状态如何工作。',
    },
    {
      id: 'ch05',
      number: 5,
      code: 'Chapter 05',
      titleEn: 'Phylogenetic Inference',
      titleZh: '分子系统发生分析与进化树构建',
      pdfFileName: 'Chapter 5.pdf',
      pdfUrl: '/apps/bioinfo/legacy-courses/bioinformatics-3123214/ch05-phylogenetics.pdf',
      slideCount: 141,
      estimatedMinutes: 85,
      tags: ['系统发育树', 'Newick', '分子钟', 'JC69', 'K2P', 'UPGMA', 'NJ', 'MP', 'ML', 'Bayesian', 'Bootstrap'],
      overview:
        '课程篇幅最长、体系最完备的核心章节（141 页）。系统阐释进化树拓扑、Newick 格式、树空间组合爆炸、分子钟假说、多重替换距离校正（JC69/K2P/HKY85/GTR+Γ），深入对比距离法（UPGMA/NJ）、最大简约法（MP）、最大似然法（ML）与贝叶斯推断（BI/MCMC）四大建树范式，以及外群定根与 Bootstrap 可靠性评估。',
      sections: [
        {
          title: '1. 系统发育树结构、Newick 格式与分子钟',
          subtitle: 'Cladogram vs Phylogram, Tree Space & Molecular Clock',
          summary:
            '掌握分类单元（OTU/Leaf）、内部节点、支长、支系（Clade）、有根/无根树与基因树/物种树差异，认识树搜索的组合爆炸本质。',
          keyPoints: [
            'Cladogram（分支图）仅反映拓扑亲缘关系；Phylogram（进化图）支长与进化替换量成正比。Newick 文本例：((A:2,(B:1,C:2):1):1,(D:1.2,E:2.5):2);。',
            '基因树 vs 物种树：物种树推断必须选取直系同源基因（Orthologs），混入并系同源（Paralogs）会扭曲物种分化关系。',
            '分子钟假说（Zuckerkandl & Pauling, 1962）：rate = distance / time；但不同蛋白进化速率差异高达 ~900 倍（纤维蛋白肽 9.0 vs 组蛋白 H4 0.010 /位点/十亿年）。',
          ],
        },
        {
          title: '2. 建树五步流程与核苷酸替代模型',
          subtitle: 'Sequence Selection → MSA → Substitution Model → Tree → Validation',
          summary:
            '高质量 MSA 是可靠建树的基石；由于平行替换、回复突变等多重命中（Multiple Hits），观测差异比例 p 会系统性低估真实进化距离，必须做模型校正。',
          keyPoints: [
            '标记选择：近缘物种用演化较快的 DNA/内含子/假基因；远缘物种用保守蛋白质或 16S/18S rRNA。',
            '核苷酸替代模型阶梯：JC69（1 参数，等频率等速率）→ K2P/K80（2 参数，区分转换 α 与颠换 β）→ F81（4 参数）→ HKY85（5 参数）→ GTR/REV（9 参数）；引入 Gamma 分布（α 参数）刻画位点间速率异质性。',
          ],
        },
        {
          title: '3. 四大建树方法与可靠性检验（Bootstrap / PP）',
          subtitle: 'Distance (UPGMA/NJ), MP, ML & Bayesian MCMC',
          summary:
            '理解各类方法的统计假设、计算复杂度与典型陷阱（长枝吸引 LBA、分子钟违背），掌握外群定根与非参数自展检验。',
          keyPoints: [
            '距离法：UPGMA 强假设严格分子钟、直接产出有根树，支系速率不等时易建错；Neighbor-Joining（NJ, Saitou & Nei 1987）通过最小化总支长 S_mn 建无根树，不依赖分子钟且极快。',
            '最大简约法（MP）：奥卡姆剃刀原则，仅依据信息位点（至少 2 种字符各出现 ≥2 次）寻找最少替换步数；启发式搜索采用 NNI/SPR/TBR，易受长枝吸引（Long Branch Attraction, LBA）误导。',
            '最大似然法（ML）与贝叶斯推断（BI）：ML 最大化所有内部节点状态的联合似然 ln L = Σ ln L_i；BI 结合先验与似然，经 MCMC 采样（剔除 Burn-in 预热期）输出支系后验概率（PP）。',
            '定根与检验：选择“早于内群分化但不过于远缘”的外群（Outgroup，如灵长类选啮齿类）定根；Bootstrap 有放回重抽样比对列，通常 ≥70% 视为具有可靠支持度。常用软件：MEGA、PhyML、IQ-TREE、PAUP、PHYLIP、MrBayes。',
          ],
        },
      ],
      formulas: [
        {
          name: '有根树与无根树拓扑数量（组合爆炸）',
          expression: '有根树 = (2n − 3)!!   |   无根树 = (2n − 5)!!   （n=20 时有根树高达 8.2 × 10²¹ 棵）',
          meaning: '当物种数 n > 10 时穷举搜索不可行，n > 20 时连分枝定界也失效，必须采用启发式拓扑重排（NNI/SPR/TBR）。',
        },
        {
          name: 'Jukes–Cantor (JC69) 与 Kimura 双参数 (K2P) 距离校正',
          expression: 'JC69: d = −(3/4)·ln(1 − 4p/3)   |   K2P: d = −(1/2)·ln(1 − 2p_ti − p_tv) − (1/4)·ln(1 − 2p_tv)',
          meaning: 'p 为观测差异比例，p_ti 与 p_tv 分别为转换与颠换比例；当差异较大时校正距离 d 显著大于观测值 p。',
        },
        {
          name: '贝叶斯系统发育后验分布（MCMC 采样目标）',
          expression: 'P(T, τ, θ | D) = [ P(T, τ, θ) · P(D | T, τ, θ) ] / P(D)',
          meaning: '通过马尔可夫链蒙特卡洛（MCMC）近似积分，直接给出每个分支的后验概率支持度。',
        },
      ],
      tables: [
        {
          title: '五大系统发育建树方法全景对比（核心考点）',
          columns: ['方法', '数据类型', '模型依赖', '计算速度', '核心优缺点与陷阱'],
          rows: [
            ['UPGMA', '距离矩阵', '弱（强假设分子钟）', '极快', '仅限等速率分子钟场景；支系速率不等时必然拓扑失真'],
            ['Neighbor-Joining (NJ)', '距离矩阵', '中（需距离校正）', '很快', '不要求分子钟，大数据集首选；压缩为距离矩阵会损失部分位点信息'],
            ['Maximum Parsimony (MP)', '离散字符（信息位点）', '无显式进化模型', '中等', '直观；易出现长枝吸引（LBA），且常产生多棵等价最优树'],
            ['Maximum Likelihood (ML)', '离散字符 + 替代模型', '强（JC/HKY/GTR+Γ）', '慢', '统计一致性强、抗 LBA 能力佳；结果依赖模型选择与算力'],
            ['Bayesian (BI / MCMC)', '离散字符 + 先验 + 模型', '强（显式先验与模型）', '较慢', '直接输出支系后验概率；需监控收敛并丢弃 Burn-in'],
          ],
        },
      ],
      caseStudies: [
        {
          title: '分子钟估算人类穿衣起源：头虱与体虱分化研究',
          tag: 'Kittler et al., Curr Biol 2003',
          detail:
            '基于 ND4、CYTB、EF-1α 与 RPII 四个位点，以 550 万年前人类与黑猩猩分化时间校准寄生虱分子钟，推断依赖衣物的体虱约在 72,000 ± 42,000 年前从头虱分化，为人类穿衣史提供分子证据。',
        },
        {
          title: '路易斯安那州 HIV-1 司法溯源与鳄鱼亲缘之谜',
          tag: 'Forensic & ML Phylogenetics',
          detail:
            'Metzker et al. (PNAS 2002) 利用 HIV-1 env/pol 基因系统发育树证实受害者毒株紧密嵌套于涉案供体单系支内；而分子最大似然树清晰揭示鳄鱼最近的亲戚是鸟类（主龙类 Archosaurs）而非外表相似的蜥蜴。',
        },
      ],
      reviewQuestions: [
        'Distinguish Cladogram vs Phylogram, Rooted vs Unrooted trees, and Gene Tree vs Species Tree.',
        'Calculate the number of rooted and unrooted bifurcating trees for n = 5 and n = 10 taxa.',
        'Why does raw p-distance underestimate evolutionary divergence, and how do JC69 and K2P correct for multiple hits?',
        'Why does UPGMA fail when evolutionary rates vary across lineages, whereas Neighbor-Joining succeeds?',
        'Define an informative site in Maximum Parsimony and explain Long Branch Attraction (LBA).',
        'How do Bootstrap support values (ML/NJ) and Posterior Probabilities (Bayesian MCMC) evaluate tree reliability?',
      ],
      quizzes: [
        {
          id: 'ch05-q1',
          question: '对于 n = 5 个分类单元，可能存在的无根二叉树和有根二叉树数量分别是？',
          options: ['无根 15，有根 105', '无根 3，有根 15', '无根 105，有根 945', '无根 15，有根 60'],
          answerIndex: 0,
          explanation: '无根树 = (2×5−5)!! = 5!! = 5×3×1 = 15；有根树 = (2×5−3)!! = 7!! = 7×5×3×1 = 105。',
        },
        {
          id: 'ch05-q2',
          question: '在构建物种系统发育树时，若某支系进化速率明显快于其他支系，以下哪种方法最容易产生错误拓扑？',
          options: [
            'Neighbor-Joining（配合 K2P 距离）',
            'UPGMA（假设严格分子钟）',
            '带 Gamma 分布的 GTR 最大似然法',
            '贝叶斯 MCMC 推断',
          ],
          answerIndex: 1,
          explanation: 'UPGMA 强假设恒定分子钟（所有叶节点到根等距），速率不均时会把短枝强行聚在一起导致严重拓扑错误。',
        },
        {
          id: 'ch05-q3',
          question: '最大简约法（MP）中，一个比对位点被称为“简约信息位点（Informative site）”的充分必要条件是？',
          options: [
            '所有物种在该位点碱基完全一致',
            '至少出现 2 种不同碱基，且每种至少在 2 个物种中出现',
            '该位点不存在空位',
            '该位点发生至少 1 次颠换',
          ],
          answerIndex: 1,
          explanation: '单一物种独有的变异（自裔性状）对任何树拓扑都贡献相同步数，唯有 ≥2 种字符各出现 ≥2 次才能区分不同拓扑优劣。',
        },
        {
          id: 'ch05-q4',
          question: '关于贝叶斯系统发育分析中的 Burn-in（预热丢弃期），其作用是？',
          options: [
            '过滤低质量测序 reads',
            '丢弃 MCMC 链尚未达到平稳后验分布前的初始随机游走样本',
            '去除序列中的高频重复元件',
            '强制进化树满足分子钟约束',
          ],
          answerIndex: 1,
          explanation: 'MCMC 从随机起点出发，前期采样受初始状态影响大，需丢弃 Burn-in 阶段后再统计稳态样本计算后验概率。',
        },
      ],
      resources: [
        { label: 'MEGA 系统发育分析套件', type: 'external', target: 'https://www.megasoftware.net/', note: '教学与科研经典的对齐与 NJ/MP/ML 建树工具' },
        { label: 'LabSpace 生信工具箱', type: 'labspace', target: '/bio-tools', note: '探索序列处理、多序列比对与系统发育树联动' },
      ],
      copilotPrompt:
        '请结合《Bioinformatics (3123214)》第 5 章内容，帮我系统对比 UPGMA、NJ、MP、ML 和贝叶斯建树的适用场景，并解释什么是长枝吸引（LBA）以及 Bootstrap ≥70% 的统计意义。',
    },
    {
      id: 'ch06',
      number: 6,
      code: 'Chapter 06',
      titleEn: 'Genome Data Analysis',
      titleZh: '三代测序技术、基因组组装与结构/功能注释',
      pdfFileName: '06 genome.pdf',
      pdfUrl: '/apps/bioinfo/legacy-courses/bioinformatics-3123214/ch06-genome.pdf',
      slideCount: 97,
      estimatedMinutes: 70,
      tags: ['Sanger', 'Illumina', 'PacBio HiFi', 'Nanopore', 'Phred', 'OLC', 'De Bruijn', 'N50', 'BUSCO', 'GO/KEGG'],
      overview:
        '贯穿全基因组测序项目全生命周期：从测序深度与 Lander–Waterman 覆盖度模型、一/二/三代测序化学原理、FASTQ 与 Phred 质量值质控，到有参比对与从头组装（OLC 哈密顿路径 vs De Bruijn 欧拉路径）、Hi-C 染色体挂载、N50/L50/BUSCO/QUAST 评估，直至重复屏蔽与结构/功能注释（GO/KEGG）。',
      sections: [
        {
          title: '1. 测序深度、三代测序原理与 FASTQ 质控',
          subtitle: 'Lander–Waterman Coverage, 1st/2nd/3rd Gen & Phred Quality',
          summary:
            '不同物种基因组跨度巨大（新冠 ~30 kb、人类 ~3.1 Gb、六倍体小麦 ~16 Gb），合理规划深度与测序平台组合（Hybrid Assembly）是项目成败前提。',
          keyPoints: [
            'Lander–Waterman 泊松模型：平均深度 c = LN/G，单碱基未被覆盖概率 e^(−c)，覆盖度 1 − e^(−c)（1×→63.2%、5×→99.3%、10×→99.995%；人类重测序标准通常 ≥30×）。',
            '样品与建库质控：Qubit 定量、A260/A280 ≈ 1.8–2.0、A260/A230 ≈ 2.0–2.2、胶电泳主带 >10 kb；加接头（Adapter）与样本条码（Index/Barcode）实现混池测序。',
            'FASTQ 4 行结构与 Phred 质量：Q = −10 log₁₀(p_e)，Phred+33 从 ASCII 33（"!"）起编；Q20=99%、Q30=99.9%、Q40=99.99%。质控工具：FastQC、MultiQC、NanoPlot、fastp、Trimmomatic、Porechop。',
          ],
        },
        {
          title: '2. 基因组组装（有参 vs 从头）与质量评估',
          subtitle: 'OLC vs De Bruijn Graph, Hi-C Scaffolding, N50/L50 & BUSCO',
          summary:
            '有参重测序（BWA/Bowtie2 → SAMtools/GATK）面向群体变异发掘（千人基因组、3000 份水稻）；从头组装经 Contigs → Scaffolds → Gap Filling 重建参考图谱。',
          keyPoints: [
            'OLC（Overlap–Layout–Consensus）：节点为完整 Read，寻哈密顿路径（NP-complete），适合长读长三代数据（Celera、Canu、Flye）。',
            'De Bruijn 图：将 Reads 切为 k-mer 节点，寻欧拉路径（柯尼斯堡七桥问题，线性时间可解），适合海量短读长二代数据（Velvet、SOAPdenovo、SPAdes）。',
            '架桥与挂载（Scaffolding）：Mate-pair、10X Linked-reads、Bionano 光学图谱与 Hi-C（3D-DNA、ALLHiC）将 Contigs 锚定至染色体级别。',
            '三维质评体系：连续性（N50 / L50，例总长 400：100+70+60 ≥ 200 → N50=60, L50=3）、完整性（BUSCO 单拷贝直系同源基因、reads 回贴率 >98%）、准确性（QUAST、双端错配率、k-mer 谱）。',
          ],
        },
        {
          title: '3. 基因组结构注释与功能注释流水线',
          subtitle: 'Repeat Masking, Ab Initio / Homology / Hybrid & GO/KEGG',
          summary:
            '基因组注释遵循“先屏蔽重复序列（人类约占 50%），再预测基因结构，最后赋予生物学功能”的标准流程。',
          keyPoints: [
            '结构注释三路径：先用 RepeatMasker/WindowMasker 屏蔽重复 → 从头预测 Ab initio（信号+内容传感器/HMM：GeneMark、Glimmer、SNAP、GenScan）+ 同源比对（Exonerate、BLAST、BLAT）+ 混合策略（AUGUSTUS、GeneWise）→ 综合整合器（MAKER、EVidenceModeler）。',
            '功能注释三支柱：同源注释（BLAST2GO、eggNOG-mapper）、结构域扫描（Pfam、CDD、InterProScan）、标准化本体与通路——Gene Ontology 三大分支（MF 分子功能 / CC 细胞组分 / BP 生物学过程，含 IEA/IBA/TAS 证据码）与 KEGG/Reactome 通路。',
            '官方自动化参考流水线：NCBI 真核注释引擎 Gnomon 与原核注释引擎 PGAP。',
          ],
        },
      ],
      formulas: [
        {
          name: '测序深度与 Lander–Waterman 覆盖度公式',
          expression: 'c = (L · N) / G   |   P(X = k) = e^(−c) · c^k / k!   |   Coverage = 1 − e^(−c)',
          meaning: 'L 为读长，N 为 reads 数，G 为基因组大小；即使 5× 测序仍存在约 0.7% 盲区，故真核从头组装常需 30–50×。',
        },
        {
          name: 'Phred 碱基质量值（FASTQ Phred+33）',
          expression: 'Q = −10 · log₁₀(p_error)   |   ASCII = Q + 33',
          meaning: 'Q20 对应错误率 1%（99% 准确），Q30 对应 0.1%（99.9% 准确），Q40 对应 0.01%（99.99% 准确）。',
        },
        {
          name: '组装连续性指标 N50 与 L50',
          expression: '按 Contig 长度降序累加至 ≥ 50% 总组装长度时，当前 Contig 长度为 N50，累计条数为 L50',
          meaning: 'N50 越大、L50 越小，说明组装碎片越少、连续性越高。',
        },
      ],
      tables: [
        {
          title: '第一、二、三代测序平台核心技术参数对比',
          columns: ['代数 / 平台', '核心原理', '典型读长', '原始准确度', '核心特点与场景'],
          rows: [
            ['一代 · Sanger (1977)', 'ddNTP 双脱氧链终止', '~800–1,000 bp', '99.9–99.99%', '金标准高精度；通量低，用于单基因/补洞验证'],
            ['二代 · Illumina', '可逆终止边合成边测序 (SBS)', '50–300 bp (SE/PE)', '99–99.9%', '超高通量（Gb–Tb）、单碱基成本最低，重测序/RNA-seq 主力'],
            ['二代 · 454 / Ion Torrent', '焦磷酸发光 / H⁺ pH 变化 (ISFET)', '100–700 bp', '~99%', '均存在同聚物（Homopolymer）长度误差；454 已停产'],
            ['三代 · PacBio SMRT', '零模波导 ZMW 单分子实时测序', 'CLR ≤100 kb / HiFi 15–25 kb', 'HiFi >99.9%', '无 PCR 偏倚、直接检测甲基化；HiFi 为 T2T 组装核心'],
            ['三代 · Oxford Nanopore', '纳米孔离子电流变化', '10–100 kb（最长 4 Mb）', '>99%', '超长读长跨越大重复区、便携（MinION）实时测序'],
          ],
        },
        {
          title: '从头组装两大核心图算法：OLC vs De Bruijn Graph',
          columns: ['维度', 'OLC（Overlap-Layout-Consensus）', 'De Bruijn Graph（德布鲁因图）'],
          rows: [
            ['图节点与边', '节点 = 完整 Read，边 = 序列重叠', '节点 = k-mer，边 = (k+1)-mer 重叠关系'],
            ['求解路径问题', '哈密顿路径（NP-complete）', '欧拉路径（线性时间高效可解）'],
            ['适用数据与软件', '长读长三代数据（Canu、Flye、Celera）', '海量短读长二代数据（SPAdes、Velvet、SOAPdenovo）'],
          ],
        },
      ],
      caseStudies: [
        {
          title: '全球大规模重测序与农业分子育种（MAS）',
          tag: 'Population Genomics',
          detail:
            '依托参考基因组比对与变异检测流水线，千人基因组计划、UK Biobank、1001 拟南芥、3000 份水稻与 1000 头牛计划极大加速了复杂性状挖掘与分子标记辅助选择（MAS）。',
        },
      ],
      reviewQuestions: [
        'Use the Lander–Waterman formula (1 − e^−c) to compute expected genome coverage at 1×, 5×, and 10× depth.',
        'Compare Sanger, Illumina SBS, PacBio HiFi, and Oxford Nanopore in read length, accuracy, PCR bias, and error modes.',
        'Decode a Phred+33 quality character and explain what Q20, Q30, and Q40 represent.',
        'Contrast OLC (Hamiltonian path) and De Bruijn Graph (Eulerian path) genome assembly algorithms.',
        'Given a set of contig lengths, compute N50 and L50, and explain how BUSCO and QUAST complement N50.',
        'Why must repeat masking be performed before ab initio gene prediction, and what are the three Gene Ontology branches?',
      ],
      quizzes: [
        {
          id: 'ch06-q1',
          question: '某一组装得到 8 条 Contig，长度分别为 100, 70, 60, 50, 40, 35, 25, 20 kb（总长 400 kb），其 N50 与 L50 分别是？',
          options: ['N50 = 50 kb, L50 = 4', 'N50 = 60 kb, L50 = 3', 'N50 = 70 kb, L50 = 2', 'N50 = 40 kb, L50 = 5'],
          answerIndex: 1,
          explanation: '总长 400 kb 的一半为 200 kb。降序累加：100 + 70 = 170 (<200)，再加第 3 条 60 得 230 (≥200)，故 N50 = 60 kb，L50 = 3。',
        },
        {
          id: 'ch06-q2',
          question: '在 FASTQ 文件中，Phred 质量分 Q30 对应的单碱基测序错误率是？',
          options: ['1%（0.01）', '0.1%（0.001）', '0.01%（0.0001）', '0.3%（0.003）'],
          answerIndex: 1,
          explanation: '由 Q = −10 log₁₀(p_e) 反解得 p_e = 10^(−30/10) = 0.001（0.1% 错误率，即 99.9% 准确度）。',
        },
        {
          id: 'ch06-q3',
          question: 'De Bruijn 图基因组组装算法将海量短读长组装转化为哪类经典图论问题，从而大幅提升计算效率？',
          options: [
            '寻找哈密顿路径（Hamiltonian path）',
            '寻找欧拉路径（Eulerian path）',
            '最小生成树（Minimum Spanning Tree）',
            '最大二分匹配',
          ],
          answerIndex: 1,
          explanation: 'OLC 对应 NP 难的哈密顿路径问题；De Bruijn 图将 Reads 拆为 k-mer 转化为线性时间可解的欧拉路径问题（柯尼斯堡七桥）。',
        },
        {
          id: 'ch06-q4',
          question: '基因组完整性评估工具 BUSCO 的核心评估依据是？',
          options: [
            '最长 Contig 的长度',
            '进化谱系中高度保守的单拷贝直系同源基因集合检出率',
            'GC 含量的分布方差',
            '重复序列所占百分比',
          ],
          answerIndex: 1,
          explanation: 'BUSCO 通过检测近缘谱系通用的单拷贝直系同源基因（Complete / Duplicated / Fragmented / Missing）量化基因组编码区完整性。',
        },
      ],
      resources: [
        { label: 'LabSpace 基因组浏览器', type: 'labspace', target: '/genome-browser', note: '上传 GFF3/GTF/BED/VCF 注释轨道并按基因位点交互查看' },
        { label: 'LabSpace 公共基因组库', type: 'labspace', target: '/genomes', note: '检索参考基因组资产与注释文件' },
      ],
      copilotPrompt:
        '请结合《Bioinformatics (3123214)》第 6 章内容，为我制定一套三代 PacBio HiFi + Hi-C 植物参考基因组从头组装、质评（N50/BUSCO/QUAST）及结构功能注释的标准分析方案。',
    },
    {
      id: 'ch07',
      number: 7,
      code: 'Chapter 07',
      titleEn: 'Genome-Wide Association Studies (GWAS)',
      titleZh: '全基因组关联分析（GWAS）、连锁不平衡与混合线性模型',
      pdfFileName: '07.gwas.pdf',
      pdfUrl: '/apps/bioinfo/legacy-courses/bioinformatics-3123214/ch07-gwas.pdf',
      slideCount: 84,
      estimatedMinutes: 65,
      tags: ['GWAS', 'SNP', 'LD', 'D\'/r²', 'PLINK QC', 'Imputation', 'PCA/Kinship', 'LMM', 'Bonferroni', 'Manhattan/QQ'],
      overview:
        '建立复杂数量性状的遗传解析框架：从变异谱与常见病-常见变异假说（CDCV）、连锁不平衡（LD：D、D′、r²）与标签 SNP 原理出发，系统掌握 GWAS 五步标准流程（群体与表型 → 分型/PLINK 质控/基因型填充 → 关联检验与群体分层/亲缘关系 LMM 校正 → 多重检验与曼哈顿/QQ 图诊断 → 遗传力缺失与 Post-GWAS 功能验证）。',
      sections: [
        {
          title: '1. 遗传变异谱、CDCV 假说与连锁不平衡（LD）',
          subtitle: 'Mendelian vs Polygenic Traits, Haplotypes & Tag SNPs',
          summary:
            '人类个体间 DNA 99.9% 相同，差异以 SNP（约 1/1 kb）为主。不同于单基因孟德尔病（如 HBB 镰刀型贫血、CFTR 囊性纤维化），复杂性状由大量微效常见变异（CDCV，MAF ≥ 0.01/0.05）共同塑造。',
          keyPoints: [
            '单倍型（Haplotype）与 HapMap 计划：利用单倍型区块内强连锁不平衡，仅需 ~50 万个 Tag SNPs 即可代理超过 1,000 万个全基因组 SNP（降低约 20 倍分型成本）。',
            '三大 LD 指标：D_AB 依赖等位基因频率；Lewontin D′ 归一至 [−1, 1] 适合刻画历史重组；Hill–Robertson r² ∈ [0, 1] 衡量两 SNP 互相预测能力，是筛选 Tag SNP 的核心依据。非洲群体历史更古老、LD 衰减更快，需要更多 Tag SNPs。',
            '首篇里程碑 GWAS：Klein et al. (Science 2005) 仅用 ~100 病例 / ~50 对照即发现年龄相关性黄斑变性（AMD）主效基因 CFH。应用涵盖多基因风险评分（PRS）、药物靶点重定位（如 HMGCR→普伐他汀、RANKL→地诺单抗）。',
          ],
        },
        {
          title: '2. GWAS 实施流程：质控、填充与混杂因素控制（LMM）',
          subtitle: 'PLINK QC, HMM Imputation, Population Stratification & Kinship',
          summary:
            '高质量表型与严格基因型质控是避免假阳性的第一道防线，而群体分层（Population Stratification）与隐性亲缘关系（Kinship）是 GWAS 膨胀的两大元凶。',
          keyPoints: [
            'PLINK 四大核心质控参数：--mind 0.05（个体缺失率）、--geno 0.05（位点缺失率）、--maf 0.01（次要等位基因频率）、--hwe 1e-6（哈温平衡检验）。',
            '基因型填充（Imputation）：基于参考单倍型面板，用隐马尔可夫模型（HMM）拼接镶嵌单倍型，把稀疏芯片（~0.1%）补全至高密度位点。',
            '关联检验：病例-对照用 χ² 检验（加性 Cochran–Armitage 趋势检验）、Fisher 精确检验或 Logistic 回归；数量性状用线性回归。',
            '混杂校正：群体分层用基因组控制 λ 与 PCA 主成分作为固定效应协变量 Q（Novembre et al. Nature 2008 证明欧洲基因主成分精准映射地理坐标）；亲缘关系（IBD/IBS）构建亲缘矩阵 K 作为随机效应 → 形成混合线性模型（LMM / MLM）。',
          ],
        },
        {
          title: '3. 多重检验校正、图形诊断与 Post-GWAS 验证',
          subtitle: 'Bonferroni 5×10⁻⁸, Manhattan/Q-Q Plots & Missing Heritability',
          summary:
            '同时检验百万级 SNP 必须严控族错误率，借曼哈顿图与 Q-Q 图诊断模型拟合度，并通过精细定位与功能实验跨越“关联≠因果”鸿沟。',
          keyPoints: [
            '多重检验：百万个 SNP 下 Bonferroni 显著性阈值 α_adj = 0.05 / 10⁶ = 5×10⁻⁸（即 −log₁₀P ≈ 7.3）；也可采用相对宽松的 FDR = FP / (FP + TP)。',
            'Q-Q 图三大诊断形态：紧贴对角线且末端急剧上扬 = 校正良好且存在真信号；早早整体偏离上扬（λ > 1）= 存在未校正的群体分层/亲缘膨胀；整体低于对角线（λ < 1）= 过度校正致效能损失。',
            '局限与后续：遗传力缺失（如人类身高遗传力 ~80%，Yengo et al. Nature 2022 汇集 12,111 个 SNP 仅解释 ~40%）；需经独立群体重复（Replication）、Meta-GWAS、Fine-mapping、eQTL 共定位与 CRISPR 验证因果突变。主力软件：PLINK、GCTA、TASSEL、EMMAX、GEMMA、REGENIE。',
          ],
        },
      ],
      formulas: [
        {
          name: '连锁不平衡（LD）三指标：D、D′ 与 r²',
          expression: 'D_AB = p_AB − p_A·p_B   |   D′ = D / D_max   |   r² = D_AB² / (p_A · p_a · p_B · p_b)',
          meaning: 'r² = 1 表示完全 LD，两 SNP 信息完全冗余；Tag SNP 筛选常设 r² ≥ 0.8。',
        },
        {
          name: '基因组膨胀因子 λ 与混合线性模型（LMM / MLM）',
          expression: 'λ = median(χ²_obs) / 0.4549   |   Y = α + β·SNP + γ·Q + u + ε,  u ~ N(0, σ_g²·K)',
          meaning: 'λ ≈ 1 表明无系统膨胀；Q（PCA/群体结构）为固定效应，K（Kinship/GRM）为随机效应。',
        },
        {
          name: '全基因组 Bonferroni 显著性阈值',
          expression: 'P(≥1 假阳性) = 1 − (1 − α)^m   |   α_GWAS = 0.05 / 10⁶ = 5 × 10⁻⁸  (−log₁₀P ≈ 7.30)',
          meaning: '控制 m 次独立检验的整体假阳性率不超过 5%。',
        },
      ],
      tables: [
        {
          title: '基因组主要遗传变异类型与分布频率',
          columns: ['变异类型', '尺度范围', '典型频率', '常用检测手段'],
          rows: [
            ['SNP（单核苷酸多态性）', '1 bp', '~1 / 1 kb', 'SNP 芯片 / WGS（GWAS 主力标记）'],
            ['Indel（小片段插入缺失）', '1–100 bp', '~1 / 10 kb', '短读长重测序（GATK / bcftools）'],
            ['SSR / VNTR（微卫星）', '2–6 bp 串联重复', '~1 / 30 kb', '毛细管电泳 / 特定重复分型'],
            ['CNV / SV（拷贝数与结构变异）', '>50 bp 至数 Mb', '~1 / 3 Mb', '三代长读长测序（Sniffles / CuteSV）'],
          ],
        },
        {
          title: 'Q-Q 图形态与模型诊断速查',
          columns: ['Q-Q 图曲线形态', '膨胀因子 λ', '诊断结论', '改进措施'],
          rows: [
            ['大部分贴合对角线，右上尾显著抬升', 'λ ≈ 1.0', '模型校正理想，尾部为真实显著位点', '提取 Lead SNPs 进入候选基因定位'],
            ['从低 −log₁₀P 处即大面积高于对角线', 'λ > 1.1', '假阳性膨胀（群体分层或亲缘关系未控）', '加入 PCA 主成分 Q 与亲缘矩阵 K 改用 LMM'],
            ['曲线整体下沉于对角线下方', 'λ < 0.9', '过度校正（Over-correction）', '减少冗余协变量或排查样本量/模型过拟合'],
          ],
        },
      ],
      caseStudies: [
        {
          title: '农作物经典案例：玉米丝黑穗病抗性 GWAS 解析（TASSEL）',
          tag: 'Wang et al. · 144 Maize Inbred Lines',
          detail:
            '对 144 份玉米自交系使用 50K SNP 芯片质控获得 45,868 个高质量 SNP；在 TASSEL 中对比发现普通 GLM、Q 与 PCA 模型均严重膨胀，而引入亲缘矩阵的 MLM（K / Q+K / PCA+K）Q-Q 图完美贴合对角线；按 Bonferroni 阈值 P < 1.1×10⁻⁶ 检出 19 个关联 SNP（8 个过严格阈值）。',
        },
      ],
      reviewQuestions: [
        'Explain the Common Disease–Common Variant (CDCV) hypothesis and how GWAS differs from Mendelian linkage mapping.',
        'Compare LD metrics D, D′, and r². Why is r² preferred for selecting Tag SNPs?',
        'What do PLINK flags --mind 0.05, --geno 0.05, --maf 0.01, and --hwe 1e-6 each filter out?',
        'Why do Population Stratification and Cryptic Relatedness cause false positives, and how does LMM (Y = α + β·SNP + γ·Q + u + ε) control both?',
        'Derive the genome-wide significance threshold 5 × 10⁻⁸ and interpret the three patterns of a Q-Q plot.',
        'Why does GWAS association not prove causation, and what Post-GWAS analyses bridge to causal mechanisms?',
      ],
      quizzes: [
        {
          id: 'ch07-q1',
          question: '在 HapMap 项目中筛选彼此可相互替代的标签位点（Tag SNPs）时，最核心的连锁不平衡指标是？',
          options: ['原始 D 值', 'Lewontin D′', 'Hill–Robertson r²', 'MAF 值'],
          answerIndex: 2,
          explanation: 'r² 同时考虑等位基因频率与关联强度，直接决定用一个 SNP 替代检测另一个 SNP 的统计效能损失，因此是 Tag SNP 筛选核心指标。',
        },
        {
          id: 'ch07-q2',
          question: '某 GWAS 的 Q-Q 图从起始段（低期望 −log₁₀P 处）便整体大幅上扬且 λ = 1.45，最可能的原因是？',
          options: [
            '存在极多真正控制该性状的主效基因',
            '未充分校正群体分层（Population Stratification）或隐性亲缘关系（Kinship）',
            'Bonferroni 阈值设置过于严格',
            '样本量过大导致过拟合',
          ],
          answerIndex: 1,
          explanation: '真阳性信号应仅出现在 Q-Q 图右上尾部；全基因组范围系统性偏离上扬（λ 显著大于 1）是群体分层或亲缘关系导致假阳性膨胀的典型标志。',
        },
        {
          id: 'ch07-q3',
          question: '在 PLINK 质控命令中，参数 --hwe 1e-6 的作用是？',
          options: [
            '剔除缺失率超过 1e-6 的个体',
            '剔除严重偏离哈代-温伯格平衡（提示分型错误或极端选择）的 SNP 位点',
            '保留最小等位基因频率高于 1e-6 的位点',
            '将 GWAS 显著性阈值设为 1e-6',
          ],
          answerIndex: 1,
          explanation: '--hwe 过滤极度偏离 Hardy–Weinberg Equilibrium 的位点，常用于排查基因分型探针错误或样本污染。',
        },
      ],
      resources: [
        { label: 'LabSpace 基因组与 SNP-index 浏览器', type: 'labspace', target: '/genome-browser', note: '直观联动查看 GWAS / QTL-seq 显著区间与候选基因注释' },
        { label: 'LabSpace PlotStudio 科研绘图', type: 'labspace', target: '/plot', note: '一键绘制出版级曼哈顿图、Q-Q 图与散点图' },
      ],
      copilotPrompt:
        '请结合《Bioinformatics (3123214)》第 7 章内容，总结玉米或水稻群体 GWAS 从 PLINK 质控、PCA/Kinship 矩阵构建、LMM 建模到候选基因精细定位的完整命令与避坑指南。',
    },
    {
      id: 'ch08',
      number: 8,
      code: 'Chapter 08',
      titleEn: 'Transcriptome Data Analysis (RNA-Seq & ncRNA)',
      titleZh: '转录组测序（RNA-Seq）、差异表达、富集分析与非编码 RNA',
      pdfFileName: '08 Transcriptome.pdf',
      pdfUrl: '/apps/bioinfo/legacy-courses/bioinformatics-3123214/ch08-transcriptome.pdf',
      slideCount: 97,
      estimatedMinutes: 75,
      tags: ['RNA-Seq', 'BWT', 'HISAT2/STAR', 'TPM/FPKM', 'DESeq2/edgeR', 'Volcano', 'ORA', 'GSEA', 'miRNA/lncRNA'],
      overview:
        '全景打通转录组与非编码 RNA 分析链路：从 EST/基因芯片演进到 RNA-Seq 实验设计（Poly(A) vs rRNA 去除、链特异性、≥3 生物学重复），深度掌握五步生信流程——质控（保留重复 Reads）、BWT 索引与剪接比对（HISAT2/STAR/CIGAR）、GTF 定量与标准化（CPM/RPKM/FPKM/TPM/TMM）、负二项分布差异分析（DESeq2/edgeR/BH-FDR）、功能分析（PCA/热图/ORA/GSEA）及 miRNA/siRNA/piRNA/lncRNA 鉴定。',
      sections: [
        {
          title: '1. 转录组技术演进与 RNA-Seq 实验设计',
          subtitle: 'EST → Microarray → RNA-Seq · Stranded Library & Replicates',
          summary:
            '转录组随组织、发育阶段与环境胁迫动态变化。RNA-Seq 无需预设探针、动态范围 >8,000 倍（远超芯片 ~100 倍），可同时定量已知基因并发现新转录本与可变剪接。',
          keyPoints: [
            '细胞总 RNA 质量分布：80–85% rRNA、10–15% tRNA、仅 3–5% 为 mRNA；故建库需 Poly(A) 富集（测 mRNA）或 RNase H + DNase I 去除 rRNA（Total RNA-Seq，含无 poly(A) 尾的 lncRNA/circRNA/原核 RNA）。',
            '生物学重复（≥3 最低要求，>6 更佳）衡量群体自然变异，远重于技术重复；链特异性建库（dUTP + UDG 消化二链）保留转录本正反义方向，精准区分重叠反义转录本。',
            '经典芯片里程碑：DeRisi et al. (Science 1997) 酵母二阶段生长代谢转换与 Perou et al. (Nature 2000) 乳腺癌分子分型。',
          ],
        },
        {
          title: '2. RNA-Seq 五步核心生信流水线',
          subtitle: 'QC → BWT Spliced Mapping → TPM/DESeq2 Normalization → DEG → ORA/GSEA',
          summary:
            '理解 RNA-Seq 特有的分析规则（如保留高表达基因产生的自然重复 Reads、识别跨越内含子的 CIGAR N 符号），并严格区分各类标准化与差异检验统计模型。',
          keyPoints: [
            'Step 1–2 质控与比对：RNA-Seq 通常不去重（Duplicates 多源自高表达基因）；基于 Burrows–Wheeler 变换（BWT，如 BANANA$ → ANNB$AA 与 LF 映射）构建紧凑索引。三策略：有参剪接比对（HISAT2、STAR，SAM/BAM CIGAR 中 N 标识内含子跳跃）、转录组比对（RSEM、Kallisto 伪比对）、无参组装（Trinity）。',
            'Step 3 定量与标准化：依据 9 列 GFF/GTF 注释（HTSeq-count / featureCounts / Salmon）计数；CPM 仅消深度，RPKM/FPKM 先除深度再除长度（跨样本总和不等），TPM 先除长度再除深度（每样本总和恒为 10⁶，最适合跨样本表达量展示）；差异分析则必须输入原始整数 Counts，由 DESeq2（Median of Ratios）或 edgeR（TMM）内部标准化。',
            'Step 4 差异基因（DEG）：RNA-Seq 计数离散右偏且存在过度离散（Overdispersion：var = μ + αμ² > μ），故采用负二项分布（Negative Binomial）+ 经验贝叶斯方差收缩（DESeq2 适合 n<50 易用；edgeR 适合大样本 n>100；limma-voom）；用 Benjamini–Hochberg 校正 FDR，配合火山图展示 Log₂FC 与 −log₁₀FDR。',
            'Step 5 功能解读：探索分析（PCA、红-白-蓝无障碍配色层次聚类热图、K-means）+ 过表达富集 ORA（GO/KEGG Fisher 精确检验，依赖 DEG 硬阈值；DAVID/Enrichr/clusterProfiler）+ 基因集富集 GSEA（无需阈值，对全基因组按 sign(FC)·(−log₁₀p) 排序计算运行富集分 ES、Leading Edge 与 NES）。',
          ],
        },
        {
          title: '3. 非编码 RNA（miRNA / siRNA / piRNA / lncRNA）机制与鉴定',
          subtitle: 'Small RNA Biogenesis & 5-Step lncRNA Filtering Pipeline',
          summary:
            'GENCODE v50 统计人类约 36,000 个 lncRNA 基因（超过约 19,500 个编码蛋白基因），非编码 RNA 在转录、表观遗传与转录后调控中扮演核心角色。',
          keyPoints: [
            '三类小 RNA 区分：miRNA（~22 nt，Drosha–DGCR8 → Exportin-5 → Dicer → RISC，3′ UTR 不完全/完全配对，鉴定须结合 miRBase 与 ~70–100 nt 基因组发夹二级结构）；siRNA（20–24 nt，长双链 RNA 经 Dicer 切割，完全互补降解靶标）；piRNA（26–31 nt，生殖细胞特异，不依赖 Dicer，经 PIWI 乒乓循环沉默转座子并介导 DNA 甲基化）。',
            'lncRNA（≥200 nt）：按基因组位置分为反义（Antisense）、内含子（Intronic）、双向（Divergent）与基因间（lincRNA）；经典实例包括拟南芥春化 COOLAIR/FLC、HOTAIR/PRC2、H19/let-7 分子海绵及 Xist 介导 X 染色体失活（巴氏小体与三花猫毛色镶嵌）。',
            'lncRNA 识别五步过滤法：① 剔除 <200 nt → ② BLAST 剔除已知蛋白同源 → ③ Pfam 剔除已知蛋白结构域 → ④ 剔除 tRNA/rRNA/snRNA 等管家 ncRNA → ⑤ 编码潜能预测（CPC2/CNCI/PLEK）筛除非编码转录本。',
          ],
        },
      ],
      formulas: [
        {
          name: 'TPM vs RPKM/FPKM 标准化计算逻辑',
          expression: 'RPK_i = count_i / L_i(kb)   |   TPM_i = (RPK_i / Σ RPK_j) × 10⁶   （恒满足 Σ TPM_i = 10⁶）',
          meaning: 'RPKM 先除总 Reads 再除基因长度，导致不同样本 RPKM 总和不同；TPM 先除长度再归一至百万，跨样本比例完全可比。',
        },
        {
          name: '负二项分布过度离散（Overdispersion）与 BH-FDR',
          expression: 'Var(Y) = μ + α · μ²  (α > 0)   |   p_adjust = min(1, p · N / rank)',
          meaning: '泊松分布要求方差=均值，低估生物学变异；负二项分布引入离散度 α 并由 DESeq2/edgeR 经经验贝叶斯收缩稳健估计。',
        },
        {
          name: 'GSEA 全基因排序指标（无硬阈值富集）',
          expression: 'S_i = sign(log₂FC_i) · (−log₁₀ p_i)',
          meaning: '同时纳入变化方向与统计显著性，可捕获大量微弱协同变化的通路信号，克服 ORA 丢弃临界基因的缺陷。',
        },
      ],
      tables: [
        {
          title: 'RNA-Seq 表达量标准化方法选型对比（高频考点）',
          columns: ['方法', '校正测序深度', '校正基因长度', '校正 RNA 组成偏倚', '最佳用途'],
          rows: [
            ['CPM', '是', '否', '否', '低表达基因过滤、同基因跨样本粗比'],
            ['RPKM / FPKM', '是（先）', '是（后）', '否', '样本内不同基因比较（跨样本总和不等，不推荐跨样本比）'],
            ['TPM', '是（后）', '是（先）', '否', '样本内及跨样本相对丰度展示与热图可视化'],
            ['DESeq2 (Median of Ratios) / edgeR (TMM)', '是', '否（同基因比对无需）', '是（核心优势）', '差异表达基因（DEG）统计检验（必须输入原始整数 Counts）'],
          ],
        },
        {
          title: '三大调控小 RNA（miRNA / siRNA / piRNA）核心对比',
          columns: ['特征', 'miRNA', 'siRNA', 'piRNA'],
          rows: [
            ['典型长度', '~22 nt', '20–24 nt', '26–31 nt'],
            ['前体与加工酶', '内源发夹 pri/pre-miRNA；Drosha + Dicer', '长双链 dsRNA；仅 Dicer', '单链簇转录本；不依赖 Dicer（乒乓循环）'],
            ['结合效应蛋白', 'AGO / RISC', 'AGO / RISC', 'PIWI / piRISC'],
            ['主要生物学功能', '结合 3′ UTR 抑制翻译或促降解（动植物发育调控）', '完全互补精准切割（抗病毒、转座子沉默）', '生殖系细胞沉默转座子与核内 DNA 甲基化'],
          ],
        },
      ],
      caseStudies: [
        {
          title: 'Xist lncRNA、X 染色体失活与三花猫毛色镶嵌',
          tag: 'Epigenetic lncRNA',
          detail:
            '雌性哺乳动物胚胎早期随机在一条 X 染色体上高表达 lncRNA Xist，包裹整条染色体并招募 PRC2 等表观修饰复合物形成浓缩的巴氏小体（Barr body）实现剂量补偿；控制橘/黑毛色的等位基因位于 X 染色体上，随机失活便造就了经典的“三花猫”斑块表型。',
        },
      ],
      reviewQuestions: [
        'Compare EST, DNA Microarray, and RNA-Seq in terms of probe dependency, dynamic range, and novel transcript discovery.',
        'Why are biological replicates essential in RNA-Seq, and why are PCR/optical duplicates typically NOT blindly removed?',
        'Explain step-by-step why TPM sums to 10⁶ in every sample while RPKM/FPKM totals differ across samples.',
        'Why do DESeq2 and edgeR require raw integer counts and model them with a Negative Binomial distribution instead of a Poisson or t-test?',
        'Contrast Over-Representation Analysis (ORA) and Gene Set Enrichment Analysis (GSEA) in input, threshold dependency, and sensitivity.',
        'Outline the 5-step computational filtering pipeline for identifying novel lncRNAs and distinguish miRNA, siRNA, and piRNA.',
      ],
      quizzes: [
        {
          id: 'ch08-q1',
          question: '使用 DESeq2 或 edgeR 进行差异表达分析（DEG）时，输入表达矩阵必须是以下哪种数据？',
          options: [
            '已经过 FPKM 标准化的小数矩阵',
            '已经过 TPM 标准化的小数矩阵',
            '未经标准化的原始整数计数矩阵（Raw Integer Counts）',
            '经过 Log₂ 变换后的 Z-score 矩阵',
          ],
          answerIndex: 2,
          explanation: 'DESeq2 和 edgeR 基于离散负二项分布模型，并内置 Median-of-Ratios / TMM 组成偏倚校正，必须输入原始整数 Counts。',
        },
        {
          id: 'ch08-q2',
          question: '在 RNA-Seq 比对生成的 SAM/BAM 文件中，CIGAR 字符串里的字母 "N" 具有什么特殊生物学含义？',
          options: [
            '测序碱基无法识别的模糊碱基',
            'Read 跨越了剪接内含子区域（Skipped region from reference）',
            '接头序列被软剪切（Soft-clipping）',
            '发生了碱基插入（Insertion）',
          ],
          answerIndex: 1,
          explanation: '剪接比对器（如 HISAT2/STAR）使用 CIGAR 符 "N" 标示来自同一条 mRNA 的 Read 跨越参考基因组上的内含子区域（S 为软剪切，I 为插入，D 为缺失）。',
        },
        {
          id: 'ch08-q3',
          question: '相比于传统过表达分析（ORA，如 GO/KEGG 超几何检验），GSEA 最突出的优势在于？',
          options: [
            '完全不需要任何基因注释数据库',
            '无需人为设定差异基因（DEG）硬阈值，利用全基因组排序捕捉微弱但协同变化的通路',
            '计算速度比 Fisher 精确检验快 1000 倍',
            '只适用于单细胞测序数据',
          ],
          answerIndex: 1,
          explanation: 'ORA 丢弃未达 p/FC 阈值的临界基因；GSEA 基于全基因排序列表计算运行富集分数（ES），对整体协同微调的通路极度敏感。',
        },
        {
          id: 'ch08-q4',
          question: '下列哪种非编码小 RNA 的生物发生过程不依赖 Dicer 酶，且主要在生殖细胞中通过“乒乓循环”沉默转座子？',
          options: ['miRNA', 'siRNA', 'piRNA', 'snoRNA'],
          answerIndex: 2,
          explanation: 'piRNA（26–31 nt）结合 PIWI 蛋白，以 Dicer 非依赖方式经乒乓扩增环路（Ping-Pong cycle）在生殖系细胞中捍卫基因组免受转座子破坏。',
        },
      ],
      resources: [
        { label: 'LabSpace PlotStudio 科研绘图', type: 'labspace', target: '/plot', note: '绘制 RNA-Seq 火山图、差异表达热图与通路气泡图' },
        { label: 'LabSpace 生信导航', type: 'labspace', target: '/bio-nav', note: '浏览 HISAT2 / STAR / Salmon / DESeq2 / clusterProfiler 完整工具链' },
      ],
      copilotPrompt:
        '请结合《Bioinformatics (3123214)》第 8 章内容，用直观数值例子对比 RPKM、FPKM 和 TPM 的区别，并给出 DESeq2 + clusterProfiler（ORA 与 GSEA）的 R 语言标准代码框架。',
    },
  ],
};
