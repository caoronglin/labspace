/**
 * 生物信息学实验（实验一 ～ 实验五）— 西北农林科技大学生物信息学上机实训课程结构化数据。
 *
 * 完整收录实验一至实验五的原版实验指导书（共 14 页 PDF）与玉米 ZmFIE1（LOC542075）
 * 全流程真实数据标杆、CLI 可复现命令、高频逻辑陷阱剖析、自测题库与 LabSpace 联动入口。
 */

import type { BioinfoCourseMeta } from './bioinformaticsCourse';

export const BIOINFORMATICS_LAB_2026: BioinfoCourseMeta = {
  id: 'bioinformatics-lab-2026',
  code: 'BIOINFO-LAB',
  titleEn: 'Bioinformatics Practicum (Labs 1–5)',
  titleZh: '生物信息学实验（实验一 ～ 实验五）',
  institution: '西北农林科技大学 · 生命科学学院',
  term: '2026 秋季学期 · 贯通实战（以玉米 ZmFIE1 为主线）',
  instructor: '生信实验教学团队',
  instructorEmail: 'bioinfo-lab@nwafu.edu.cn',
  office: '理科楼生信实训中心',
  officeHours: '随堂上机指导 + 课后在线答疑',
  schedule: '实验一 NCBI → 实验二 Entrez/EBI/DP → 实验三 BLAST → 实验四 MSA → 实验五 HMM 与系统发育',
  onlinePlatform: {
    name: 'NCBI / EBI / HMMER 官方平台',
    url: 'https://www.ncbi.nlm.nih.gov/',
  },
  totalSlides: 14,
  unitLabel: '实验',
  slideUnitLabel: '页实验指导书',
  syllabusTitle: '展开实验大纲：5 讲实训路线、核心数据主线（ZmFIE1）与工具栈',
  searchPlaceholder: '检索实验要点（如 ZmFIE1、poly(A)、blastp-short、TolB、FIE2、WAG+G4）',
  grading: {
    regularTotal: 60,
    finalTotal: 40,
    breakdown: [
      { label: '上机实操与原始结果截图/文件核验', weight: 30 },
      { label: '实验报告定量分析与异常处理说明', weight: 30 },
      { label: '综合实战贯通（从单基因到系统发育树）', weight: 40 },
    ],
    note: '所有实验均建议基于同一目的基因贯通推进（示例标杆：玉米 ZmFIE1 / LOC542075），严禁仅粘贴网页截图而不解释生物学含义',
  },
  textbooks: [
    {
      role: 'required',
      title: '生物信息学实验指导书（实验一 ～ 实验五）',
      authors: '西北农林科技大学生物信息学课程组',
      editionAndPublisher: '2026 修订版 · 内置 5 份原版 PDF（14 页）',
    },
    {
      role: 'recommended',
      title: 'NCBI Handbook & EBI Job Dispatcher / HMMER 3.4 / IQ-TREE 2 Official Guides',
      authors: 'NCBI, EMBL-EBI, Sean Eddy Lab, Minh Lab',
      editionAndPublisher: '在线官方文档（配合 Clustal Omega / MUSCLE 5 / MEGA 12）',
    },
  ],
  chapters: [
    {
      id: 'lab01',
      number: 1,
      interactiveLabType: 1,
      code: 'Lab 01',
      titleEn: 'NCBI Navigation & Sequence File Interpretation',
      titleZh: '实验一：NCBI 浏览与序列文件解读',
      pdfFileName: 'lab01-ncbi.pdf',
      pdfUrl: '/apps/bioinfo/legacy-courses/bioinformatics-lab/lab01-ncbi.pdf',
      slideCount: 3,
      estimatedMinutes: 90,
      tags: ['NCBI', 'GenBank', 'FASTA', 'ZmFIE1', '1-based 坐标', 'Poly(A) 尾', 'PubMed'],
      overview:
        '熟悉 NCBI 核心数据库体系（Gene、Nucleotide、Protein、Genome、PubMed、RefSeq 等），以玉米胚乳印记基因 ZmFIE1（LOC542075）为例，掌握 GenBank/GenPept 扁平文件各字段解读、1-based 闭区间坐标核验、内含子/外显子拼接长度与 Poly(A) 尾差异排查。',
      sections: [
        {
          title: '一、NCBI 八大核心数据库定位与跨库跳转',
          subtitle: '从 Gene 枢纽出发打通 Nucleotide / Protein / Genome / PubMed',
          summary:
            '避免直接在 Nucleotide 里用模糊关键词盲搜，应先在 NCBI Gene 中锁定唯一 Gene ID（如 542075），再沿 Reference Sequences 跳转至审校版 RefSeq（NM_ / NP_ / NC_）。',
          keyPoints: [
            '核心检索路径：Gene (LOC542075, Gene ID 542075) → RefSeq mRNA (NM_001111711.1, 1,787 nt) → RefSeq Protein (NP_001105181.1, 461 aa) → 染色体定位 (NC_050099.1 chr4 负链 37,782,884–37,788,773)。',
            '跨库统一锚点：UniProtKB 对应 Q8VZY7（FIE1_MAIZE），Ensembl Plants 对应 Zm00001eb173090（B73 RefGen_v5），四库互认确保后续实验不串基因。',
            '文献溯源：通过 Gene 页面的 Bibliography / PubMed 检索到 ZmFIE1 印记调控核心文献（PMID: 17437065、31127375、40269501、40754619）。',
          ],
        },
        {
          title: '二、GenBank / GenPept 扁平文件结构与坐标核验',
          subtitle: 'LOCUS / DEFINITION / ACCESSION / VERSION / FEATURES / ORIGIN',
          summary:
            'GenBank 文件采用 1-based 闭区间坐标（起止碱基均包含），读懂 FEATURES 中的 gene、mRNA、CDS、exon、regulatory 与 polyA_signal 是生信基本功。',
          keyPoints: [
            'CDS 精确核算：NM_001111711.1 的 CDS 位于 169..1554，总长 1554 − 169 + 1 = 1,386 nt = (461 + 1 终止密码子 TGA) × 3，起始密码子 ATG，终止密码子 TGA。',
            '剪接异构体对比：同基因还存在预测异构体 XM_023302232.2（编码 430 aa），需区分人工审校 NM_ 与自动预测 XM_ 的可信度差异。',
            '多聚腺苷酸化信号：在 1,288..1,293 nt 处可见经典六联体 AATAAA，但需结合 3′ UTR 末端位置判断其是否为真实末端加工信号。',
          ],
        },
        {
          title: '三、高频避坑：1,787 nt vs 1,766 nt 长度差与坐标体系悖论',
          subtitle: '外显子拼接之和为何比 RefSeq mRNA 少 21 nt？',
          summary:
            '初学 GenBank 时最容易遇到的“算术对不上”现象，本质上是转录后加工（Poly(A) 尾）与坐标体系（1-based vs 0-based）差异。',
          keyPoints: [
            '14 个外显子 / 13 个内含子长度之和为 1,766 nt，而 NM_001111711.1 全长为 1,787 nt——多出的 21 nt 恰好是基因组模板上不存在、转录后添加的 3′ 端 Poly(A) 尾。',
            '坐标体系陷阱：GenBank/GFF3/SAM 使用 1-based 闭区间 [start, end]，长度 = end − start + 1；BED/Python 切片使用 0-based 半开区间 [start, end)，长度 = end − start，混用会导致移码 1 bp。',
            '负链基因读取：chr4 负链上的外显子在基因组坐标上从大到小排列，反向互补后才与 mRNA 5′→3′ 方向一致。',
          ],
        },
      ],
      formulas: [
        {
          name: '1-based 闭区间 CDS 与蛋白长度换算',
          expression: 'L_cds = end - start + 1 = (N_aa + 1) × 3',
          meaning: '例：ZmFIE1 CDS 169..1554 → 1554 − 169 + 1 = 1,386 nt = (461 aa + 1 stop) × 3。',
        },
        {
          name: 'RefSeq mRNA 与基因组外显子拼接差值',
          expression: 'L_RefSeq_mRNA - Σ L_exon = L_polyA_tail',
          meaning: '例：1,787 nt − 1,766 nt = 21 nt（3′ 端非模板编码 Poly(A) 尾）。',
        },
      ],
      tables: [
        {
          title: '玉米 ZmFIE1（LOC542075）跨库核心标杆参数一览',
          columns: ['数据库 / 字段', 'Accession / ID', '关键量化参数', '核验要点'],
          rows: [
            ['NCBI Gene', 'LOC542075 (542075)', 'chr4 负链 37,782,884–37,788,773', '14 exons / 13 introns，胚乳母本印记基因'],
            ['RefSeq mRNA', 'NM_001111711.1', '1,787 nt（CDS 169..1554）', '外显子拼接 1,766 nt + 21 nt Poly(A) 尾'],
            ['RefSeq Protein', 'NP_001105181.1', '461 aa（WD40 重复蛋白）', 'PRC2 核心亚基 FIE，含 5 个 WD40 repeat'],
            ['预测异构体', 'XM_023302232.2', '编码 430 aa', '自动预测前缀 XM_，主分析优先采用 NM_'],
            ['UniProtKB', 'Q8VZY7 (FIE1_MAIZE)', '461 aa · Reviewed/Swiss-Prot', '带人工审校功能注释与结构域边界'],
            ['Ensembl Plants', 'Zm00001eb173090', 'B73 RefGen_v5 规范转录本', '与 RefSeq 在 5′/3′ UTR 边界存在细微差异'],
          ],
        },
      ],
      caseStudies: [
        {
          title: '为什么不能用基因组序列直接翻译去比对 mRNA？',
          tag: '坐标与剪接实务',
          detail:
            'ZmFIE1 在 4 号染色体负链跨度 5,890 bp，包含 13 个内含子。若忘记取反向互补或未切除内含子，翻译结果会出现大量提前终止密码子；同时，若把 3′ 端 21 nt Poly(A) 强行比对到基因组也会在末端产生非模板错配。',
        },
      ],
      reviewQuestions: [
        '解释 GenBank 中 ACCESSION 与 VERSION 的区别，为什么科研引用必须写明版本号（如 NM_001111711.1）？',
        '说明 NM_、XM_、NP_、XP_、NC_ 五种 RefSeq 前缀分别代表什么分子类型与审校级别。',
        '为什么 ZmFIE1 的 14 个外显子总长（1,766 nt）比 NM_001111711.1 全长（1,787 nt）短 21 nt？',
        '如何用 1-based 坐标公式快速验证一条 mRNA 的 CDS 区间与蛋白氨基酸数是否严丝合缝？',
      ],
      quizzes: [
        {
          id: 'lab01-q1',
          question: 'NM_001111711.1 的 CDS 标注为 169..1554，则其编码的蛋白质长度（不含终止密码子）为多少个氨基酸？',
          options: ['460 aa', '461 aa', '462 aa', '463 aa'],
          answerIndex: 1,
          explanation: '1-based 闭区间长度 = 1554 − 169 + 1 = 1,386 nt；除以 3 得 462 个密码子，扣除 1 个终止密码子（TGA）后为 461 aa。',
        },
        {
          id: 'lab01-q2',
          question: '核验 ZmFIE1 基因组结构时发现 14 个外显子总长为 1,766 nt，而 RefSeq mRNA 全长为 1,787 nt，最合理的解释是？',
          options: [
            'GenBank 采用了 0-based 坐标导致多算了 21 nt',
            'RefSeq mRNA 3′ 端包含 21 nt 非基因组模板编码的 Poly(A) 尾',
            '内含子剪切位点漏算了 1 个微外显子',
            '负链互补换算产生了 21 nt 偏移',
          ],
          answerIndex: 1,
          explanation: '真核生物 mRNA 在转录后加工时会在 3′ 端添加 Poly(A) 尾，该段序列不存在于基因组 DNA 模板外显子中。',
        },
        {
          id: 'lab01-q3',
          question: '下列哪个 RefSeq 登录号前缀代表“经过人工审校的 mRNA 参考序列”？',
          options: ['XM_', 'NM_', 'NC_', 'XP_'],
          answerIndex: 1,
          explanation: 'NM_ 为人工审校 mRNA，XM_ 为基因组注释流水线自动预测的 mRNA，NC_ 为完整染色体，XP_ 为自动预测蛋白。',
        },
      ],
      resources: [
        {
          label: '站内基因组浏览器',
          type: 'labspace',
          target: '/genome-browser',
          note: '查看基因外显子/内含子轨道与负链坐标定位',
        },
        {
          label: '站内生信工具箱',
          type: 'labspace',
          target: '/bio-tools',
          note: '一键反向互补、ORF 查找与 FASTA 序列统计',
        },
        {
          label: 'NCBI Gene · LOC542075',
          type: 'external',
          target: 'https://www.ncbi.nlm.nih.gov/gene/542075',
          note: '官方玉米 ZmFIE1 基因条目与 RefSeq 入口',
        },
        {
          label: '站内文献检索',
          type: 'labspace',
          target: '/literature',
          note: '检索 ZmFIE1 胚乳印记与 PRC2 相关 PubMed 文献',
        },
      ],
      copilotPrompt:
        '请结合《生物信息学实验》实验一（NCBI 浏览与序列文件解读），用玉米 ZmFIE1 (LOC542075 / NM_001111711.1) 为例，帮我梳理 GenBank 字段速查表、1-based vs 0-based 坐标换算规则，以及如何排查 mRNA 全长与外显子总长不一致的问题。',
    },
    {
      id: 'lab02',
      number: 2,
      interactiveLabType: 2,
      code: 'Lab 02',
      titleEn: 'Entrez Queries, EBI Portals & Pairwise Alignment (DP)',
      titleZh: '实验二：Entrez 搜索，EBI 浏览，双序列比对',
      pdfFileName: 'lab02-entrez-ebi-dp.pdf',
      pdfUrl: '/apps/bioinfo/legacy-courses/bioinformatics-lab/lab02-entrez-ebi-dp.pdf',
      slideCount: 3,
      estimatedMinutes: 100,
      tags: ['Entrez 布尔检索', 'EBI/Ensembl/UniProt', 'Needle', 'Water', 'BLOSUM', 'Accession 复用'],
      overview:
        '掌握 NCBI Entrez 精确字段限定检索与布尔逻辑组合，熟悉 EMBL-EBI 五大核心数据库（ENA、UniProt、Ensembl、ArrayExpress、PDBe），并使用 EMBOSS Needle（全局）与 Water（局部）对比 10 组核酸/蛋白双序列比对结果及打分矩阵效应。',
      sections: [
        {
          title: '一、Entrez 精确字段检索与结果量级控制',
          subtitle: '[Organism] / [Filter] / [Properties] / [Gene Name] 组合技巧',
          summary:
            '无限定词检索会淹没在海量冗余序列与预测条目中，使用字段标签与布尔运算（AND/OR/NOT）可将结果从数十万条精准收敛到目标集合。',
          keyPoints: [
            'Human EGF RefSeq 检索对照：宽泛检索返回 1,475 条，加上 RefSeq 与精准基因限定后收敛至 62 条，信噪比提升 20 倍以上。',
            'Human 线粒体蛋白检索：原始搜索返回 886,234 条，限定 `Homo sapiens[Organism] AND mitochondrion[Filter] AND srcdb_refseq[PROP]` 后精准收敛为 39 条（即 13 种经典 OXPHOS 线粒体编码蛋白 × 3 个人类线粒体参考株）。',
            '登录号复用（Accession Recycling）警示：如旧文献中的 NP_005623、NM_003001 在数据库迭代中可能被替换、废弃或指向更新版本，检索时务必核对 Organism 与 Gene Symbol。',
          ],
        },
        {
          title: '二、EMBL-EBI 五大数据库交叉核验',
          subtitle: 'ENA / UniProt / Ensembl Plants / ArrayExpress / PDBe',
          summary:
            '对比同一基因在 NCBI 与 EBI 体系下的注释差异，理解不同注释流水线对 UTR 边界与异构体的处理分歧。',
          keyPoints: [
            'ENA（欧洲核酸库）：ZmFIE1 原始克隆提交记录 AY061964（序列版本 SV 3），可直接追踪最早实验克隆提交史。',
            'Ensembl Plants（Zm00001eb173090）：规范转录本长度 1,815 nt，较 NCBI RefSeq（1,787 nt）多出 28 nt，主要来自 5′/3′ UTR 边界判定策略不同，而核心 CDS 蛋白序列（461 aa）高度一致。',
            'UniProt（Q8VZY7）+ PDBe + ArrayExpress：分别补齐结构域功能注释、AlphaFold/同源三维结构参考与胚乳发育表达谱。',
          ],
        },
        {
          title: '三、EMBOSS Needle（全局）vs Water（局部）与打分矩阵规律',
          subtitle: '基于 5 个直系同源（Ortholog）+ 5 个旁系同源（Paralog）实测',
          summary:
            '系统测试核酸与蛋白双序列比对，揭示全局比对惩罚末端空位、局部比对聚焦保守功能域的本质差异。',
          keyPoints: [
            'ZmFIE1 vs 水稻 OsFIE1 实测：mRNA 层面 Needle 56.3% vs Water 58.5%；蛋白层面 Needle 一致性 58.0%（Gaps 18.8%），而 Water 飙升至 72.3%（Gaps 仅 0.3%），直观体现了两端非保守区被全局比对强行拉齐的惩罚。',
            '核酸矩阵 EDNAFULL vs EDNAMAT：在仅含标准 A/C/G/T 碱基的序列上结果完全一致，两者差异仅体现在 IUPAC 简并碱基（如 N/R/Y）的权重定义。',
            '蛋白矩阵 EBLOSUM45 / 62 / 80：矩阵编号越高越适合近缘序列、对错配惩罚更严；不同矩阵的原始 Score 绝对值不可直接跨矩阵横向比较，须看百分比一致性与标准化统计量。',
          ],
        },
      ],
      formulas: [
        {
          name: 'Entrez 精准线粒体 RefSeq 检索式',
          expression: '"Homo sapiens"[Organism] AND mitochondrion[Filter] AND srcdb_refseq[PROP]',
          meaning: '将 886,234 条原始记录精准收敛至 39 条（13 OXPHOS 蛋白 × 3 套人类线粒体参考）。',
        },
        {
          name: 'EMBOSS Needle / Water 命令行模板',
          expression: 'needle -asequence ZmFIE1.fa -bsequence OsFIE1.fa -datafile EBLOSUM62 -gapopen 10 -gapextend 0.5',
          meaning: '全局比对用 needle（端到端），局部保守域比对用 water（Smith-Waterman）。',
        },
      ],
      tables: [
        {
          title: 'ZmFIE1 vs OsFIE1 双序列比对标杆对照（Needle vs Water）',
          columns: ['分子类型', '算法工具', 'Identity (%)', 'Gaps (%)', '现象解读'],
          rows: [
            ['mRNA 核酸', 'EMBOSS Needle (全局)', '56.3%', '较高', '包含 UTR 长度差异与末端未对齐区'],
            ['mRNA 核酸', 'EMBOSS Water (局部)', '58.5%', '较低', '自动裁去两端高变 UTR，聚焦 CDS 核心区'],
            ['Protein 蛋白', 'EMBOSS Needle (全局)', '58.0%', '18.8%', 'N 端非保守扩展区引入大量连续 Gap'],
            ['Protein 蛋白', 'EMBOSS Water (局部)', '72.3%', '0.3%', '精准锁定保守 WD40 重复核心域，几乎无空位'],
          ],
        },
      ],
      caseStudies: [
        {
          title: '为什么同一基因在 Ensembl 是 1,815 nt 而在 RefSeq 是 1,787 nt？',
          tag: '跨库注释差异',
          detail:
            'NCBI RefSeq 与 Ensembl Plants 采用不同的转录组证据整合规则：Ensembl 倾向合并更长 RNA-seq 支持的 UTR 边界，而 RefSeq 更保守且保留 cDNA 克隆的 Poly(A) 尾。做跨库比对时应以 CDS 或蛋白序列作为主锚点。',
        },
      ],
      reviewQuestions: [
        '设计一条 Entrez 检索式，精准筛选拟南芥（Arabidopsis thaliana）中长度在 300–500 aa 之间的 RefSeq 蛋白质。',
        '同样比对 ZmFIE1 与 OsFIE1 蛋白，为何 Water 的 Identity（72.3%）远高于 Needle（58.0%）且 Gaps 从 18.8% 降至 0.3%？',
        'EDNAFULL 与 EDNAMAT 在纯 A/C/G/T 序列上为什么给出完全相同的比对得分？',
        '什么是直系同源（Ortholog）与旁系同源（Paralog）？二者在功能保守性推断上有何区别？',
      ],
      quizzes: [
        {
          id: 'lab02-q1',
          question: '在 NCBI Protein 中检索人类线粒体编码蛋白，加上 RefSeq 与 mitochondrion 过滤后收敛为 39 条（13 × 3），其中 13 的生物学含义是？',
          options: [
            '人类共有 13 条线粒体染色体',
            '人类线粒体基因组编码 13 种经典氧化磷酸化（OXPHOS）核心蛋白',
            'NCBI 默认每页仅显示 13 条记录',
            '线粒体蛋白平均含有 13 个外显子',
          ],
          answerIndex: 1,
          explanation: '人类线粒体环状 DNA 共编码 13 种 OXPHOS 呼吸链亚基蛋白、22 种 tRNA 和 2 种 rRNA。',
        },
        {
          id: 'lab02-q2',
          question: '当两条同源蛋白共享高度保守的 WD40 结构域，但 N 端长度差异悬殊时，哪种双序列比对策略更能真实反映保守域相似度？',
          options: [
            'EMBOSS Needle（全局比对）',
            'EMBOSS Water（局部比对）',
            '将空位罚分设为 0 的全局比对',
            '仅比较两条序列的总长度差',
          ],
          answerIndex: 1,
          explanation: 'Water 基于 Smith-Waterman 局部动态规划，可跳过两端非保守区，直接定位高分保守功能域（如 ZmFIE1 vs OsFIE1 蛋白 72.3% identity, 0.3% gaps）。',
        },
        {
          id: 'lab02-q3',
          question: '使用 EBLOSUM45、EBLOSUM62、EBLOSUM80 比对同一对序列时，下列说法正确的是？',
          options: [
            '三个矩阵的原始比对总分（Score）可以直接横向比大小',
            'EBLOSUM80 更适合近缘高相似度序列，EBLOSUM45 更适合远缘低相似度序列',
            'EBLOSUM45 对错配的惩罚比 EBLOSUM80 更严厉',
            'BLOSUM 系列矩阵可用于核酸序列比对',
          ],
          answerIndex: 1,
          explanation: 'BLOSUM 编号对应聚类一致性阈值：数值越高（如 80）越适用于近缘序列，数值越低（如 45）越适用于远缘序列；且不同矩阵尺度不同，原始 Score 不可直接跨矩阵比较。',
        },
      ],
      resources: [
        {
          label: '站内双序列比对工具',
          type: 'labspace',
          target: '/bio-tools',
          note: '直接粘贴 ZmFIE1 与 OsFIE1 序列运行 Needle/Water 对比',
        },
        {
          label: 'EMBL-EBI Pairwise Alignment',
          type: 'external',
          target: 'https://www.ebi.ac.uk/jdispatcher/psa',
          note: '官方在线 EMBOSS Needle 与 Water 服务',
        },
        {
          label: 'Ensembl Plants · Zm00001eb173090',
          type: 'external',
          target: 'https://plants.ensembl.org/Zea_mays/Gene/Summary?g=Zm00001eb173090',
          note: '查看玉米 B73 v5 规范转录本与同源树',
        },
      ],
      copilotPrompt:
        '请结合《生物信息学实验》实验二（Entrez、EBI 与双序列比对），帮我总结 Entrez 常用字段限定符速查表，并解释为什么 ZmFIE1 vs OsFIE1 蛋白在 Needle（58.0%）与 Water（72.3%）下结果差异如此大。',
    },
    {
      id: 'lab03',
      number: 3,
      interactiveLabType: 3,
      code: 'Lab 03',
      titleEn: 'Database Similarity Searching — BLAST Family',
      titleZh: '实验三：数据库搜索—BLAST',
      pdfFileName: 'lab03-blast.pdf',
      pdfUrl: '/apps/bioinfo/legacy-courses/bioinformatics-lab/lab03-blast.pdf',
      slideCount: 2,
      estimatedMinutes: 100,
      tags: ['BLASTN', 'BLASTP', 'blastp-short', 'PSI-BLAST', 'DELTA-BLAST', 'TolB 漂移', 'Word Size'],
      overview:
        '系统实操 BLAST 全家族算法（blastn / megablast / dc-megablast / blastp / blastp-short / PSI-BLAST / DELTA-BLAST / blastx / tblastx），量化评估 Word size、E-value、打分矩阵对灵敏度与特异性的影响，并剖析短肽组成偏倚悖论与 PSI-BLAST 多轮迭代漂移现象。',
      sections: [
        {
          title: '一、BLASTN 三大变体与 Word Size / E-value 灵敏度规律',
          subtitle: 'megablast vs dc-megablast vs blastn 实测对比',
          summary:
            '种子词长（Word size）越小、E-value 阈值越宽松，灵敏度越高但噪声与耗时同步增加；跨物种核酸同源检索切忌默认停留在 megablast。',
          keyPoints: [
            '算法变体实测（ZmFIE1 mRNA）：blastn 检出 335 条 > dc-megablast 313 条 >> megablast 仅 27 条（megablast 词长 28，只抓极近缘禾本科序列）。',
            'Word Size 敏感度梯度（blastn）：word_size = 7 → 372 条；word_size = 11（默认）→ 335 条；word_size = 15 → 242 条。',
            'E-value 阈值梯度：E = 1e-50 → 297 条；E = 10（默认）→ 335 条；E = 1000 → 2,083 条（大量随机短片段假阳性涌入）。',
          ],
        },
        {
          title: '二、BLASTP、短肽 blastp-short 悖论与翻译检索（BLASTX/TBLASTX）',
          subtitle: '为何 100% 一致的玉米自身短肽竟排在 85.2% 谷子后面？',
          summary:
            '短序列（<30 aa）必须切换 blastp-short（word=2, PAM30, E=20000），但开启组成校正统计（Composition-based statistics）时会出现反直觉排序。',
          keyPoints: [
            '标准 BLASTP（ZmFIE1 461 aa）：默认 BLOSUM62 / word=3 检出 1,355 条同源蛋白；测试 word 2/3/6 与 BLOSUM45/62/90 可清晰观察近/远缘检出边界。',
            'blastp-short 组成偏倚悖论：截取 ZmFIE1 第 143–169 位（27 aa）检索时，因目标库蛋白整体氨基酸组成差异触发了 Composition-based statistics 调整，导致 85.2% 一致性的谷子（Setaria）条目得分竟反超 100% 完全匹配的玉米自身！关闭组成校正即可恢复预期排序。',
            'BLASTX / TBLASTX 跨界发现：对核酸做六框翻译后在蛋白空间比对，成功捞出 27 条纯核酸 BLASTN 漏检的远缘绿藻/低等植物同源物（如 Auxenochlorella protothecoides XM_011397309.1）。',
          ],
        },
        {
          title: '三、PSI-BLAST 迭代漂移（Profile Drift）与 DELTA-BLAST 对比',
          subtitle: 'WD40 β-螺旋桨超家族的“雪崩式污染”教训',
          summary:
            'PSI-BLAST 通过多轮 PSSM 迭代提高远缘检出率，但对于 WD40 等高频重复结构域，若不人工剔除跨家族命中，PSSM 会迅速漂移到非同源蛋白。',
          keyPoints: [
            'PSI-BLAST 12 轮实测：命中数从第 1 轮 1,355 条持续膨胀至第 12 轮 3,810 条且仍不收敛——根源在于细菌/真核 β-螺旋桨蛋白 TolB 被误纳入 PSSM，引发跨超家族漂移（Profile Drift）。',
            'DELTA-BLAST 对比：预先用 CDD 保守域 PSSM 搜索，一步即检出 3,162 条（覆盖 22 条完整梯度代表序列），但注意其 Bitscore 尺度（约 425）与标准 BLASTP（约 955）不可直接数值对比。',
            '为实验四构建高质量数据集：从本实验精选 21 条“mRNA + 蛋白严格配对”的同源序列（含直系同源与旁系同源），为后续多序列比对打下干净底料。',
          ],
        },
      ],
      formulas: [
        {
          name: 'Karlin-Altschul E-value 与 Bit Score',
          expression: 'E = m · n · 2^(-S′) ,   S′ = (λS - ln K) / ln 2',
          meaning: 'm、n 为有效查询与数据库长度；S′ 每增加 1 bit，随机期望命中数 E 减半。',
        },
        {
          name: 'blastp-short 短肽默认参数组合',
          expression: 'blastp -task blastp-short -matrix PAM30 -word_size 2 -evalue 20000 -comp_based_stats 0',
          meaning: '短肽查询须缩小词长、改用 PAM30 并放宽 E 值；排查 100% 自身命中掉榜时需关闭组成校正（-comp_based_stats 0）。',
        },
      ],
      tables: [
        {
          title: 'ZmFIE1 各 BLAST 算法与参数梯度实测汇总',
          columns: ['任务 / 算法', '关键参数', '检出条数', '核心观察与陷阱'],
          rows: [
            ['BLASTN (megablast)', 'word=28, E=10', '27', '仅命中极近缘禾本科，跨科灵敏度极低'],
            ['BLASTN (dc-megablast)', 'discontiguous', '313', '间隔模板显著提升跨物种编码区检出'],
            ['BLASTN (blastn)', 'word=7 / 11 / 15', '372 / 335 / 242', '词长每增 4，命中明显下降'],
            ['BLASTN (E-value)', '1e-50 / 10 / 1000', '297 / 335 / 2,083', 'E=1000 引入大量随机短片段噪声'],
            ['BLASTP (标准)', 'BLOSUM62, word=3', '1,355', '蛋白空间灵敏度远超核酸，保留远缘同源'],
            ['PSI-BLAST (12 轮)', '自动迭代 PSSM', '1,355 → 3,810', '不收敛！因 WD40 结构域引发 TolB 漂移'],
            ['DELTA-BLAST', 'CDD 预构建 PSSM', '3,162', '单轮高灵敏，但 Bitscore 尺度（425 vs 955）不同'],
            ['TBLASTX', '六框翻译互比', '27 条独有远缘', '检出绿藻 Auxenochlorella (XM_011397309.1)'],
          ],
        },
      ],
      caseStudies: [
        {
          title: '短肽 blastp-short 为什么让 85.2% 的谷子排在 100% 的玉米前面？',
          tag: '统计陷阱',
          detail:
            '用 ZmFIE1 第 143–169 位（27 aa）跑 blastp-short 时，NCBI 默认的 Composition-based statistics 会根据整条目标库蛋白的背景氨基酸频率重新缩放打分，导致全长组成不同的谷子蛋白获得更高的校正 Bitscore。实验报告中遇到此类反常排名，应立即对比开启/关闭组成校正的结果。',
        },
      ],
      reviewQuestions: [
        '为什么跨物种检索同源核酸序列时，blastn（335 条）与 dc-megablast（313 条）远比 megablast（27 条）有效？',
        '解释 PSI-BLAST 在 WD40 蛋白上迭代 12 轮仍不收敛（1,355 → 3,810 条）的根本机制，以及人工干预止损的方法。',
        '为何不能直接把 DELTA-BLAST 的 Bitscore（425）与标准 BLASTP 的 Bitscore（955）画等号？',
        '在什么场景下应该放弃 BLASTN 改用 BLASTX 或 TBLASTX？',
      ],
      quizzes: [
        {
          id: 'lab03-q1',
          question: '使用 ZmFIE1 蛋白第 143–169 位（27 aa）运行 blastp-short 时，发现 85.2% 一致性的谷子排在 100% 一致性的玉米之前，最主要的原因是？',
          options: [
            '玉米基因组尚未收录进 NCBI nr 数据库',
            'Composition-based statistics（组成校正统计）按整条蛋白氨基酸频率重算了得分',
            'PAM30 矩阵对完全匹配的碱基给负分',
            'blastp-short 自动屏蔽了物种 Zea mays',
          ],
          answerIndex: 1,
          explanation: '组成校正会根据整条目标蛋白的氨基酸组成分布调整打分，在极短查询肽段上可能造成非 100% 匹配条目反超自身。',
        },
        {
          id: 'lab03-q2',
          question: 'PSI-BLAST 对 ZmFIE1 迭代 12 轮后命中从 1,355 膨胀到 3,810 且不收敛，最典型的原因是？',
          options: [
            'E-value 设得太严格导致漏检',
            'WD40 β-螺旋桨重复域吸纳了细菌 TolB 等非直系同源蛋白，引发 PSSM 漂移（Profile Drift）',
            '数据库在迭代过程中实时翻倍',
            'BLOSUM62 在第 2 轮后自动切换为随机矩阵',
          ],
          answerIndex: 1,
          explanation: '重复结构域蛋白在无人工审核的 PSI-BLAST 迭代中极易发生 Profile Drift，把共享相似折叠（如 β-propeller TolB）的非同源家族拉入模型。',
        },
        {
          id: 'lab03-q3',
          question: '要在没有蛋白注释的绿藻转录组/核酸库中寻找玉米 ZmFIE1 的远缘同源基因，最合适的 BLAST 程序是？',
          options: ['megablast', 'blastn (word=15)', 'tblastx / tblastn', 'blastp-short'],
          answerIndex: 2,
          explanation: '跨门类远缘同源在核酸层面已高度分化（密码子简并性），需通过 tblastn（蛋白查六框核酸库）或 tblastx（六框核酸互查）在氨基酸空间比对。',
        },
      ],
      resources: [
        {
          label: '站内生信工具箱',
          type: 'labspace',
          target: '/bio-tools',
          note: '支持序列清洗、21 条配对 FASTA 批量命名与本地比对',
        },
        {
          label: 'NCBI BLAST 官方入口',
          type: 'external',
          target: 'https://blast.ncbi.nlm.nih.gov/Blast.cgi',
          note: '在线运行 BLASTN / BLASTP / PSI-BLAST / DELTA-BLAST',
        },
      ],
      copilotPrompt:
        '请结合《生物信息学实验》实验三（BLAST 数据库搜索），帮我复盘 megablast/dc-megablast/blastn 差异、短肽 blastp-short 的组成校正悖论，以及如何防止 PSI-BLAST 在 WD40 蛋白上发生 TolB 漂移。',
    },
    {
      id: 'lab04',
      number: 4,
      interactiveLabType: 4,
      code: 'Lab 04',
      titleEn: 'Multiple Sequence Alignment (MSA) & Domain Verification',
      titleZh: '实验四：多序列比对',
      pdfFileName: 'lab04-msa.pdf',
      pdfUrl: '/apps/bioinfo/legacy-courses/bioinformatics-lab/lab04-msa.pdf',
      slideCount: 3,
      estimatedMinutes: 100,
      tags: ['MSA', 'Clustal Omega', 'MUSCLE 5', 'PF00400', 'hmmalign', '配对命名规范'],
      overview:
        '构建 21 条 mRNA-蛋白严格配对的规范 FASTA 数据集（Or01–Or11 直系同源 + Pa01–Pa10 旁系同源），横向评测 Clustal Omega（默认与 --iter=3）与 MUSCLE 5.2 在蛋白与核酸上的比对一致性，并揭穿 Clustal Omega `--hmm-in` 参数失效假象，改用 HMMER `hmmalign`/`hmmsearch` 完成 WD40 结构域精准确认。',
      sections: [
        {
          title: '一、21 条配对 FASTA 数据集清洗与命名铁律',
          subtitle: '为什么序列 ID 必须 <=10 字符且严禁混入 NC_/NG_/NW_ 基因组片段？',
          summary:
            '高质量 MSA 始于干净的输入文件：所有序列必须分子类型一致（纯 mRNA 对应纯蛋白），且 ID 格式兼容 PHYLIP/MEGA/IQ-TREE 下游软件。',
          keyPoints: [
            '命名规范：21 条序列统一编码为 Or01–Or11（11 条直系同源）与 Pa01–Pa10（10 条旁系同源），长度 <=10 字符、不含空格与冒号，杜绝 PHYLIP 截断重名报错。',
            '严格配对原则：mRNA 文件只保留成熟转录本（NM_/XM_），彻底剔除染色体/基因组 contig（NC_/NG_/NW_），避免几万 bp 内含子把多序列比对彻底撑爆。',
            '同向与完整性核查：比对前检查每条序列起始密码子、长度异常值及反向互补方向。',
          ],
        },
        {
          title: '二、Clustal Omega 1.2.4 vs MUSCLE 5.2 量化评测',
          subtitle: '蛋白 MSA 高度稳健（F1 > 0.99），核酸直接 MSA 分歧显著（F1 ~0.80）',
          summary:
            '对同一套 21 条配对序列分别在蛋白和 mRNA 层面运行 Clustal Omega（默认 / --iter=3）与 MUSCLE 5.2，从列宽、完全保守位点数与柱对一致性（F1）三个维度定量对比。',
          keyPoints: [
            '蛋白层面高度收敛：Clustal 默认 524 列、Clustal `--iter=3` 520 列、MUSCLE 5.2 547 列，三种方案均稳定识别出 191 个完全保守位点，配对列一致性 F1 > 0.99。',
            'mRNA 层面分歧剧烈：Clustal 默认 2,438 列、Clustal `--iter=3` 2,401 列、MUSCLE 5.2 膨胀至 3,250 列，算法间 F1 跌至 ~0.80——根本原因是 UTR 高变区与非密码子约束引入大量移码空位。',
            '最佳实践：做编码区进化分析时，应先比对蛋白质再回译映射为密码子比对（Codon Alignment），切勿直接拿含 UTR 的全长 mRNA 裸跑 MSA。',
          ],
        },
        {
          title: '三、实验排雷：Clustal Omega `--hmm-in` 字节级相同假象与 HMMER 实证',
          subtitle: '别轻信命令行“没报错就生效”！',
          summary:
            '指导书常要求用 Pfam WD40 模型（PF00400.hmm）引导 Clustal Omega 比对，但实测发现 `--hmm-in=PF00400.hmm` 输出与默认无引导结果完全字节级一致。',
          keyPoints: [
            '假象定位：对 21 条同源度已很高的 FIE 蛋白，Clustal Omega 1.2.4 的 `--hmm-in` 仅作软引导且在本数据集上未改变任何一列，md5sum 与默认输出 100% 相同。',
            '真实验证方案：直接改用 HMMER 3.4 的 `hmmsearch` + `hmmalign` 对 PF00400.hmm 进行结构域定位与对齐，实测 17 条序列检出 5 个 WD40 repeat、4 条序列检出 4 个 WD40 repeat。',
            '结构域质量指标：全部 repeat 顺序单调性违背数为 0（0 monotonicity violations），且结构域内部空位率仅 0.3%–0.4%，确证比对在二级结构骨架上高度保真。',
          ],
        },
      ],
      formulas: [
        {
          name: 'Clustal Omega / MUSCLE 5 / HMMER 实操命令',
          expression: 'clustalo -i fie_21_prot.fa --iter=3 -o fie_clustal_i3.aln  |  muscle -align fie_21_prot.fa -output fie_muscle.aln',
          meaning: '分别运行迭代 3 次的 Clustal Omega 与 MUSCLE 5.2，再用 diff/md5sum 与 F1 指标评估差异。',
        },
        {
          name: 'HMMER 结构域验证命令',
          expression: 'hmmsearch --domtblout pf00400.domtbl PF00400.hmm fie_21_prot.fa && hmmalign -o fie_pf00400.sto PF00400.hmm fie_21_prot.fa',
          meaning: '用 PF00400.hmm 精确标定每条序列的 WD40 repeat 数量（4–5 个）与结构域内部空位率。',
        },
      ],
      tables: [
        {
          title: '21 条 FIE 配对序列多序列比对算法量化对比',
          columns: ['分子类型', '软件与参数', '比对总列数', '完全保守位点 / F1', '结论'],
          rows: [
            ['Protein (21 条)', 'Clustal Omega 1.2.4 (默认)', '524 列', '191 保守位点', '基准方案，速度快且干净'],
            ['Protein (21 条)', 'Clustal Omega (--iter=3)', '520 列', '191 保守位点 · F1 > 0.99', '迭代微调略收紧边缘空位'],
            ['Protein (21 条)', 'MUSCLE 5.2', '547 列', '191 保守位点 · F1 > 0.99', '核心域与 Clustal 高度一致'],
            ['mRNA (21 条)', 'Clustal Omega (默认 / iter=3)', '2,438 / 2,401 列', '与 MUSCLE F1 ~0.80', 'UTR 高变区引入大量空位'],
            ['mRNA (21 条)', 'MUSCLE 5.2', '3,250 列', '与 Clustal F1 ~0.80', '直接比对全长 mRNA 易产生移码空位'],
            ['WD40 结构域', 'HMMER hmmsearch + hmmalign', '17×5 + 4×4 repeats', '0 单调性违背 · 0.3–0.4% gap', '替代无效的 --hmm-in 完成精准验证'],
          ],
        },
      ],
      caseStudies: [
        {
          title: '为什么在报告中发现 `--hmm-in` 输出与默认完全相同反而是加分项？',
          tag: '可复现性审计',
          detail:
            '很多同学运行 `clustalo --hmm-in=PF00400.hmm` 后不对比文件哈希就直接写“HMM 引导显著改善了比对”。实际上通过字节级比对（diff/sha256）发现两者完全一致，再主动引入 HMMER `hmmsearch`/`hmmalign` 定量证明 WD40 repeat 边界（0.3–0.4% gap），才体现了真正的生物信息实证精神。',
        },
      ],
      reviewQuestions: [
        '为什么在构建 MSA 输入集时，必须限制序列 ID 长度 <=10 字符且剔除 NC_/NG_/NW_ 登录号？',
        '同一批 21 条同源基因，为什么蛋白比对的算法间一致性 F1 > 0.99，而直接比对 mRNA 的 F1 骤降至 ~0.80？',
        '如何检测 `clustalo --hmm-in` 是否真正改变了比对结果？若无变化应如何用 HMMER 验证结构域对齐质量？',
        '渐进比对（Progressive Alignment）的“Once a gap, always a gap”缺陷是如何通过迭代优化（--iter）缓解的？',
      ],
      quizzes: [
        {
          id: 'lab04-q1',
          question: '在对 21 条 FIE 基因做 mRNA 多序列比对前，为什么要坚决剔除 NC_、NG_、NW_ 开头的序列？',
          options: [
            '这些前缀代表 RNA 病毒序列',
            '它们是包含大量非编码内含子与基因间区的基因组/染色体序列，会彻底破坏 mRNA 多序列比对',
            'Clustal Omega 不支持字母 N 开头的序列名',
            '它们的碱基使用 U 而非 T',
          ],
          answerIndex: 1,
          explanation: 'NC_/NG_/NW_ 均为基因组级别序列，含数千至数万 bp 的内含子，与成熟 mRNA（NM_/XM_）混排会导致比对列宽爆炸和严重错配。',
        },
        {
          id: 'lab04-q2',
          question: '对比 Clustal Omega 与 MUSCLE 5.2 在 21 条 FIE 蛋白与 mRNA 上的表现，下列说法正确的是？',
          options: [
            'mRNA 比对的跨算法一致性高于蛋白比对',
            '蛋白层面跨算法 F1 > 0.99 且稳定检出 191 个完全保守位点，而直接比对 mRNA 的 F1 降至 ~0.80',
            'MUSCLE 5.2 的比对列数在两种分子上都比 Clustal Omega 更少',
            '两种软件在蛋白层面找不到任何共同保守位点',
          ],
          answerIndex: 1,
          explanation: '氨基酸序列 20 字母表信息量远高于 4 碱基且不受 UTR 与密码子移码干扰，因此蛋白 MSA 在不同算法间极其稳健。',
        },
        {
          id: 'lab04-q3',
          question: '发现 `clustalo --hmm-in=PF00400.hmm` 输出与默认结果字节级完全一致时，最严谨的验证方式是？',
          options: [
            '直接照抄“HMM 引导提升了比对精度”',
            '使用 HMMER 的 hmmsearch 与 hmmalign 独立标定每条序列的 PF00400 repeat 数量、顺序单调性与域内空位率',
            '删掉一半序列重新运行 Clustal Omega',
            '将 PF00400.hmm 改名为 .fasta 后拼进输入文件',
          ],
          answerIndex: 1,
          explanation: '用 HMMER 原生工具定量核验结构域命中（17×5 + 4×4 repeats、0 单调性违背、0.3–0.4% gap）才能客观证明结构域对齐质量。',
        },
      ],
      resources: [
        {
          label: '站内生信工具箱（MSA & 序列清洗）',
          type: 'labspace',
          target: '/bio-tools',
          note: '支持 FASTA 批量重命名、长度检查与多序列比对',
        },
        {
          label: 'EMBL-EBI Clustal Omega',
          type: 'external',
          target: 'https://www.ebi.ac.uk/jdispatcher/msa/clustalo',
          note: '官方在线多序列比对服务',
        },
      ],
      copilotPrompt:
        '请结合《生物信息学实验》实验四（多序列比对），帮我梳理 21 条配对 FASTA 的清洗规则、为什么编码区应“先蛋白比对再回译密码子”，以及如何用 HMMER 验证 WD40 结构域的对齐质量。',
    },
    {
      id: 'lab05',
      number: 5,
      interactiveLabType: 5,
      code: 'Lab 05',
      titleEn: 'Profile HMM Search & Phylogenetic Tree Reconstruction',
      titleZh: '实验五：HMM 模型搜索与系统发育树构建',
      pdfFileName: 'lab05-hmm-phylo.pdf',
      pdfUrl: '/apps/bioinfo/legacy-courses/bioinformatics-lab/lab05-hmm-phylo.pdf',
      slideCount: 3,
      estimatedMinutes: 120,
      tags: ['Profile HMM', 'hmmbuild', 'hmmsearch', 'MEGA 12', 'IQ-TREE 2', 'WAG+G4', 'FIE1 vs FIE2', '命名偏倚'],
      overview:
        '对比通用结构域模型 PF00400 与自建全长家族模型 ZmFIE1_family.hmm（LENG=379）的检索特异性；扩展 31 条代表序列矩阵，使用 MEGA-CC 12.1.4（NJ/ME/MP/ML/UPGMA）与 IQ-TREE 2（WAG+G4 / TIM3e+I+G4）构树，揭示 RefSeq `FIE1-like` 命名偏倚、空位删除策略与树根重定（reroot）支持值错位三大深层悖论。',
      sections: [
        {
          title: '一、通用域模型（PF00400）vs 全长自建家族模型（ZmFIE1_family）',
          subtitle: '从 2,544 条杂乱命中（含 37 条 TolB）到 1,361 条纯净家族（0 条 TolB）',
          summary:
            'Pfam 单一结构域模型只描述约 40 aa 的单个 WD40 repeat，特异性极差；用实验四 21 条高质量全长 MSA 通过 `hmmbuild` 自建家族 Profile HMM，才能精准捕获真正的 FIE 家族成员。',
          keyPoints: [
            'PF00400.hmm 检索结果：共命中 2,544 条，混入 37 条细菌 TolB β-螺旋桨蛋白，真正的玉米 ZmFIE1 竟跌至第 #1846 名！',
            '自建 ZmFIE1_family.hmm（模型长度 LENG = 379）：共检出 1,361 条，TolB 误检降至 0 条，核心 FIE 成员稳居排行榜第 #1–#5 名。',
            '方法论启示：寻找特定基因家族的远缘直系同源物时，“高质量种子 MSA → hmmbuild 自建全长 Profile → hmmsearch”在特异性与排序质量上全面碾压单一通用 Pfam 域。',
          ],
        },
        {
          title: '二、31 条序列矩阵构树：MEGA 12（5 种算法）vs IQ-TREE 2（最优模型）',
          subtitle: 'WAG+G4（蛋白）与 TIM3e+I+G4（密码子 DNA）一致性检验',
          summary:
            '在 21 条核心序列基础上加入远缘外类群（共 31 条），对比 `hmmalign`（2,061 列）、Clustal（2,319 列）与 MUSCLE（3,129 列）三种比对矩阵，再用 MEGA-CC 12.1.4 与 IQ-TREE 2 交叉验证拓扑结构。',
          keyPoints: [
            '最优替代模型选择（IQ-TREE 2 ModelFinder）：蛋白质矩阵选出 `WAG+G4`，密码子 DNA 矩阵选出 `TIM3e+I+G4`，两者主干分支（禾本科 FIE1 支、FIE2 支、双子叶支与外类群）拓扑高度吻合。',
            '基因复制（Gene Duplication）与物种分化（Speciation）节点判读：玉米 ZmFIE1 与 ZmFIE2 分属禾本科祖先复制事件产生的两大姐妹支，分别承载胚乳印记特化与广谱表达功能。',
            '重要发现——RefSeq `FIE1-like` 命名偏倚：系统发育树清晰揭示，原先标注为 `FIE1-like` 的多条禾本科序列（Or03–04、Or06–11）在演化位置上实则全部聚类在 FIE2 支中！证明不能盲信数据库自动注释名称，必须以系统发育树拓扑为金标准。',
          ],
        },
        {
          title: '三、系统发育分析三大深层逻辑陷阱剖析',
          subtitle: '空位处理悖论、Biopython 距离计算差异与 Reroot 支持值错位',
          summary:
            '实验五最容易在脚本自动化与参数默认项中“暗度陈仓”的三个计算生物学陷阱，必须逐一核验。',
          keyPoints: [
            '陷阱 1（Pairwise Deletion vs 全长 Identity 距离）：对含大段末端缺失的旁系同源对 Pa03+Pa04，Biopython `DistanceCalculator("identity")` 将双侧/单侧 gap 计入分母拉高距离，而 MEGA Pairwise Deletion 仅在双方均有残基的位点算距离，导致两套距离矩阵排序截然不同。',
            '陷阱 2（Biopython `root_with_outgroup()` Bootstrap 支持值错位）：Phylo 在内部节点重定树根时，节点 confidence 归属在无根边上容易偏移到错误子枝，发表级系统发育树应优先在 IQ-TREE 2 / MEGA / FigTree / iTOL 中规范定根并核对节点支持率。',
            '陷阱 3（UPGMA 分子钟假设违背）：当外类群或旁系同源支进化速率明显快于主支时，UPGMA 会因强行等距聚类产生长枝吸引/错误嵌套，不能替代 NJ/ML 用于进化关系推断。',
          ],
        },
      ],
      formulas: [
        {
          name: '自建全长 Profile HMM 与数据库搜索',
          expression: 'hmmbuild ZmFIE1_family.hmm fie_21_prot.aln && hmmsearch --tblout hits.tbl ZmFIE1_family.hmm target_db.fa',
          meaning: '从高质量全长 MSA 构建 LENG=379 的家族模型，彻底消除 PF00400 导致的 37 条 TolB 假阳性。',
        },
        {
          name: 'IQ-TREE 2 自动选模 + 1000 次超快自举构树',
          expression: 'iqtree2 -s fie_31_prot.aln -m MFP -bb 1000 -alrt 1000 -nt AUTO',
          meaning: '自动挑选最优蛋白替代模型（本实验选出 WAG+G4），同步输出 UFBoot 与 SH-aLRT 双重分支支持率。',
        },
      ],
      tables: [
        {
          title: 'PF00400 通用域模型 vs ZmFIE1_family 自建全长模型检索对比',
          columns: ['HMM 模型', '模型长度', '总命中数', 'TolB 误检数', 'ZmFIE1 排名', '结论'],
          rows: [
            ['Pfam PF00400.hmm', '~40 aa (单 WD40)', '2,544', '37 条', '#1846', '泛 WD40 重复域严重稀释特异性'],
            ['ZmFIE1_family.hmm', 'LENG = 379', '1,361', '0 条', '#1–#5 (FIE 家族)', '全长家族模型精准锁住目标同源家族'],
          ],
        },
        {
          title: '31 条序列系统发育矩阵与软件对比',
          columns: ['维度 / 工具', '核心配置 / 输出', '关键发现与注意事项'],
          rows: [
            ['比对矩阵列宽', 'hmmalign 2,061 / Clustal 2,319 / MUSCLE 3,129', '修剪低保守空位列后再构树可降低噪声'],
            ['MEGA-CC 12.1.4', 'NJ / ME / MP / ML / UPGMA 五法对比', 'UPGMA 因违背严格分子钟假设在异速支易失真'],
            ['IQ-TREE 2 (蛋白)', 'ModelFinder → WAG+G4 (UFBoot 1000)', '清晰分离 FIE1 支与 FIE2 支，揭穿 Or03-04/06-11 命名偏倚'],
            ['IQ-TREE 2 (密码子)', 'ModelFinder → TIM3e+I+G4', '与蛋白 ML 树主干拓扑一致，强化进化结论'],
          ],
        },
      ],
      caseStudies: [
        {
          title: 'RefSeq 写着 “FIE1-like”，为什么系统发育树却把它归进 FIE2 支？',
          tag: '注释偏倚纠正',
          detail:
            'NCBI 自动化注释流水线（Gnomon）常按最先提交或最高 BLAST 命中条目赋予 “FIE1-like” 描述，导致 Or03–04、Or06–11 等多条禾本科序列被贴上 FIE1-like 标签；但在 WAG+G4 与 TIM3e+I+G4 系统发育树中，它们以高自举支持率全部聚入 FIE2 支，直观证明了系统发育分析对纠正数据库命名偏倚的不可替代性。',
        },
      ],
      reviewQuestions: [
        '为什么用 Pfam PF00400.hmm 搜库时 ZmFIE1 掉到 #1846 名且混入 37 条 TolB，而自建 ZmFIE1_family.hmm（LENG=379）能将其拉回前 5 且 0 误检？',
        '如何从系统发育树上区分基因复制（Gene Duplication）节点与物种分化（Speciation）节点？',
        '解释为什么数据库注释为 “FIE1-like” 的序列（Or03–04、Or06–11）在 ML 树上实际属于 FIE2 支？',
        '对比 MEGA Pairwise Deletion 与 Biopython identity 距离在含大段空位序列（Pa03+Pa04）上的差异，并说明 `root_with_outgroup()` 为何可能引发支持值错位。',
      ],
      quizzes: [
        {
          id: 'lab05-q1',
          question: '使用自建全长模型 ZmFIE1_family.hmm（LENG=379）替代通用域模型 PF00400.hmm 搜库后，最显著的改进是？',
          options: [
            '命中总数从 2,544 翻倍至 5,000 以上',
            '细菌 TolB 误检从 37 条降至 0 条，真正 FIE 家族成员跃居 #1–#5 名',
            '不再需要输入多序列比对文件即可建库',
            '可以将蛋白质序列直接转换为 DNA 序列',
          ],
          answerIndex: 1,
          explanation: '全长家族 HMM 编码了多个 WD40 repeat 的相对间距与连接区保守特征，彻底排除了仅共享单一 β-螺旋桨折叠的 TolB 蛋白。',
        },
        {
          id: 'lab05-q2',
          question: '在 31 条序列的 IQ-TREE 2 蛋白（WAG+G4）与密码子（TIM3e+I+G4）系统发育树中，发现标注为 “FIE1-like” 的 Or03–04、Or06–11 全部高支持率聚入 FIE2 支，应如何下结论？',
          options: [
            'IQ-TREE 2 构树出错，应手动拖拽分支改回 FIE1 支',
            '以系统发育树拓扑为演化归属金标准，说明 RefSeq 自动化命名存在 “FIE1-like” 偏倚，这些序列实为 FIE2 直系同源物',
            '直接删除这些序列不写入实验报告',
            '改用 UPGMA 算法直到它们回到 FIE1 支',
          ],
          answerIndex: 1,
          explanation: '数据库自动描述文本（-like）常受历史优先命名影响，系统发育拓扑才是判定直系/旁系同源归属的可靠依据。',
        },
        {
          id: 'lab05-q3',
          question: '关于系统发育分析中的数据处理与脚本工具，下列哪项做法存在隐患？',
          options: [
            '在 IQ-TREE 2 中用 ModelFinder 自动选择最优替代模型（如 WAG+G4）',
            '在含明显异速进化外类群的数据上，直接使用 UPGMA 作为最终演化树',
            '检查 Biopython root_with_outgroup() 后的内部节点支持值是否发生边归属偏移',
            '对比蛋白 ML 树与密码子 DNA ML 树的主干分支一致性',
          ],
          answerIndex: 1,
          explanation: 'UPGMA 强依赖严格分子钟（所有支系等速进化）假设，面对异速外类群或旁系同源基因极易产生错误拓扑。',
        },
      ],
      resources: [
        {
          label: '站内生信工具箱（系统发育 & 树图）',
          type: 'labspace',
          target: '/bio-tools',
          note: '支持 Newick 树解析、进化树可视化与序列格式转换',
        },
        {
          label: 'IQ-TREE 2 官方文档',
          type: 'external',
          target: 'http://www.iqtree.org/doc/',
          note: 'ModelFinder 选模、UFBoot 自举与分区分析指南',
        },
        {
          label: 'HMMER 3.4 官方手册',
          type: 'external',
          target: 'http://hmmer.org/',
          note: 'hmmbuild / hmmsearch / hmmalign 全套参数说明',
        },
      ],
      copilotPrompt:
        '请结合《生物信息学实验》实验五（HMM 与系统发育分析），帮我梳理 PF00400 vs 自建全长 ZmFIE1_family.hmm 的差异、如何用 WAG+G4 系统发育树纠正 RefSeq FIE1-like 命名偏倚，以及 Pairwise Deletion 与树根重定的常见陷阱。',
    },
  ],
};
