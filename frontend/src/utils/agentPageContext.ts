/**
 * 全站 AI 副驾（Global Agent Copilot）页面上下文感知与事件总线。
 *
 * 为每个核心页面提供场景化的快捷提问与上下文摘要，并允许任意页面、
 * 命令面板（⌘K）或全局快捷键（⌘J / Ctrl+J）随时唤起全站 AI 副驾抽屉。
 */

export interface PageAgentQuickPrompt {
  label: string;
  prompt: string;
}

export interface PageAgentProfile {
  routePrefix: string;
  pageTitle: string;
  domain: string;
  quickPrompts: PageAgentQuickPrompt[];
}

export interface CopilotOpenDetail {
  prompt?: string;
  selectedText?: string;
  autoSend?: boolean;
}

export const COPILOT_EVENT = 'd509:agent-copilot';

export function openGlobalAgentCopilot(detail: CopilotOpenDetail = {}): void {
  window.dispatchEvent(new CustomEvent<CopilotOpenDetail>(COPILOT_EVENT, { detail }));
}

const PAGE_PROFILES: PageAgentProfile[] = [
  {
    routePrefix: '/genome-browser',
    pageTitle: '基因组与 SNP-index 浏览器',
    domain: '基因组 / QTL-seq',
    quickPrompts: [
      {
        label: 'Δ(SNP-index) 候选区间解读',
        prompt: '请结合 QTL-seq / BSA 原理，帮我分析当前基因组视图中的 Δ(SNP-index) 显著峰区间，并给出候选基因筛选与注释验证步骤。',
      },
      {
        label: '注释文件格式与轨道排查',
        prompt: '我在基因组浏览器中上传了 GFF3/GTF/BED/VCF 注释轨道，请说明常见染色体命名不一致或坐标偏移问题的排查方法。',
      },
      {
        label: '目标位点引物与扩增方案',
        prompt: '请根据我提取的目标基因/位点 FASTA 序列，给出 PCR/KASP 分子标记引物设计与退火温度优化建议。',
      },
    ],
  },
  {
    routePrefix: '/bio-nav',
    pageTitle: '生信资源导航',
    domain: '生信工具链',
    quickPrompts: [
      {
        label: '按实验场景推荐工具链',
        prompt: '请从 Awesome-Bioinformatics-CN 导航的 212 个生信工具中，为我的 RNA-seq / 重测序 / 单细胞分析任务推荐一套完整的标准流程工具链。',
      },
      {
        label: '比对与变异检测工具对比',
        prompt: '请对比常用序列比对（BWA-MEM2 / minimap2 / HISAT2）与变异检测工具（GATK / DeepVariant / bcftools）的适用场景与算力开销。',
      },
      {
        label: '生信数据库检索路径',
        prompt: '我想查询植物基因家族、表达谱与同源蛋白信息，请推荐优先使用的公共数据库及检索顺序。',
      },
    ],
  },
  {
    routePrefix: '/bioinfo',
    pageTitle: '生物信息学习平台（Bioinformatics 3123214）',
    domain: '生信课程与算法',
    quickPrompts: [
      {
        label: 'PAM vs BLOSUM 与双序列比对考点',
        prompt: '请结合《Bioinformatics (3123214)》第 2 章内容，对比 Needleman–Wunsch 与 Smith–Waterman、PAM 与 BLOSUM 矩阵的编号方向与考试易错点。',
      },
      {
        label: 'BLAST E-value 与系统发育建树对比',
        prompt: '请帮我系统梳理第 3–5 章核心难点：BLAST E-value 物理意义、PSI-BLAST 谱污染防范，以及 UPGMA/NJ/MP/ML/Bayesian 建树适用场景。',
      },
      {
        label: '基因组组装、GWAS 与 RNA-Seq 串讲',
        prompt: '请串联第 6–8 章高通量组学实战重点：OLC vs De Bruijn、GWAS LMM 校正与 Q-Q 图诊断、TPM vs RPKM 以及 DESeq2/GSEA 分析流程。',
      },
    ],
  },
  {
    routePrefix: '/bio-tools',
    pageTitle: '生信工具箱（23 模块 Golang 并发引擎）',
    domain: '序列 · 克隆 · 进化 · 测序',
    quickPrompts: [
      {
        label: 'OpenCloning 分子克隆与虚拟电泳方案',
        prompt: '请帮我规划质粒载体酶切、Gibson 组装或 Type IIS（BsaI）Golden Gate 无缝克隆方案，并核对虚拟凝胶电泳条带预期。',
      },
      {
        label: 'GJSON 质粒选区 sgRNA / ORF 与 Sanger 校验',
        prompt: '请基于当前 GJSON 质粒图谱选区设计的 SpCas9 sgRNA / ORF 引物与 Sanger .ab1 测序峰图比对结果，评估克隆阳性率与错配风险。',
      },
      {
        label: 'MCScanX 共线性、Ka/Ks 与三轨基因结构解读',
        prompt: '请结合 MCScanX Circos 共线性区块、Nei-Gojobori Ka/Ks 分化时间（Mya）及 Pfam/MEME 三轨基因结构，分析基因家族扩张与选择压力。',
      },
      {
        label: 'NGS FASTQ(.gz) 流式质控与 BioXMD 结构分析',
        prompt: '请根据 FASTQ(.gz) 流式 Q20/Q30 分布曲线或 BioXMD PDB/XVG 轨迹统计，给出质控过滤与下游分析建议。',
      },
    ],
  },
  {
    routePrefix: '/plot',
    pageTitle: 'PlotStudio 科研绘图',
    domain: '可视化 / 统计',
    quickPrompts: [
      {
        label: '期刊级图型与配色推荐',
        prompt: '请根据我的实验数据类型，推荐最符合 Nature/Plant Cell 审稿规范的图型、NPG/Lancet 配色方案与统计显著性标注方式。',
      },
      {
        label: '英文 Figure Legend 撰写',
        prompt: '请帮我撰写一段简洁规范的英文 Figure Legend，包含样本量 n、误差棒含义（SD/SEM）与统计检验方法（ANOVA / t-test）。',
      },
      {
        label: '异常值与统计检验选择',
        prompt: '请帮我判断实验分组数据应采用参数检验还是非参数检验（如 Mann-Whitney / Kruskal-Wallis），并说明多重校正方法。',
      },
    ],
  },
  {
    routePrefix: '/pdf',
    pageTitle: '原生 PDF 工具箱',
    domain: '论文与文档',
    quickPrompts: [
      {
        label: '提炼论文方法学与关键对照',
        prompt: '请帮我梳理这篇文献的核心科学问题、实验对照设计、关键统计结论及可复现的参数细节。',
      },
      {
        label: '生成组会文献汇报提纲',
        prompt: '请把我正在处理的论文内容整理为 5 分钟组会汇报提纲（背景 → 核心发现 → 方法亮点 → 局限与启发）。',
      },
      {
        label: '投稿附件合并规范检查',
        prompt: '请列出期刊投稿合并 Supplementary PDF 时的常见规范要求（书签、分辨率、字体嵌入与文件体积控制）。',
      },
    ],
  },
  {
    routePrefix: '/workbench',
    pageTitle: '个人科研工作台',
    domain: '任务与日程',
    quickPrompts: [
      {
        label: '本周实验任务优先级排期',
        prompt: '请结合我个人工作台当前的待办与实验计划，按紧急度与实验依赖关系梳理本周执行顺序。',
      },
      {
        label: '生成本周科研周报草稿',
        prompt: '请基于我最近的实验记录与完成任务，帮我起草一份结构清晰的实验室周报（本周进展、遇到问题、下周计划）。',
      },
      {
        label: '拆解复杂课题里程碑',
        prompt: '请帮我把当前课题拆解为可追踪的 2 周阶段目标与可执行待办项，并建议写入个人工作台。',
      },
    ],
  },
  {
    routePrefix: '/literature',
    pageTitle: '文献检索',
    domain: '文献调研',
    quickPrompts: [
      {
        label: '提炼检索式与关键词扩展',
        prompt: '请帮我优化当前的学术检索关键词（含同义词、MeSH/植物学标准术语与布尔组合），提高查全率与查准率。',
      },
      {
        label: '多篇文献观点对比表',
        prompt: '请帮我将选中的几篇文献按研究对象、核心机制、实验方法与结论差异整理为对比摘要。',
      },
      {
        label: '沉淀文献笔记到知识库',
        prompt: '请将这段文献摘要整理为结构化的实验室知识库卡片（背景、方法、结论、可借鉴点）。',
      },
    ],
  },
  {
    routePrefix: '/daily',
    pageTitle: '每日论文速递',
    domain: '前沿追踪',
    quickPrompts: [
      {
        label: '速览今日最值得精读论文',
        prompt: '请结合我的研究方向，筛选今日论文中最值得精读的 2–3 篇，并说明它们与课题的关联点。',
      },
      {
        label: '生成深度精读问题清单',
        prompt: '请针对我选中的这篇前沿论文，列出精读时必须核对的 5 个关键方法学与数据问题。',
      },
    ],
  },
  {
    routePrefix: '/knowledge',
    pageTitle: '实验室知识库',
    domain: '私有知识 RAG',
    quickPrompts: [
      {
        label: '检索实验室历史 Protocol',
        prompt: '请优先检索实验室私有知识库，查找与当前实验相关的历史 Protocol、试剂配方与常见避坑记录。',
      },
      {
        label: '整理标准化 SOP 模板',
        prompt: '请将这段实验操作步骤整理为实验室标准 SOP（目的、试剂耗材、操作步骤、质控点、安全注意事项）。',
      },
    ],
  },
  {
    routePrefix: '/latex',
    pageTitle: 'LaTeX 学术写作',
    domain: '论文排版',
    quickPrompts: [
      {
        label: '学术英文润色与降重',
        prompt: '请在不改变科学含义的前提下，将我选中的英文段落润色为更地道、简洁的顶级期刊学术表达。',
      },
      {
        label: '修复 LaTeX 编译报错',
        prompt: '请帮我排查当前 LaTeX 编译日志中的报错原因（宏包冲突、表格语法或参考文献 BibTeX 问题）并给出修复代码。',
      },
    ],
  },
  {
    routePrefix: '/seeds',
    pageTitle: '种质与材料库存',
    domain: '种质管理',
    quickPrompts: [
      {
        label: '排查低库存与补繁计划',
        prompt: '请帮我盘点当前低库存种质材料，并给出优先加代扩繁与田间种植规划建议。',
      },
      {
        label: '杂交组合与家系记录建议',
        prompt: '请帮我设计一套清晰的杂交组合命名规范与田间性状采集表字段。',
      },
    ],
  },
  {
    routePrefix: '/admin',
    pageTitle: '平台管理后台',
    domain: '系统与模型治理',
    quickPrompts: [
      {
        label: '核查 Magpie 隐私过滤策略',
        prompt: '请帮我评估当前 Magpie 模型转发与隐私过滤规则（密钥/PII/Fail-Closed/白名单），提出实验室合规加固建议。',
      },
      {
        label: '排查 Agent 配额与模型路由',
        prompt: '请说明如何合理规划实验室成员的 Agent 每日 Token 配额与 Magpie 多供应商故障转移路由组。',
      },
    ],
  },
];

const DEFAULT_PROFILE: PageAgentProfile = {
  routePrefix: '/',
  pageTitle: 'D509 科研工作台',
  domain: '全局科研助手',
  quickPrompts: [
    {
      label: '分析当前页面并给建议',
      prompt: '请结合我当前所在的页面与选中内容，快速总结重点并给出下一步科研操作建议。',
    },
    {
      label: '检索实验室知识库与文献',
      prompt: '请先检索实验室私有知识库，再结合公开文献帮我调研以下科研问题：',
    },
    {
      label: '规划今日实验与待办',
      prompt: '请帮我查看个人工作台待办并规划今天的科研任务优先级。',
    },
  ],
};

export function resolvePageAgentProfile(pathname: string): PageAgentProfile {
  const clean = pathname || '/';
  const hit = PAGE_PROFILES.find(
    (p) => clean === p.routePrefix || clean.startsWith(`${p.routePrefix}/`),
  );
  return hit ?? DEFAULT_PROFILE;
}
