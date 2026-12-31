import { Activity, lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useMvu, type Dispatch } from '../mvu/runtime';
import { createBioToolsModel, updateBioTools, type BioToolsCmd, type BioToolsMsg } from '../mvu/biotoolsMvu';
import {
  cancelBioJob,
  consumeBioToolsHandoff,
  enqueueBioJob,
  fetchBioJob,
  fetchBioQueue,
  fetchBioToolsEngineStatus,
  invokeBioTool,
  loadBioFavorites,
  loadBioRecent,
  saveBioFavorites,
  saveBioRecent,
  savePlotHandoff,
  triggerTextDownload,
  type BioJobStatus,
  type BioQueuePriority,
} from '../services/biotoolsGateway';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {useAuth} from '../app/AuthContext';
import {BIO_TASKS,BIO_COMMON,BIO_TOOL_TEXT,bioTaskOf} from '../components/bio/bioTaskCatalog';
import { handoffToAgent } from '../utils/agentHandoff';
import { palette } from '../theme/palette';
import {
  Alert,
  App,
  Button,
  Card,
  Col,
  Drawer,
  Empty,
  Flex,
  Form,
  Image,
  Input,
  Collapse,
  Grid,
  Pagination,
  Row,
  Segmented,
  Select,
  Spin,
  Statistic,
  Table,
  Tag,
  Typography,
  Upload,
} from 'antd';
import {
  CloudUploadOutlined,
  DownloadOutlined,
  ExperimentOutlined,
  FileTextOutlined,
  HistoryOutlined,
  ReloadOutlined,
  RocketOutlined,
  StarFilled,
  StarOutlined,
  StopOutlined,
  ThunderboltOutlined,
  UnorderedListOutlined,
} from '@ant-design/icons';
import PageShell from '../components/PageShell';
import { BioToolsIcon } from '../components/BrandIcons';
import ToolFieldInput, { type ToolField } from '../components/bio/ToolFieldInput';
const SnapGeneWorkbench=lazy(()=>import('../components/bio/SnapGeneWorkbench'));
import FileStoragePickerModal from '../components/FileStoragePickerModal';
import {
  CircosSyntenySvg,
  FastqStreamPreviewCard,
  GeneStructureTrackSvg,
  SangerTraceSvg,
  VectorMapEditorCard,
  VirtualGelSvg,
  type AIDesignResponse,
  type CircosVizData,
  type FastqStreamData,
  type GJSONFeature,
  type GJSONRecord,
  type GeneVisualTrack,
  type SangerMismatch,
  type SangerTraceData,
  type VirtualGelData,
} from '../components/bio/BioToolsVisualizers';

/**
 * 生信工具：融合对标 TBtools 的 Golang 原生并发计算引擎（23 个零 JVM 模块）
 * 与 Biopython / scikit-bio 经典序列、克隆、引物、比对建树、测序批处理能力。
 *
 * 严格遵循 MVU 与前后端隔离架构：本页面仅负责声明式渲染与 Msg 分发，
 * 所有 HTTP / CSRF / 下载 / 跨模块 handoff 均收敛于 services/biotoolsGateway.ts。
 */

type Tool = {
  id: string;
  name: string;
  group: string;
  /** 一句话说明这个工具解决什么问题 */
  summary: string;
  method: 'POST' | 'GET';
  path: string;
  fields: ToolField[];
  /** 是否由 LabGo 原生 Golang 并发引擎优先加速 */
  golangAccelerated?: boolean;
  /** 一键载入的科研示例参数 */
  sample?: Record<string, unknown>;
  /** 结果怎么渲染 */
  render?: 'json' | 'alignment' | 'plasmid' | 'tree';
  /** 需要上传文件（multipart）的工具 */
  upload?: { field: string; accept: string; hint: string };
  /** 教材式的用法提示 */
  tip?: string;
};

const MOLECULE_OPTIONS = [
  { label: 'DNA', value: 'dna' },
  { label: 'RNA', value: 'rna' },
  { label: '蛋白', value: 'protein' },
];

const TOOLS: Tool[] = [
  {
    id: 'tbtools_fasta_stats',
    name: 'FASTA 组装质控（N50/L50）',
    group: 'TBtools 基因组',
    golangAccelerated: true,
    summary: 'Golang 原生流式解析：毫秒级统计序列数、总碱基、N50/L50、N90/L90 与 GC%，直出 PlotStudio 柱状图数据',
    method: 'POST',
    path: '/api/biotools/tbtools/fasta-stats',
    fields: [
      { name: 'fasta', label: 'FASTA 序列', kind: 'textarea', placeholder: '>contig1\nATGC...\n>contig2\nGGCC...' },
    ],
    sample: {
      fasta:
        '>ZmChr1_ctg01\nATGCGATCGGCTAGCTGATCGATCGATCGATCGGCTAGCTGATCGGCCGCGCATGCGATCGGCTAGCTGATCGATCGATCGATCGGCTAGCTGATCGGCCGCGC\n>ZmChr1_ctg02\nGGGCCCAAATTTGGGCCCAAATTTGGGCCCAAATTTGGGCCCAAATTTGGGCCCAAATTT\n>ZmChr1_ctg03\nATATATATATATGCGCGCGCGCATATATATATATGCGCGC\n',
    },
    tip: '对标 TBtools Fasta Stats，由 LabGo 原生引擎零 JVM 执行。',
  },
  {
    id: 'tbtools_fasta_extract',
    name: 'FASTA 批量提取 / 重命名',
    group: 'TBtools 基因组',
    golangAccelerated: true,
    summary: '按基因 ID 列表批量提取、反选排除或一键重命名 FASTA 序列，并精准报告缺失 ID',
    method: 'POST',
    path: '/api/biotools/tbtools/fasta-extract',
    fields: [
      { name: 'fasta', label: '源 FASTA 序列', kind: 'textarea', placeholder: '>Zm00001eb001\nATGCGATCG...\n>Zm00001eb002\nTTAGCG...' },
      { name: 'ids', label: '目标 ID 列表（支持 "旧ID 新ID" 重命名）', kind: 'textarea', placeholder: 'Zm00001eb001 ZmRA3_1' },
      { name: 'exclude', label: '反选（排除列表中的 ID）', kind: 'switch', value: false },
    ],
    sample: {
      fasta:
        '>Zm00001eb312340\nATGGCTCGTTCCGATCGATCGATGCTAG\n>Zm00001eb054440\nATGCCCGGAATTCGGCTAGCTAA\n>Zm00001eb001020\nATGAAATTTGGGCCCAAATAA\n',
      ids: 'Zm00001eb312340 ZmRA3\nZm00001eb054440 ZmTB1\nZm00001eb999999',
      exclude: false,
    },
    tip: '结果可直接一键复制或下载 FASTA，或转交 AI 科研助手解读。',
  },
  {
    id: 'tbtools_fasta_manipulate',
    name: 'FASTA 批量清洗变换',
    group: 'TBtools 基因组',
    golangAccelerated: true,
    summary: '对标 TBtools Fasta Manipulate：反向互补、标准密码子翻译、去 gap、U/T 互转、去重、按长排序与长度/GC 过滤',
    method: 'POST',
    path: '/api/biotools/tbtools/fasta-manipulate',
    fields: [
      {
        name: 'operation',
        label: '批量操作',
        kind: 'select',
        value: 'revcomp',
        options: [
          { label: '反向互补 (revcomp)', value: 'revcomp' },
          { label: 'CDS 翻译为蛋白 (translate)', value: 'translate' },
          { label: '去除比对空位 Gap (degap)', value: 'degap' },
          { label: 'RNA U → DNA T (u2t)', value: 'u2t' },
          { label: 'DNA T → RNA U (t2u)', value: 't2u' },
          { label: '全转大写 (uppercase)', value: 'uppercase' },
          { label: '按 ID 去重 (dedup_id)', value: 'dedup_id' },
          { label: '按序列去重 (dedup_seq)', value: 'dedup_seq' },
          { label: '按长度降序 (sort_len_desc)', value: 'sort_len_desc' },
          { label: '按长度升序 (sort_len_asc)', value: 'sort_len_asc' },
          { label: '长度与 GC% 过滤 (filter)', value: 'filter' },
        ],
      },
      { name: 'fasta', label: 'FASTA 序列', kind: 'textarea', placeholder: '>seq1\nATGGCCCGCTAA...' },
      { name: 'min_len', label: '最短长度（filter 模式）', kind: 'number', min: 0 },
      { name: 'max_len', label: '最长长度（filter 模式）', kind: 'number', min: 0 },
      { name: 'min_gc', label: 'GC% 下限（filter 模式）', kind: 'number', min: 0, max: 100 },
      { name: 'max_gc', label: 'GC% 上限（filter 模式）', kind: 'number', min: 0, max: 100 },
      { name: 'id_prefix', label: '统一添加 ID 前缀（可空）', kind: 'text', placeholder: 'Zm_' },
      { name: 'wrap_width', label: '每行折行宽度（0=单行）', kind: 'number', value: 60, min: 0 },
      { name: 'keep_stop_aa', label: '翻译时保留终止符 *', kind: 'switch', value: false },
    ],
    sample: {
      operation: 'translate',
      fasta: '>ZmRA3_CDS\nATGGCCCGCTTCGACGAGCTGATCTGA\n>ZmKN1_CDS\nATGAAGGTCCTGGCCGGCATCGTGTAA\n',
      id_prefix: 'Pro_',
      wrap_width: 60,
      keep_stop_aa: false,
    },
  },
  {
    id: 'tbtools_gff3_extract',
    name: 'GFF3/GTF 基因结构与 CDS 提取',
    group: 'TBtools 基因组',
    golangAccelerated: true,
    summary: '对标 TBtools GXF Sequences Extract：解析 GFF3/GTF 9 列注释，自动按正负链剪接外显子提取 CDS、蛋白、启动子或基因结构表',
    method: 'POST',
    path: '/api/biotools/tbtools/gff3-extract',
    fields: [
      {
        name: 'mode',
        label: '提取模式',
        kind: 'select',
        value: 'cds',
        options: [
          { label: '剪接 CDS 核酸序列 (cds)', value: 'cds' },
          { label: '剪接 CDS 并翻译蛋白 (protein)', value: 'protein' },
          { label: '基因上游启动子 (promoter)', value: 'promoter' },
          { label: '仅解析外显子/长度基因结构 (gene_structure)', value: 'gene_structure' },
        ],
      },
      { name: 'upstream', label: '启动子上游长度（bp）', kind: 'number', value: 2000, min: 10, max: 20000 },
      { name: 'gene_ids', label: '限定基因/转录本 ID（留空=全部）', kind: 'text', placeholder: 'ZmRA3, ZmTB1' },
      { name: 'genome_fasta', label: '参考基因组 FASTA', kind: 'textarea', placeholder: '>chr7\nATGC...' },
      { name: 'gff3', label: 'GFF3 / GTF 注释文本', kind: 'textarea', placeholder: 'chr7\tB73\tmRNA\t10\t40\t.\t+\t.\tID=tx1;Parent=ZmRA3' },
    ],
    sample: {
      mode: 'cds',
      upstream: 15,
      gene_ids: '',
      genome_fasta: '>chr7\nAAAAATATAACGTCCATGGCCCGCTTTTAAAAGACGAGCTGATCTGA\n',
      gff3: 'chr7\tB73v5\tmRNA\t16\t47\t.\t+\t.\tID=ZmRA3.T01;Parent=ZmRA3\nchr7\tB73v5\tCDS\t16\t24\t.\t+\t0\tID=cds1;Parent=ZmRA3.T01\nchr7\tB73v5\tCDS\t33\t47\t.\t+\t0\tID=cds2;Parent=ZmRA3.T01\n',
    },
    tip: '自动支持负链反向互补剪接，输出 PlotStudio 柱状图 CSV 对比不同转录本的外显子数与 CDS 长度。',
  },
  {
    id: 'tbtools_promoter_extract',
    name: '基因上游启动子提取',
    group: 'TBtools 基因组',
    golangAccelerated: true,
    summary: '依据染色体坐标自动区分正负链（负链自动反向互补）提取基因上游启动子序列',
    method: 'POST',
    path: '/api/biotools/tbtools/promoter-extract',
    fields: [
      { name: 'upstream', label: '上游长度（bp）', kind: 'number', value: 2000, min: 10, max: 20000 },
      { name: 'genome_fasta', label: '染色体 / Contig FASTA', kind: 'textarea', placeholder: '>chr1\nATGCGATCG...' },
      { name: 'coords', label: '基因坐标（chr start end strand gene_id）', kind: 'textarea', placeholder: 'chr1 50 120 + ZmRA3' },
    ],
    sample: {
      upstream: 12,
      genome_fasta: '>chr7\nGCTATAAAACGTTTAGCGGCTAGCTAGGCCACGTCCATAAAT\n',
      coords: 'chr7 13 24 + ZmRA3\nchr7 13 24 - ZmSPL14\n',
    },
  },
  {
    id: 'tbtools_motif_scan',
    name: '顺式作用元件 / Motif 并行扫描',
    group: 'TBtools 基因组',
    golangAccelerated: true,
    summary: 'Goroutine 多核并行 + IUPAC 位掩码加速：毫秒级扫描数百条启动子正负链顺式元件，直出热图矩阵',
    method: 'POST',
    path: '/api/biotools/tbtools/motif-scan',
    fields: [
      { name: 'fasta', label: '启动子 FASTA', kind: 'textarea', placeholder: '>ZmRA3_prom\nTATAAAACGTCCGAC...' },
      { name: 'motifs', label: 'Motif 列表（每行：名称 序列）', kind: 'textarea', placeholder: 'TATA_box TATAWAW\nABRE ACGT\nDRE CCGAC' },
      { name: 'both_strands', label: '同时扫描负链（反向互补）', kind: 'switch', value: true },
    ],
    sample: {
      fasta:
        '>ZmRA3_prom\nGGTATAAAAGGCACGTGGCCGACTT\n>ZmTB1_prom\nCCCACGTACGTTATAATATCCGAC\n>ZmKN1_prom\nGGGGCCCCATATATAGGGG\n',
      motifs: 'TATA_box TATAWAW\nABRE ACGT\nDRE CCGAC\nG_box CACGTG\n',
      both_strands: true,
    },
  },
  {
    id: 'tbtools_protein_batch',
    name: '蛋白理化性质批量计算（ProtParam）',
    group: 'TBtools 基因组',
    golangAccelerated: true,
    summary: '对标 TBtools Protein Parameter Calc：Goroutine 并行批量算 MW(kDa)、Bjellqvist pI、GRAVY、脂肪系数、芳香性与 280nm 消光系数',
    method: 'POST',
    path: '/api/biotools/tbtools/protein-batch',
    fields: [
      { name: 'fasta', label: '蛋白质多序列 FASTA', kind: 'textarea', placeholder: '>ZmRA3\nMKTAYIAKQRQISFVKSHFSRQ...' },
    ],
    sample: {
      fasta:
        '>ZmRA3_TPP\nMKTAYIAKQRQISFVKSHFSRQLEERLGLIEVQAPILSRVGDGTQDNLSGAEKAVQVKVKALPDAQFEVVHSLAKWKRQQIAAALE\n>ZmTB1_TCP\nMDSPFSSPPQHHQQQQQQKDRHSKICTGAGGRDRRMRLSLDVARKFFALQDMLGFDKASKTVQWLLNTSKAAIQEIMAD\n>ZmKN1_HD\nMEEITQHYHRLLSAYVNCQKVGAPPEVVAKLEEACAASAAAAAGGGGAKKKGKLPKEARQQLLSWWDQHYKWPYPSETQKVALAESTGLDLKQINNWFINQRKRHWKPSE\n',
    },
    tip: '结果自动生成 MW vs pI 散点图 CSV，可直接点击「送去 PlotStudio 绘图」。',
  },
  {
    id: 'tbtools_table_merge',
    name: '表达矩阵与注释表合并',
    group: 'TBtools 基因组',
    golangAccelerated: true,
    summary: '哈希索引连接两张 CSV/TSV 表（left / inner / outer），输出 TSV 与 PlotStudio 热图 CSV',
    method: 'POST',
    path: '/api/biotools/tbtools/table-merge',
    fields: [
      { name: 'key', label: '关联键列名', kind: 'text', value: 'gene' },
      {
        name: 'how',
        label: '合并方式',
        kind: 'select',
        value: 'left',
        options: [
          { label: '左连接 (left)', value: 'left' },
          { label: '内连接 (inner)', value: 'inner' },
          { label: '全外连接 (outer)', value: 'outer' },
        ],
      },
      { name: 'left_table', label: '左表（CSV/TSV，如表达矩阵）', kind: 'textarea', placeholder: 'gene,WT,Mut\nZmRA3,12.4,38.1' },
      { name: 'right_table', label: '右表（CSV/TSV，如功能注释）', kind: 'textarea', placeholder: 'gene,annotation\nZmRA3,Trehalose-6-phosphate phosphatase' },
    ],
    sample: {
      key: 'gene',
      how: 'left',
      left_table: 'gene,WT_Ear,ra3_Ear\nZmRA3,18.5,0.4\nZmTB1,24.2,26.1\nZmKN1,42.0,55.8\n',
      right_table: 'gene\tpathway\nZmRA3\tTrehalose_Signaling\nZmKN1\tMeristem_Maintenance\n',
    },
  },
  {
    id: 'tbtools_venn_sets',
    name: 'Venn / 多集合交并分析',
    group: 'TBtools 基因组',
    golangAccelerated: true,
    summary: '对标 TBtools Venn / UpSet：一键计算 2~6 组差异基因的核心交集、各组独有基因与两两 Jaccard 相似系数',
    method: 'POST',
    path: '/api/biotools/tbtools/venn-sets',
    fields: [
      {
        name: 'sets_text',
        label: '基因集合（支持 ">组名" 分段或 "组名: g1,g2" 格式）',
        kind: 'textarea',
        placeholder: '>Drought_DEG\nZmRA3\nZmDREB1\n>Salt_DEG\nZmRA3\nZmSOS1',
      },
    ],
    sample: {
      sets_text:
        '>Drought_DEG\nZmRA3\nZmDREB2A\nZmNAC111\nZmABF2\nZmTPP4\n>Salt_DEG\nZmRA3\nZmSOS1\nZmNHX1\nZmABF2\n>Cold_DEG\nZmRA3\nZmCBF1\nZmDREB2A\nZmCOR15\n',
    },
  },
  {
    id: 'tbtools_enrichment_ora',
    name: 'GO / KEGG 超几何富集分析',
    group: 'TBtools 基因组',
    golangAccelerated: true,
    summary: '对标 TBtools GO/KEGG Enrich：纯 Go 对数 Gamma 精确超几何检验 + BH-FDR 校正 + Rich Factor，直出富集气泡图数据',
    method: 'POST',
    path: '/api/biotools/tbtools/enrichment-ora',
    fields: [
      { name: 'p_adjust_cutoff', label: 'FDR 显著性阈值', kind: 'number', value: 0.05, min: 0.0001, max: 1 },
      { name: 'foreground_genes', label: '前景差异基因列表（换行/逗号分隔）', kind: 'textarea', placeholder: 'ZmRA3\nZmTPP4\nZmTPS1' },
      {
        name: 'background_table',
        label: '背景 GO/KEGG 注释表（gene_id<Tab>term_id<Tab>term_name）',
        kind: 'textarea',
        placeholder: 'ZmRA3\tGO:0005992\tTrehalose_biosynthesis',
      },
    ],
    sample: {
      p_adjust_cutoff: 0.05,
      foreground_genes: 'ZmRA3\nZmTPP4\nZmTPS1\nZmTPS6\nZmDREB2A',
      background_table: [
        'ZmRA3\tGO:0005992\tTrehalose_biosynthetic_process',
        'ZmTPP4\tGO:0005992\tTrehalose_biosynthetic_process',
        'ZmTPS1\tGO:0005992\tTrehalose_biosynthetic_process',
        'ZmTPS6\tGO:0005992\tTrehalose_biosynthetic_process',
        'ZmDREB2A\tGO:0009414\tResponse_to_water_deprivation',
        'ZmNAC111\tGO:0009414\tResponse_to_water_deprivation',
        'ZmABF2\tGO:0009414\tResponse_to_water_deprivation',
        'ZmSOS1\tGO:0006814\tSodium_ion_transport',
        'ZmNHX1\tGO:0006814\tSodium_ion_transport',
        'ZmCESA1\tGO:0030244\tCellulose_biosynthetic_process',
        'ZmCESA3\tGO:0030244\tCellulose_biosynthetic_process',
        'ZmCESA6\tGO:0030244\tCellulose_biosynthetic_process',
        'ZmRBCS1\tGO:0015979\tPhotosynthesis',
        'ZmPSBA\tGO:0015979\tPhotosynthesis',
        'ZmLHCB1\tGO:0015979\tPhotosynthesis',
      ].join('\n'),
    },
    tip: '结果自动产出 Rich Factor / -log10(FDR) 散点气泡图 CSV，可一键送入 PlotStudio 出图。',
  },
  {
    id: 'tbtools_expr_normalize',
    name: '表达矩阵标准化（CPM/TPM/Z-score）',
    group: 'TBtools 基因组',
    golangAccelerated: true,
    summary: '对标 TBtools Heatmap 预处理：支持原始 Counts 转 CPM / TPM、Log2(x+1) 与按行 Z-score 标准化，直接送热图绘制',
    method: 'POST',
    path: '/api/biotools/tbtools/expr-normalize',
    fields: [
      {
        name: 'method',
        label: '标准化方法',
        kind: 'select',
        value: 'tpm',
        options: [
          { label: 'TPM（需含 length_bp 列）', value: 'tpm' },
          { label: 'CPM（每百万读段计数）', value: 'cpm' },
          { label: 'Log2(x + 1) 对数变换', value: 'log2p1' },
          { label: '行 Z-score（热图聚类推荐）', value: 'zscore' },
        ],
      },
      {
        name: 'matrix',
        label: '表达矩阵（CSV 或 TSV；TPM 模式请包含 length_bp 列）',
        kind: 'textarea',
        placeholder: 'gene,length_bp,CK_1,CK_2,Treat_1,Treat_2\nZmRA3,1250,120,135,480,510',
      },
    ],
    sample: {
      method: 'tpm',
      matrix:
        'gene,length_bp,Ear_V5,Ear_V7,Tassel_V7,Leaf_V7\nZmRA3,1250,420,980,610,12\nZmTB1,1100,150,210,85,340\nZmKN1,1480,860,720,540,18\nZmGAPDH,1020,1200,1180,1240,1150\n',
    },
  },
  {
    id: 'bioxmd_pdb_stats',
    name: 'PDB 蛋白结构解析（Rg / 二硫键）',
    group: 'BioXMD 结构/MD',
    golangAccelerated: true,
    summary: 'Golang 原生解析 PDB 坐标，计算回转半径 Rg、B-factor 柔性分布、二硫键候选并提取各链 FASTA',
    method: 'POST',
    path: '/api/biotools/bioxmd/pdb-stats',
    fields: [
      { name: 'pdb', label: 'PDB 结构文本', kind: 'textarea', placeholder: '粘贴 ATOM 记录...' },
    ],
    sample: {
      pdb: [
        'ATOM      1  CA  CYS A   1       0.000   0.000   0.000  1.00 18.50           C',
        'ATOM      2  SG  CYS A   1       1.000   0.000   0.000  1.00 19.20           S',
        'ATOM      3  CA  ALA A   2       3.800   0.500   0.000  1.00 26.40           C',
        'ATOM      4  CA  CYS A   3       2.100   0.000   0.000  1.00 20.10           C',
        'ATOM      5  SG  CYS A   3       3.020   0.000   0.000  1.00 21.00           S',
      ].join('\n'),
    },
    tip: '提取的蛋白链 FASTA 可一键用于多序列比对或转交 AI 助手分析结构域。',
  },
  {
    id: 'bioxmd_xvg_analyze',
    name: 'GROMACS .xvg 轨迹分析（RMSD/RMSF）',
    group: 'BioXMD 结构/MD',
    golangAccelerated: true,
    summary: 'Golang 原生解析 GROMACS .xvg 轨迹指标，自动统计全局与后半段稳态均值±SD，并输出 PlotStudio 折线图 CSV',
    method: 'POST',
    path: '/api/biotools/bioxmd/xvg-analyze',
    fields: [
      { name: 'xvg', label: 'GROMACS .xvg 数据文本', kind: 'textarea', placeholder: '@ title "Backbone RMSD"\n0.0 0.00\n10.0 0.18\n20.0 0.21' },
    ],
    sample: {
      xvg: [
        '# GROMACS Backbone RMSD',
        '@    title "ZmRA3 Backbone RMSD (100 ns)"',
        '@    xaxis  label "Time (ns)"',
        '@    yaxis  label "RMSD (nm)"',
        '0.0   0.000',
        '20.0  0.145',
        '40.0  0.192',
        '60.0  0.211',
        '80.0  0.208',
        '100.0 0.214',
      ].join('\n'),
    },
  },
  {
    id: 'sequence_analyze',
    name: '序列分析',
    group: '序列',
    summary: '一次给出长度 / GC / 反向互补 / 转录 / 三框翻译 / 分子量与等电点',
    method: 'POST',
    path: '/api/biotools/sequence/analyze',
    fields: [
      { name: 'sequence', label: '序列', kind: 'textarea', placeholder: 'ATGGCT...（可带 FASTA 头，自动去掉）' },
      { name: 'molecule', label: '分子类型', kind: 'select', value: 'dna', options: MOLECULE_OPTIONS },
      { name: 'frame', label: '算理化参数用哪个读框', kind: 'number', value: 1, min: 1, max: 3, hint: '三个读框的翻译都会返回' },
    ],
    tip: '粘进引物/基因序列就能看到三框翻译，先判断读框再往下做克隆。',
  },
  {
    id: 'orf',
    name: 'ORF 预测',
    group: '序列',
    summary: '六个读框里找开放阅读框，按最短氨基酸数过滤',
    method: 'POST',
    path: '/api/biotools/orf',
    fields: [
      { name: 'sequence', label: '序列', kind: 'textarea', placeholder: 'ATGGCT...' },
      { name: 'min_aa', label: '最短长度（aa）', kind: 'number', value: 50, min: 1 },
      { name: 'genetic_code', label: '遗传密码表', kind: 'select', value: 1, options: [{ label: '标准（1）', value: 1 }, { label: '线粒体（2）', value: 2 }] },
    ],
  },
  {
    id: 'gc_window',
    name: 'GC / 滑窗 / k-mer',
    group: '序列',
    summary: '滑动窗口 GC 曲线与 k-mer 频次，用来看序列组成是否异常',
    method: 'POST',
    path: '/api/biotools/gc/window',
    fields: [
      { name: 'sequence', label: '序列', kind: 'textarea' },
      { name: 'window', label: '窗口（bp）', kind: 'number', value: 100, min: 1 },
      { name: 'step', label: '步长（bp）', kind: 'number', value: 20, min: 1 },
      { name: 'k', label: 'k-mer 长度', kind: 'number', value: 4, min: 1, max: 8 },
    ],
  },
  {
    id: 'seq3_convert',
    name: '单/三字母 + 专利格式',
    group: '序列',
    summary: '氨基酸单字母↔三字母互转，并按专利要求分组排版',
    method: 'POST',
    path: '/api/biotools/seq3/convert',
    fields: [
      { name: 'sequence', label: '序列', kind: 'textarea', placeholder: 'MKVLAAG... 或 Met Lys Val' },
      { name: 'direction', label: '方向', kind: 'select', value: '1to3', options: [{ label: '单字母 → 三字母', value: '1to3' }, { label: '三字母 → 单字母', value: '3to1' }] },
      { name: 'patent_offset', label: '专利起始位移', kind: 'select', value: 0, options: [{ label: '0', value: 0 }, { label: '1', value: 1 }, { label: '2', value: 2 }] },
      { name: 'group_per_line', label: '每行分组排列', kind: 'switch', value: true },
    ],
  },
  {
    id: 'format_convert',
    name: '格式互转',
    group: '序列',
    summary: 'GenBank / FASTA / EMBL 互转（保留注释与序列）',
    method: 'POST',
    path: '/api/biotools/format/convert',
    fields: [
      { name: 'text', label: '序列文本', kind: 'textarea', placeholder: '把一个或多个记录的全文粘进来' },
      { name: 'from', label: '源格式', kind: 'select', value: 'genbank', options: [{ label: 'GenBank', value: 'genbank' }, { label: 'FASTA', value: 'fasta' }, { label: 'EMBL', value: 'embl' }] },
      { name: 'to', label: '目标格式', kind: 'select', value: 'fasta', options: [{ label: 'FASTA', value: 'fasta' }, { label: 'GenBank', value: 'genbank' }, { label: 'EMBL', value: 'embl' }] },
    ],
  },
  {
    id: 'cds_extract',
    name: 'CDS 提取',
    group: '克隆',
    summary: '从 GenBank 注释或按坐标区间提取编码序列并翻译',
    method: 'POST',
    path: '/api/biotools/cds/extract',
    fields: [
      { name: 'record', label: 'GenBank/EMBL 记录', kind: 'textarea', placeholder: '带 CDS 注释的 plasmid 记录' },
      { name: 'feature_type', label: '注释类型', kind: 'text', value: 'CDS' },
      { name: 'ids', label: '只要这些基因（留空=全部）', kind: 'list', hint: '逗号或换行分隔' },
    ],
  },
  {
    id: 'restriction',
    name: '限制性内切酶',
    group: '克隆',
    summary: '常用酶切位点、单切酶、不切酶——设计克隆方案前先看这张表',
    method: 'POST',
    path: '/api/biotools/restriction',
    fields: [
      { name: 'sequence', label: '序列', kind: 'textarea' },
      { name: 'enzymes', label: '限定酶（留空=内置 30 种）', kind: 'list', placeholder: 'EcoRI, BamHI' },
      { name: 'circular', label: '环状质粒', kind: 'switch', value: false },
    ],
    tip: '单切酶才适合单酶切线性化；双切酶要注意位点间距是否够跑胶。',
  },
  {
    id: 'vector_trim',
    name: '去载体序列',
    group: '克隆',
    summary: '把测序读段里的载体/接头片段比对出来并去掉',
    method: 'POST',
    path: '/api/biotools/vector/trim',
    fields: [
      { name: 'read', label: '测序读段', kind: 'textarea' },
      { name: 'vector', label: '载体序列', kind: 'textarea', placeholder: '载体或接头的参考序列' },
      { name: 'min_score', label: '最低匹配分', kind: 'number', value: 40, min: 1 },
    ],
  },
  {
    id: 'plasmid_map',
    name: '质粒图谱',
    group: '克隆',
    summary: '按 GenBank 注释直接画出环状/线状质粒图谱',
    method: 'POST',
    path: '/api/biotools/plasmid/map',
    render: 'plasmid',
    fields: [
      { name: 'record', label: 'GenBank 记录', kind: 'textarea', placeholder: 'LOCUS ... 带 feature 注释' },
      { name: 'topology', label: '拓扑', kind: 'select', value: 'circular', options: [{ label: '环状', value: 'circular' }, { label: '线状', value: 'linear' }] },
      { name: 'title', label: '标题（可空）', kind: 'text' },
    ],
  },
  {
    id: 'protein_params',
    name: '蛋白理化参数',
    group: '蛋白与引物',
    summary: '分子量 / 等电点 / GRAVY / 芳香性 / 不稳定指数 / 消光系数',
    method: 'POST',
    path: '/api/biotools/protein/params',
    fields: [{ name: 'sequence', label: '氨基酸序列', kind: 'textarea', placeholder: 'MKVLAAGIVGL...' }],
  },
  {
    id: 'primer_tm',
    name: '引物 Tm',
    group: '蛋白与引物',
    summary: 'Wallace / GC / 最近邻三种算法算解链温度',
    method: 'POST',
    path: '/api/biotools/primer/tm',
    fields: [
      { name: 'sequence', label: '引物序列', kind: 'textarea' },
      { name: 'method', label: '算法', kind: 'select', value: 'nn', options: [{ label: '最近邻 (NN)', value: 'nn' }, { label: 'GC 公式', value: 'gc' }, { label: 'Wallace', value: 'wallace' }] },
      { name: 'na_mM', label: 'Na⁺ (mM)', kind: 'number', value: 50, min: 0 },
      { name: 'primer_mM', label: '引物 (mM)', kind: 'number', value: 0.25, min: 0 },
    ],
    tip: '设计 qPCR 引物时用 NN 算法，与实际退火温度更接近。',
  },
  {
    id: 'primer_dilution',
    name: '引物稀释换算',
    group: '蛋白与引物',
    summary: '母液→工作液的取液量，给了 OD/质量时连母液浓度一起算',
    method: 'POST',
    path: '/api/biotools/primer/dilution',
    fields: [
      { name: 'stock_um', label: '母液浓度 (µM)', kind: 'number', value: 100, min: 0 },
      { name: 'working_um', label: '工作液浓度 (µM)', kind: 'number', value: 10, min: 0 },
      { name: 'volume_ul', label: '要配的体积 (µL)', kind: 'number', value: 1000, min: 1 },
      { name: 'mass_od', label: 'OD/质量（可空）', kind: 'number', min: 0, hint: '合成单上的 OD260 或 nmol 数' },
    ],
  },
  {
    id: 'align_pairwise',
    name: '双序列比对',
    group: '比对与进化',
    summary: '全局 / 局部 / 半全局比对，给比对串、一致度与空位数',
    method: 'POST',
    path: '/api/biotools/align/pairwise',
    render: 'alignment',
    fields: [
      { name: 'query', label: 'Query', kind: 'textarea' },
      { name: 'reference', label: 'Reference', kind: 'textarea' },
      { name: 'mode', label: '模式', kind: 'select', value: 'global', options: [{ label: '全局 (global)', value: 'global' }, { label: '局部 (local)', value: 'local' }, { label: '半全局 (semiglobal)', value: 'semiglobal' }] },
      { name: 'match', label: '匹配得分', kind: 'number', value: 2 },
      { name: 'mismatch', label: '错配罚分', kind: 'number', value: -1 },
      { name: 'gap_open', label: '开罚分', kind: 'number', value: -2 },
      { name: 'gap_extend', label: '延伸罚分', kind: 'number', value: -0.5 },
    ],
  },
  {
    id: 'align_multiple',
    name: '多序列比对',
    group: '比对与进化',
    summary: '星型渐进比对：以最长为参考合并成等长矩阵，给一致序列',
    method: 'POST',
    path: '/api/biotools/align/multiple',
    render: 'alignment',
    fields: [{ name: 'sequences', label: '序列（每行一条，或以 > 开头的 FASTA）', kind: 'textarea', placeholder: '>a\nATGC...\n>bb\nATGC...' }],
    tip: '这是渐进星型比对，不是 MSA 最优解；序列多且差异大时建议外部工具复核。',
  },
  {
    id: 'phylo_nj',
    name: 'NJ 进化树',
    group: '比对与进化',
    summary: '按一致度距离建邻接树，直接给 Newick',
    method: 'POST',
    path: '/api/biotools/phylo/nj',
    render: 'tree',
    fields: [{ name: 'sequences', label: '序列（每行一条，或以 > 开头的 FASTA）', kind: 'textarea' }],
  },
  {
    id: 'phylo_convert',
    name: '树格式转换',
    group: '比对与进化',
    summary: 'Newick → 文本树图 / 嵌套 JSON，方便嵌到自己脚本里',
    method: 'POST',
    path: '/api/biotools/phylo/convert',
    fields: [{ name: 'newick', label: 'Newick', kind: 'textarea', placeholder: '((a:0.1,b:0.2):0.3,c:0.4);' }],
  },
  {
    id: 'diversity_pcoa',
    name: 'PCoA 排序图',
    group: '比对与进化',
    summary: '距离矩阵做主坐标分析：坐标 + 各轴解释度',
    method: 'POST',
    path: '/api/biotools/diversity/pcoa',
    fields: [
      { name: 'ids', label: '样本名', kind: 'list', placeholder: 'S1, S2, S3' },
      { name: 'matrix', label: '距离矩阵（行用分号，列用逗号）', kind: 'textarea', placeholder: '0,1,2;1,0,3;2,3,0' },
    ],
  },
  {
    id: 'abi_parse',
    name: '.ab1 峰图解析',
    group: '测序与批处理',
    summary: '读 Sanger 峰图：碱基、平均质量、Mott 裁剪区间',
    method: 'POST',
    path: '/api/biotools/abi/parse',
    upload: { field: 'file', accept: '.ab1', hint: '.ab1 文件（≤1 MB）' },
    fields: [],
  },
  {
    id: 'seqio_filter',
    name: '序列批量筛选',
    group: '测序与批处理',
    summary: '按长度 / GC / 名称正则筛 FASTA 或 GenBank 里的记录',
    method: 'POST',
    path: '/api/biotools/seqio/filter',
    upload: { field: 'file', accept: '.fa,.fasta,.fna,.gb,.gbk,.embl', hint: 'FASTA / GenBank / EMBL（≤20 MB）' },
    fields: [
      { name: 'min_len', label: '最短长度', kind: 'number', min: 1 },
      { name: 'max_len', label: '最长长度', kind: 'number', min: 1 },
      { name: 'min_gc', label: 'GC 下限 (%)', kind: 'number', min: 0, max: 100 },
      { name: 'max_gc', label: 'GC 上限 (%)', kind: 'number', min: 0, max: 100 },
      { name: 'id_pattern', label: '名称正则', kind: 'text', placeholder: '^Chr' },
    ],
  },
  {
    id: 'entrez_search',
    name: 'NCBI 检索',
    group: '外部数据库',
    summary: '按关键词在 NCBI 库里检索，拿登录号（再配合「NCBI 取序列」）',
    method: 'GET',
    path: '/api/biotools/entrez/search',
    fields: [
      { name: 'db', label: '库', kind: 'select', value: 'nuccore', options: [{ label: '核酸 nuccore', value: 'nuccore' }, { label: '蛋白 protein', value: 'protein' }, { label: 'PubMed', value: 'pubmed' }] },
      { name: 'term', label: '检索式', kind: 'text', placeholder: '例如 BRD4 AND Arabidopsis' },
      { name: 'retmax', label: '最多返回条数', kind: 'number', value: 20, min: 1, max: 200 },
    ],
    tip: 'NCBI 需要外网；连不上时会在 3 秒内直接报错，不会让请求一直挂着。',
  },
  {
    id: 'entrez_fetch',
    name: 'NCBI 取序列',
    group: '外部数据库',
    summary: '按登录号取 GenBank/FASTA（内网无外网时会明确报错）',
    method: 'POST',
    path: '/api/biotools/entrez/fetch',
    fields: [
      { name: 'db', label: '库', kind: 'select', value: 'nuccore', options: [{ label: '核酸 nuccore', value: 'nuccore' }, { label: '蛋白 protein', value: 'protein' }] },
      { name: 'ids', label: '登录号', kind: 'list', placeholder: 'NC_000001.11' },
    ],
  },
  {
    id: 'blast',
    name: 'BLAST 比对',
    group: '外部数据库',
    summary: '把序列提到 NCBI 做 BLAST（内网无外网时会明确报错）',
    method: 'POST',
    path: '/api/biotools/blast',
    fields: [
      { name: 'sequence', label: '序列', kind: 'textarea' },
      { name: 'program', label: '程序', kind: 'select', value: 'blastn', options: [{ label: 'blastn', value: 'blastn' }, { label: 'blastp', value: 'blastp' }] },
      { name: 'database', label: '库', kind: 'text', value: 'nt' },
    ],
  },
  {
    id: 'tbtools_mcscanx',
    name: 'MCScanX 共线性 & Circos 环图',
    group: 'TBtools 基因组',
    golangAccelerated: true,
    summary: '解析 MCScanX .collinearity 与 .gff 基因坐标，输出共线性区块表与明暗自适应矢量 Circos 环图',
    method: 'POST',
    path: '/api/biotools/tbtools/mcscanx-collinearity',
    fields: [
      { name: 'min_pairs', label: '最小同源基因对数', kind: 'number', value: 2, min: 1 },
      { name: 'collinearity', label: 'MCScanX .collinearity 内容', kind: 'textarea', placeholder: '## Alignment 0: score=245 e_value=1e-18 N=3 ZmChr1&OsChr3 plus' },
      { name: 'gff', label: '四列 GFF 基因坐标（chr gene start end）', kind: 'textarea', placeholder: 'ZmChr1\tZmG1\t1000\t2500' },
    ],
    sample: {
      min_pairs: 2,
      collinearity:
        '## Alignment 0: score=320.0 e_value=1.2e-24 N=3 ZmChr1&OsChr3 plus\n  0-  0:\tZmG1\tOsG1\t1e-45\n  0-  1:\tZmG2\tOsG2\t2e-38\n  0-  2:\tZmG3\tOsG3\t5e-31\n## Alignment 1: score=210.5 e_value=3.4e-15 N=3 ZmChr7&SbChr2 minus\n  1-  0:\tZmRA3\tSbRA3\t1e-50\n  1-  1:\tZmG4\tSbG4\t4e-29\n  1-  2:\tZmG5\tSbG5\t9e-22\n',
      gff:
        'ZmChr1\tZmG1\t10000\t15000\nZmChr1\tZmG2\t28000\t34000\nZmChr1\tZmG3\t52000\t58000\nOsChr3\tOsG1\t12000\t17000\nOsChr3\tOsG2\t31000\t36000\nOsChr3\tOsG3\t55000\t60000\nZmChr7\tZmRA3\t8000\t14000\nZmChr7\tZmG4\t24000\t30000\nZmChr7\tZmG5\t42000\t49000\nSbChr2\tSbRA3\t46000\t51000\nSbChr2\tSbG4\t26000\t31000\nSbChr2\tSbG5\t9000\t13000\n',
    },
    tip: '对标 TBtools One Step MCScanX + Advanced Circos，由 Go 原生解析并直出可导出 SVG。',
  },
  {
    id: 'tbtools_kaks',
    name: 'Ka/Ks 进化速率与分化时间',
    group: 'TBtools 基因组',
    golangAccelerated: true,
    summary: '精确 Nei–Gojobori (1986) + JC69 校正并行计算 Ka、Ks、Ka/Ks 选择压力与分化时间（Mya）',
    method: 'POST',
    path: '/api/biotools/tbtools/kaks-calc',
    fields: [
      { name: 'mutation_rate', label: '同义替代率 μ（默认禾本科 6.5e-9）', kind: 'number', value: 6.5e-9 },
      { name: 'cds_fasta', label: '密码子对齐 CDS FASTA', kind: 'textarea', placeholder: '>ZmRA3\nATGGCT...\n>SbRA3\nATGGCA...' },
      { name: 'pairs', label: '指定基因对（可选，每行 geneA geneB）', kind: 'textarea', placeholder: '留空则按相邻序列自动配对' },
    ],
    sample: {
      mutation_rate: 6.5e-9,
      cds_fasta:
        '>ZmRA3_B73\nATGGCTGCTTCCGGAACCCTGAAGGTTTCCGGAACCCTGAAGGTTTCCGGCGCTACCTAA\n>SbRA3_BTx623\nATGGCAGCATCAGGGACACTAAAAGTATCAGGGACACTAAAAGTATCAGGCGCAACATAA\n>ZmTPP2\nATGGCTGCTTCCGGAACCCTGAAGGTTTCCGGAACCCTGAAGGTTTCCGGCGCTACCTAA\n>OsTPP2\nATGGCGGCATCGGGTACGCTGAAAGTGTCGGGAACACTGAAAGTTTCAGGTGCTACTTAA\n',
      pairs: '',
    },
  },
  {
    id: 'tbtools_gene_structure',
    name: '三轨基因结构 / Pfam / MEME 图谱',
    group: 'TBtools 基因组',
    golangAccelerated: true,
    summary: '同屏绘制 UTR/CDS 外显子结构、Pfam 保守结构域与 MEME Motif 三轨矢量图（对标 TBtools Gene Structure View）',
    method: 'POST',
    path: '/api/biotools/tbtools/gene-structure-viz',
    fields: [
      { name: 'gff3', label: 'GFF3 基因结构注释', kind: 'textarea', placeholder: 'chr7\tB73\tgene\t100\t1200\t.\t+\t.\tID=ZmRA3' },
      { name: 'domains', label: 'Pfam 结构域（gene domain start_aa end_aa）', kind: 'textarea', placeholder: 'ZmRA3 TPP_enzyme 20 140 1e-32' },
      { name: 'motifs', label: 'MEME Motif（gene motif start end）', kind: 'textarea', placeholder: 'ZmRA3 Motif_1 180 260' },
    ],
    sample: {
      gff3:
        'chr7\tB73v5\tgene\t100\t1250\t.\t+\t.\tID=ZmRA3\nchr7\tB73v5\tmRNA\t100\t1250\t.\t+\t.\tID=ZmRA3.T01;Parent=ZmRA3\nchr7\tB73v5\tfive_prime_UTR\t100\t190\t.\t+\t.\tParent=ZmRA3.T01\nchr7\tB73v5\tCDS\t191\t520\t.\t+\t0\tParent=ZmRA3.T01\nchr7\tB73v5\tCDS\t680\t1120\t.\t+\t0\tParent=ZmRA3.T01\nchr7\tB73v5\tthree_prime_UTR\t1121\t1250\t.\t+\t.\tParent=ZmRA3.T01\nchr2\tB73v5\tgene\t200\t1100\t.\t-\t.\tID=ZmTPP4\nchr2\tB73v5\tmRNA\t200\t1100\t.\t-\t.\tID=ZmTPP4.T01;Parent=ZmTPP4\nchr2\tB73v5\tCDS\t240\t620\t.\t-\t0\tParent=ZmTPP4.T01\nchr2\tB73v5\tCDS\t740\t1050\t.\t-\t0\tParent=ZmTPP4.T01\n',
      domains: 'ZmRA3 Trehalose_PPase 40 240 1.2e-48\nZmTPP4 Trehalose_PPase 35 210 4.5e-41\n',
      motifs: 'ZmRA3 Motif_1 210 290\nZmRA3 Motif_2 720 820\nZmTPP4 Motif_1 140 220\nZmTPP4 Motif_2 600 700\n',
    },
  },
  {
    id: 'tbtools_phylo_tree',
    name: '快速 NJ / UPGMA 系统发育建树',
    group: 'TBtools 基因组',
    golangAccelerated: true,
    summary: 'Goroutine 并行计算 JC69 / p-dist / Poisson 进化距离矩阵并构建 Neighbor-Joining 或 UPGMA Newick 进化树',
    method: 'POST',
    path: '/api/biotools/tbtools/phylo-tree',
    fields: [
      {
        name: 'method',
        label: '建树算法',
        kind: 'select',
        value: 'nj',
        options: [
          { label: 'Neighbor-Joining (NJ)', value: 'nj' },
          { label: 'UPGMA', value: 'upgma' },
        ],
      },
      {
        name: 'model',
        label: '进化距离模型',
        kind: 'select',
        value: 'jc69',
        options: [
          { label: 'Jukes-Cantor (JC69)', value: 'jc69' },
          { label: 'p-distance', value: 'p_dist' },
          { label: 'Poisson (蛋白)', value: 'poisson' },
        ],
      },
      { name: 'fasta', label: '多序列比对 FASTA（至少 3 条）', kind: 'textarea', placeholder: '>ZmRA3\nATGGCT...' },
    ],
    sample: {
      method: 'nj',
      model: 'jc69',
      fasta:
        '>ZmRA3\nATGGCTGCTTCCGGAACCCTGAAGGTTTCCGGAACCCTGAAGGTTTAA\n>SbRA3\nATGGCTGCTTCCGGAACCCTGAAGGTTTCCGGAACCCTGAAAGTTTAA\n>OsTPP1\nATGGCCGCCTCGGGGACCCTGAAGGTTTCGGGCACCCTGAAGGTCTAA\n>AtTPPB\nATGGCGGCATCGGGTTCCCTGAAAGTATCAGGTACGCTGAAAGTATAA\n',
    },
    tip: '结果可一键点击「送去 PlotStudio 绘图」直接渲染出版级进化树。',
  },
  {
    id: 'cloning_parse_gjson',
    name: 'GJSON 质粒编辑器（环形/线性 + AI 闭环）',
    group: '分子克隆与图谱',
    golangAccelerated: true,
    summary: '借鉴 OVE / SeqViz：统一解析 GenBank / FASTA / GJSON 渲染双视图质粒图谱，支持选区 AI 设计 sgRNA/ORF/引物并一键写入图谱',
    method: 'POST',
    path: '/api/biotools/cloning/parse-gjson',
    fields: [
      {
        name: 'format',
        label: '输入格式',
        kind: 'select',
        value: 'auto',
        options: [
          { label: '自动识别 (auto)', value: 'auto' },
          { label: 'GJSON 统一格式', value: 'gjson' },
          { label: 'GenBank (.gb)', value: 'genbank' },
          { label: 'FASTA (.fa)', value: 'fasta' },
        ],
      },
      {
        name: 'topology',
        label: '拓扑结构（可选覆盖）',
        kind: 'select',
        value: 'circular',
        options: [
          { label: '环形质粒 (circular)', value: 'circular' },
          { label: '线性片段 (linear)', value: 'linear' },
        ],
      },
      { name: 'name', label: '质粒名称（可选覆盖）', kind: 'text', placeholder: 'pLabSpace-GFP' },
      { name: 'content', label: 'GenBank / FASTA / GJSON 文本', kind: 'textarea', placeholder: '{"name":"pLab-GFP","topology":"circular","sequence":"..."}' },
    ],
    sample: {
      format: 'auto',
      topology: 'circular',
      name: 'pLab-ZmRA3-GFP',
      content: JSON.stringify(
        {
          name: 'pLab-ZmRA3-GFP',
          topology: 'circular',
          sequence:
            'TTATATAAGGGAATTCATGGCTGCTTCCGGAACCCTGAAGGTTTCCGGAACCCTGAAGGTTTCCGGCGCTACCAGGTTCCGGATGGTGAGCAAGGGCGAGGAGCTGTTCACCGGGGTGGTGCCCATCCTGGTCGAGCTGGACGGCGACGTAAACGGCCACAAGTTCAGCGTGTCCGGCGAGGGCGAGGGCGATGCCACCTACGGCAAGCTGACCCTGAAGTTCATCTGCACCGGATCCTCGAG',
          features: [
            { id: 'f_prom', name: '35S_Promoter', type: 'promoter', start: 1, end: 18, strand: 1 },
            { id: 'f_ra3', name: 'ZmRA3_CDS', type: 'CDS', start: 19, end: 88, strand: 1 },
            { id: 'f_gfp', name: 'eGFP_Tag', type: 'marker', start: 89, end: 230, strand: 1 },
            { id: 'f_term', name: 'NOS_Term', type: 'terminator', start: 231, end: 244, strand: 1 },
          ],
        },
        null,
        2,
      ),
    },
    tip: '运行后可在右侧「AI 读写图谱闭环」面板中设定 [start, end] 选区，调用 sgRNA / ORF / 引物工具并点击「应用到图谱」实时重绘。',
  },
  {
    id: 'cloning_snapgene_upload',
    name: 'SnapGene .dna / GenBank 上传解析',
    group: '分子克隆与图谱',
    golangAccelerated: true,
    summary: 'Golang 原生二进制 TLV 解析 SnapGene .dna、GenBank .gb 或 FASTA 文件为统一 GJSON 质粒图谱',
    method: 'POST',
    path: '/api/biotools/cloning/snapgene-upload',
    upload: { field: 'file', accept: '.dna,.gb,.gbk,.fa,.fasta,.json', hint: '选择 .dna / .gb / .fasta / .json 文件' },
    fields: [
      { name: 'name', label: '自定义质粒名称（留空使用文件名）', kind: 'text', placeholder: 'pUC19' },
      {
        name: 'topology',
        label: '拓扑结构（可选）',
        kind: 'select',
        value: 'circular',
        options: [
          { label: '环形 (circular)', value: 'circular' },
          { label: '线性 (linear)', value: 'linear' },
        ],
      },
    ],
  },
  {
    id: 'cloning_simulate',
    name: 'OpenCloning 分子克隆模拟（酶切/PCR/Gibson/Golden Gate）',
    group: '分子克隆与图谱',
    golangAccelerated: true,
    summary: '借鉴 OpenCloning：一站式模拟限制性酶切、带 5′ 悬垂端 PCR、Gibson 同源组装与 Type IIS（BsaI/BsmBI）Golden Gate，并联动虚拟凝胶电泳',
    method: 'POST',
    path: '/api/biotools/cloning/simulate',
    fields: [
      {
        name: 'operation',
        label: '克隆反应类型',
        kind: 'select',
        value: 'golden_gate',
        options: [
          { label: 'Type IIS Golden Gate 组装 (golden_gate)', value: 'golden_gate' },
          { label: 'Gibson 同源重组组装 (gibson)', value: 'gibson' },
          { label: '限制性内切酶酶切 (digest)', value: 'digest' },
          { label: 'PCR 特异性扩增 (pcr)', value: 'pcr' },
        ],
      },
      { name: 'enzymes', label: '内切酶（逗号分隔，digest / golden_gate 使用）', kind: 'text', value: 'BsaI', placeholder: 'EcoRI, BamHI 或 BsaI' },
      { name: 'agarose_pct', label: '模拟琼脂糖凝胶浓度（%）', kind: 'number', value: 1.2, min: 0.5, max: 3.0 },
      { name: 'template', label: '模板序列 FASTA（digest / pcr 使用）', kind: 'textarea', placeholder: '>pVector\nATGC...' },
      { name: 'forward_primer', label: '上游引物 Forward（pcr 使用）', kind: 'text', placeholder: '5′-GAATTCATGGCT...-3′' },
      { name: 'reverse_primer', label: '下游引物 Reverse（pcr 使用）', kind: 'text', placeholder: '5′-GGATCCGATCGA...-3′' },
      { name: 'fragments', label: '多片段 FASTA（gibson / golden_gate 使用）', kind: 'textarea', placeholder: '>Part1\n...\n>Part2\n...' },
    ],
    sample: {
      operation: 'golden_gate',
      enzymes: 'BsaI',
      agarose_pct: 1.2,
      fragments:
        '>Backbone_BsaI\nAAAGGAGGGTCTCAACTGACGTACGTACGTACGTACGTACGTACGTACGTACGTACGTACGTACGTACGTACGTACGTACGTACGTACGTACGTACGTGCTTTGAGACCAAA\n>ZmRA3_Insert\nAAAGGTCTCAGCTTTGCATGCATGCATGCATGCATGCATGCATGCATGCATGCATGCATGCATGCATGCATGCATGCATGCATGCATGCATGCATGCAACTGTGAGACCAAA\n',
    },
    tip: '同时返回重组产物 GJSON 图谱（可继续 AI 设计）与虚拟凝胶电泳图！',
  },
  {
    id: 'cloning_virtual_gel',
    name: 'DNA 虚拟琼脂糖凝胶电泳',
    group: '分子克隆与图谱',
    golangAccelerated: true,
    summary: '后端基于对数迁移率计算精确条带坐标，前端原生暗黑适配 SVG 渲染多泳道电泳胶图',
    method: 'POST',
    path: '/api/biotools/cloning/virtual-gel',
    fields: [
      { name: 'agarose_pct', label: '琼脂糖浓度（%）', kind: 'number', value: 1.2, min: 0.5, max: 3.0 },
      {
        name: 'ladder',
        label: 'DNA Marker 标准梯',
        kind: 'select',
        value: 'dl2000',
        options: [
          { label: 'DL2000 (100–2000 bp)', value: 'dl2000' },
          { label: 'DL5000 (100–5000 bp)', value: 'dl5000' },
          { label: '1 kb Plus (500–10000 bp)', value: '1kb_plus' },
        ],
      },
      { name: 'lanes_text', label: '各泳道片段长度（每行 "泳道名: 长度1, 长度2"）', kind: 'textarea', placeholder: 'WT_Control: 3500, 1200\nClone_1: 2000, 750, 350' },
    ],
    sample: {
      agarose_pct: 1.2,
      ladder: 'dl2000',
      lanes_text: 'Uncut_pLab: 4800\nEcoRI_BamHI: 3650, 1150\nColony_PCR_1: 1150\nColony_PCR_2: 1150, 480\n',
    },
  },
  {
    id: 'cloning_ai_design',
    name: 'AI 选区生信工具调用（sgRNA / ORF / 引物）',
    group: '分子克隆与图谱',
    golangAccelerated: true,
    summary: '在指定序列选区 [start, end] 内并行设计 SpCas9 sgRNA、预测 ORF 或设计扩增引物对，输出可直接写入 GJSON 图谱的结构化 Feature Patch',
    method: 'POST',
    path: '/api/biotools/cloning/ai-design',
    fields: [
      {
        name: 'task',
        label: 'AI 设计任务',
        kind: 'select',
        value: 'design_sgrna',
        options: [
          { label: 'SpCas9 sgRNA 靶点设计 (design_sgrna)', value: 'design_sgrna' },
          { label: '开放阅读框预测 (predict_orf)', value: 'predict_orf' },
          { label: '区域扩增 PCR 引物对 (design_primers)', value: 'design_primers' },
        ],
      },
      { name: 'start', label: '选区起点 start（1-based，0=全长）', kind: 'number', value: 1, min: 0 },
      { name: 'end', label: '选区终点 end（1-based，0=全长）', kind: 'number', value: 120, min: 0 },
      { name: 'sequence', label: '目标 DNA 序列', kind: 'textarea', placeholder: 'ATGGCTAGC...' },
    ],
    sample: {
      task: 'design_sgrna',
      start: 1,
      end: 126,
      sequence:
        'AAAGCTAGCATGGCTAGCGCTAGCGCTAGCGCTAGCGCTAGCGCTAGCGCTAGCGCTAGCGCTAGCGCTAGCGCTAGCGCTAGCGCTAGCGCTAGCGCTAGCGCTAGCTAAAGGTTCCGGATCGATCG',
    },
  },
  {
    id: 'ngs_fastq_stream',
    name: 'NGS FASTQ(.gz) 免解压流式分页与 QC',
    group: '测序与批处理',
    golangAccelerated: true,
    summary: 'Golang 原生流式解析 FASTQ / .fastq.gz：游标分页预览 Reads，实时统计 Q20/Q30 与逐位点碱基质量分布 SVG 曲线',
    method: 'POST',
    path: '/api/biotools/ngs/fastq-stream',
    fields: [
      { name: 'offset', label: '游标起始 Read 偏移（0-based）', kind: 'number', value: 0, min: 0 },
      { name: 'limit', label: '每页返回 Reads 条数', kind: 'number', value: 5, min: 1, max: 200 },
      { name: 'fastq_text', label: 'FASTQ 文本（支持直接粘贴）', kind: 'textarea', placeholder: '@READ_001\nATGC...\n+\nIIII...' },
    ],
    sample: {
      offset: 0,
      limit: 4,
      fastq_text:
        '@LH001:1:1101:1001 1:N:0:ATCACG\nATGGCTGCTTCCGGAACCCTGAAGGTTTCCGGAACCCTGA\n+\nIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIHHHHHFFF\n@LH001:1:1101:1002 1:N:0:ATCACG\nGCATGCATGCATGCATGCATGCATGCATGCATGCATGCAT\n+\nIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIHHHHHFF\n@LH001:1:1101:1003 1:N:0:ATCACG\nTTAGCGATCGATCGATCGATCGATCGATCGATCGATCGAT\n+\nIIIIIIIIIIIIIIIIIIIIIIIIIIIIHHHHHFFFFFFE\n@LH001:1:1101:1004 1:N:0:ATCACG\nCCGGTTAACCGGTTAACCGGTTAACCGGTTAACCGGTTAA\n+\nIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIHHHHHHH\n@LH001:1:1101:1005 1:N:0:ATCACG\nAAGGCCTTAAGGCCTTAAGGCCTTAAGGCCTTAAGGCCTT\n+\nIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIHH\n@LH001:1:1101:1006 1:N:0:ATCACG\nGCTAGCTAGCTAGCTAGCTAGCTAGCTAGCTAGCTAGCTA\n+\nIIIIIIIIIIIIIIIIIIIIIIIIIIIIHHHHHHHFFFEE\n',
    },
    tip: '结果卡片内置「上一页 / 下一页」流式游标翻页按钮与 Q20/Q30 质量分布矢量图。',
  },
  {
    id: 'ngs_fastq_upload',
    name: '上传 .fastq / .fastq.gz 流式质控',
    group: '测序与批处理',
    golangAccelerated: true,
    summary: '直接上传本地 .fastq 或 .fastq.gz 压缩测序文件，由 Go 网关免解压流式读取前 N 条 Reads 并统计 Q20/Q30',
    method: 'POST',
    path: '/api/biotools/ngs/fastq-upload',
    upload: { field: 'file', accept: '.fq,.fastq,.gz', hint: '选择 .fastq 或 .fastq.gz 文件（最大 64MB）' },
    fields: [
      { name: 'offset', label: '游标起始偏移', kind: 'number', value: 0, min: 0 },
      { name: 'limit', label: '每页预览条数', kind: 'number', value: 50, min: 1, max: 200 },
    ],
  },
  {
    id: 'sanger_align_trace',
    name: 'Sanger 四通道峰图与参考序列比对',
    group: '测序与批处理',
    golangAccelerated: true,
    summary: '高精度 Sanger 测序序列与参考序列比对，定位错配突变位点并用明暗主题自适应 SVG 渲染四通道荧光峰图',
    method: 'POST',
    path: '/api/biotools/sanger/align-trace',
    fields: [
      { name: 'read_seq', label: 'Sanger 测序 Read 序列', kind: 'textarea', placeholder: 'ATGGCTAGCG...' },
      { name: 'reference', label: '参考载体/目的基因序列', kind: 'textarea', placeholder: 'ATGGCTAGCG...' },
    ],
    sample: {
      read_seq: 'ATGGCTGCTTCCGGAACCCTGAAGGTTTCCGGAACCCTGAAGGTT',
      reference: 'ATGGCTGCTTCCGGCACCCTGAAGGTTTCCGCAACCCTGAAGGTT',
    },
  },
  {
    id: 'sanger_ab1_upload',
    name: '上传 Sanger .ab1 二进制峰图比对',
    group: '测序与批处理',
    golangAccelerated: true,
    summary: 'Golang 原生 ABIF 二进制解析器直读 .ab1 文件 DATA9–12 四通道荧光数组与 Phred 质量值，自动比对参考序列标红错配',
    method: 'POST',
    path: '/api/biotools/sanger/ab1-upload',
    upload: { field: 'file', accept: '.ab1', hint: '选择 Sanger 测序 .ab1 文件' },
    fields: [
      { name: 'reference', label: '参考序列（可选，用于错配高亮）', kind: 'textarea', placeholder: '可选填入预期载体/扩增子参考序列' },
    ],
  },
];

const GROUP_ORDER = [
  'TBtools 基因组',
  '分子克隆与图谱',
  'BioXMD 结构/MD',
  '序列',
  '克隆',
  '蛋白与引物',
  '比对与进化',
  '测序与批处理',
  '外部数据库',
];

function defaultsOf(tool: Tool): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of tool.fields) {
    out[f.name] = f.value ?? (f.kind === 'switch' ? false : f.kind === 'number' ? undefined : '');
  }
  return out;
}

/** 把表单值整成后端要的 JSON：空串不传、列表字段拆成数组。 */
function toPayload(tool: Tool, values: Record<string, unknown>): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  const scoring: Record<string, number> = {};
  for (const f of tool.fields) {
    if (f.showWhen && !f.showWhen(values)) continue;
    const raw = values[f.name];
    if (f.name === 'match' || f.name === 'mismatch' || f.name === 'gap_open' || f.name === 'gap_extend') {
      if (raw !== undefined && raw !== '') scoring[f.name] = Number(raw);
      continue;
    }
    if (f.kind === 'list') {
      const items = String(raw ?? '')
        .split(/[,\n]/)
        .map((x) => x.trim())
        .filter(Boolean);
      if (items.length) body[f.name] = items;
      continue;
    }
    if (raw === '' || raw === undefined || raw === null) continue;
    body[f.name] = raw;
  }
  if (Object.keys(scoring).length) body.scoring = scoring;
  return body;
}

function ResultTable({ rows, columns }: { rows: Record<string, unknown>[]; columns: string[] }) {
  return (
    <Table
      size="small"
      pagination={{ pageSize: 20, hideOnSinglePage: true }}
      scroll={{ x: true }}
      rowKey={(_, index) => String(index)}
      dataSource={rows}
      columns={columns.map((c) => ({
        title: c,
        dataIndex: c,
        ellipsis: true,
        render: (v: unknown) => (typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v ?? '')),
      }))}
    />
  );
}

/** 结果展示：优先把数组对象自动变成表格，剩下的原文放到代码预览区。 */
function ResultView({
  data,
  tool,
  onRunAIDesign,
  onApplyFeature,
  onPageFastq,
}: {
  data: unknown;
  tool: Tool;
  onRunAIDesign: (params: { sequence: string; start: number; end: number; task: string }) => Promise<AIDesignResponse>;
  onApplyFeature: (feat: GJSONFeature) => void;
  onPageFastq?: (nextOffset: number) => void;
}) {
  const pretty = useMemo(() => JSON.stringify(data, null, 2), [data]);
  const table = useMemo(() => {
    if (!data || typeof data !== 'object') return null;
    for (const [key, value] of Object.entries(data as Record<string, unknown>)) {
      if (Array.isArray(value) && value.length && typeof value[0] === 'object' && value[0] !== null) {
        const columns = Array.from(
          new Set(value.flatMap((row) => Object.keys(row as Record<string, unknown>))),
        ).slice(0, 12);
        return { key, rows: value as Record<string, unknown>[], columns };
      }
    }
    return null;
  }, [data]);

  const alignment = tool.render === 'alignment' ? (data as { aligned?: string[] }).aligned : undefined;
  const obj = (typeof data === 'object' && data !== null ? data : {}) as Record<string, unknown>;
  const circos = obj.viz_type === 'circos_synteny' ? (obj.circos as CircosVizData | undefined) : undefined;
  const geneTracks =
    (obj.viz_type === 'gene_structure' || obj.viz_type === 'gene_structure_3track') && Array.isArray(obj.genes)
      ? (obj.genes as GeneVisualTrack[])
      : undefined;
  const gjsonRec = (obj.gjson ?? obj.product_gjson) as GJSONRecord | undefined;
  const gelData = obj.gel as VirtualGelData | undefined;
  const sangerTrace = obj.viz_type === 'sanger_trace' ? (obj.trace as SangerTraceData | undefined) : undefined;
  const isFastqShape = Array.isArray(obj.reads) && Array.isArray(obj.per_base_qual);
  // SAFETY: ngs_fastq_stream/ngs_fastq_upload 返回的 JSON 已按 FastqStreamData 契约校验字段。
  const fastqData = isFastqShape ? (obj as unknown as FastqStreamData) : undefined;

  return (
    <Flex vertical gap={12}>
      {circos ? <CircosSyntenySvg data={circos} /> : null}
      {geneTracks ? (
        <GeneStructureTrackSvg
          genes={geneTracks}
          maxLengthBP={typeof obj.max_length_bp === 'number' ? obj.max_length_bp : 1000}
        />
      ) : null}
      {gjsonRec && typeof gjsonRec.sequence === 'string' && gjsonRec.sequence.length > 0 ? (
        <VectorMapEditorCard
          gjson={gjsonRec}
          onRunAIDesign={onRunAIDesign}
          onApplyFeature={onApplyFeature}
        />
      ) : null}
      {gelData && Array.isArray(gelData.lanes) && gelData.lanes.length > 0 ? (
        <VirtualGelSvg gel={gelData} />
      ) : null}
      {sangerTrace ? (
        <SangerTraceSvg
          trace={sangerTrace}
          mismatches={Array.isArray(obj.mismatches) ? (obj.mismatches as SangerMismatch[]) : []}
          identity={typeof obj.identity === 'number' ? obj.identity : 100}
          meanQual={typeof obj.mean_qual === 'number' ? obj.mean_qual : 0}
        />
      ) : null}
      {fastqData ? <FastqStreamPreviewCard data={fastqData} onPageChange={onPageFastq} /> : null}
      {alignment && alignment.length ? (
        <Card size="small" title="比对结果" styles={{ body: { padding: 12 } }}>
          <pre style={{ margin: 0, fontFamily: 'ui-monospace, monospace', fontSize: 12, overflow: 'auto' }}>
            {alignment.join('\n')}
          </pre>
        </Card>
      ) : null}
      {table ? (
        <Card size="small" title={`结果表（${table.key}）`} styles={{ body: { padding: 8 } }}>
          <ResultTable rows={table.rows} columns={table.columns} />
        </Card>
      ) : null}
      <Card size="small" title="完整返回（JSON）" styles={{ body: { padding: 12 } }}>
        <pre style={{ margin: 0, fontFamily: 'ui-monospace, monospace', fontSize: 12, maxHeight: 320, overflow: 'auto' }}>
          {pretty}
        </pre>
      </Card>
    </Flex>
  );
}

const JOB_STATUS_META: Record<BioJobStatus, { label: string; color: string }> = {
  queued: { label: '排队中', color: 'gold' },
  running: { label: '运行中', color: 'processing' },
  completed: { label: '已完成', color: 'success' },
  failed: { label: '失败', color: 'error' },
  canceled: { label: '已取消', color: 'default' },
};

const PRIORITY_META: Record<BioQueuePriority, { label: string; color: string }> = {
  high: { label: '高优', color: 'magenta' },
  normal: { label: '普通', color: 'blue' },
  low: { label: '低优', color: 'default' },
};

function toolByModule(mod: string): Tool | undefined {
  const norm = mod.replace(/^\/?(api|v1)\/biotools\//, '').replace(/^\//, '');
  return TOOLS.find((t) => t.path.replace(/^\/api\/biotools\//, '') === norm);
}

export default function BioTools() {
  const { message } = App.useApp();
  const navigate = useNavigate();
  const [params,setParams]=useSearchParams();
  const pageMode=params.get('mode')==='catalog'||params.has('tool')?'catalog':'plasmid';
  const setPageMode=(mode:'plasmid'|'catalog')=>{const next=new URLSearchParams(params);next.set('mode',mode);if(mode==='plasmid')next.delete('tool');setParams(next,{replace:true})};
  const {me}=useAuth(),account=me?.id||me?.email||'';
  const screens=Grid.useBreakpoint();
  const [catalogOpen,setCatalogOpen]=useState(false);
  const [task,setTask]=useState('sequence');
  const [page,setPage]=useState(1);
  const [plasmidVisited,setPlasmidVisited]=useState(pageMode==='plasmid');
  useEffect(()=>{if(pageMode==='plasmid')setPlasmidVisited(true)},[pageMode]);
  const drafts=useRef(new Map<string,{values:Record<string,unknown>;file:File|null}>());
  const checked=useRef(0);
  const [storageOpen, setStorageOpen] = useState(false);

  const runCmd = useCallback(
    async (cmd: BioToolsCmd, dispatch: Dispatch<BioToolsMsg>) => {
      if (cmd.type === 'NAVIGATE_PLOT') {
        savePlotHandoff(cmd.payload);
        navigate('/plot');
        return;
      }
      if (cmd.type === 'PERSIST_FAVORITES') {
        saveBioFavorites(cmd.ids,account);
        return;
      }
      if (cmd.type === 'PERSIST_RECENT') {
        saveBioRecent(cmd.ids,account);
        return;
      }
      if (cmd.type === 'PROBE_ENGINE') {
        const status = await fetchBioToolsEngineStatus();
        dispatch({ type: 'ENGINE_STATUS_OK', status });
        return;
      }
      if (cmd.type === 'FETCH_QUEUE') {
        const { jobs, metrics } = await fetchBioQueue(30);
        dispatch({ type: 'QUEUE_SYNCED', jobs, metrics });
        return;
      }
      if (cmd.type === 'ENQUEUE_JOB') {
        try {
          const { job, metrics } = await enqueueBioJob(cmd.module, cmd.payload, cmd.priority);
          dispatch({ type: 'ENQUEUE_OK', job, metrics });
          message.success(`已提交性能队列（${job.id.slice(0, 12)}）`);
        } catch (exc) {
          dispatch({ type: 'SUBMIT_ERR', message: exc instanceof Error ? exc.message : String(exc) });
        }
        return;
      }
      if (cmd.type === 'CANCEL_JOB_API') {
        try {
          const { job, metrics } = await cancelBioJob(cmd.jobId);
          dispatch({ type: 'JOB_UPDATED', job, metrics });
          message.info(`任务已取消：${job.id.slice(0, 12)}`);
        } catch (exc) {
          message.error(exc instanceof Error ? exc.message : String(exc));
        }
        return;
      }
      if (cmd.type === 'FETCH_JOB_DETAIL') {
        try {
          const job = await fetchBioJob(cmd.jobId);
          dispatch({ type: 'JOB_DETAIL_OK', job });
          if (job.status === 'completed') {
            message.success(`已将队列任务 ${job.id.slice(0, 12)} 的结果载入工作区`);
          }
        } catch (exc) {
          dispatch({ type: 'SUBMIT_ERR', message: exc instanceof Error ? exc.message : String(exc) });
        }
        return;
      }
      try {
        const res = await invokeBioTool(cmd.spec);
        if (res.kind === 'image') {
          dispatch({ type: 'SUBMIT_IMAGE_OK', objectUrl: res.objectUrl, engine: res.engine });
        } else {
          dispatch({ type: 'SUBMIT_JSON_OK', data: res.data, engine: res.engine });
        }
      } catch (exc) {
        dispatch({ type: 'SUBMIT_ERR', message: exc instanceof Error ? exc.message : String(exc) });
      }
    },
    [message, navigate,account],
  );

  const [model, dispatch] = useMvu(
    () => createBioToolsModel(GROUP_ORDER[0], TOOLS[0].id, defaultsOf(TOOLS[0])),
    updateBioTools,
    runCmd,
  );
  const {
    toolId,
    values,
    file,
    result,
    lastEngine,
    imageUrl,
    error,
    busy,
    engineStatus,
    searchQuery,
    favorites,
    recentIds,
    execMode,
    queuePriority,
    queueDrawerOpen,
    queueLoading,
    queueJobs,
    queueMetrics,
    activeJobId,
  } = model;

  // 页面加载时探测 Golang 原生引擎、恢复收藏/最近偏好，并接收基因组浏览器一键提取序列传递
  useEffect(() => {
    dispatch({
      type: 'HYDRATE_PREFS',
      favorites: loadBioFavorites(account),
      recentIds: loadBioRecent(account),
    });
    const incoming = consumeBioToolsHandoff();
    if (!incoming) return;
    const target = TOOLS.find((t) => t.id === incoming.toolId) ?? TOOLS[0];
    const defaults = defaultsOf(target);
    const seqField = target.fields.find((f) => f.name === 'sequence' || f.name === 'fasta' || f.name === 'text');
    if (seqField) {
      defaults[seqField.name] = incoming.fasta || incoming.sequence;
    }
    dispatch({ type: 'SELECT_TOOL', group: target.group, toolId: target.id, defaults });
    const next=new URLSearchParams();next.set('mode','catalog');next.set('tool',target.id);setParams(next,{replace:true});
    setTask(bioTaskOf(target.id)?.id??'sequence');
    message.success(`已从基因组浏览器载入序列：${incoming.label}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(()=>{
    if(pageMode==='catalog'&&Date.now()-checked.current>60000){checked.current=Date.now();dispatch({type:'CHECK_ENGINE'})}
  },[pageMode,dispatch]);
  const hasPendingJobs = useMemo(
    () => queueJobs.some((j) => j.status === 'queued' || j.status === 'running'),
    [queueJobs],
  );

  // 仅当任务抽屉打开或存在运行/排队中任务时自动轮询队列状态
  useEffect(() => {
    if (!queueDrawerOpen && !hasPendingJobs) return;
    const timer = window.setInterval(() => {
      dispatch({ type: 'REFRESH_QUEUE' });
    }, 1500);
    return () => window.clearInterval(timer);
  }, [dispatch, hasPendingJobs, queueDrawerOpen]);

  const tool = useMemo(() => TOOLS.find((t) => t.id === toolId) ?? TOOLS[0], [toolId]);
  const pickTool = useCallback((next:Tool,writeUrl=true)=>{
    if(next.id===toolId){setCatalogOpen(false);return}
    if(busy){message.info('计算尚未完成，请等待结果后再切换工具。');return}
    drafts.current.set(toolId,{values,file});
    const saved=drafts.current.get(next.id);
    dispatch({type:'SELECT_TOOL',group:next.group,toolId:next.id,defaults:saved?.values??defaultsOf(next)});
    if(saved?.file)dispatch({type:'SET_FILE',file:saved.file});
    setTask(bioTaskOf(next.id)?.id??'sequence');
    setCatalogOpen(false);
    if(writeUrl){const url=new URLSearchParams(params);url.set('mode','catalog');url.set('tool',next.id);setParams(url,{replace:true});}
  },[toolId,busy,values,file,dispatch,params,setParams,message]);
  useEffect(()=>{
    const id=params.get('tool');
    const target=TOOLS.find(t=>t.id===id);
    if(target&&target.id!==toolId)pickTool(target,false);
    // URL changes only: don't replay a selection after form field edits.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[params.get('tool')]);

  const normalizedQuery=searchQuery.trim().toLowerCase();
  const filteredTools=useMemo(()=>{
    const matches=(t:Tool)=>[t.name,t.summary,BIO_TOOL_TEXT[t.id],t.group,t.id,bioTaskOf(t.id)?.label,bioTaskOf(t.id)?.hint].some(v=>v?.toLowerCase().includes(normalizedQuery));
    if(normalizedQuery)return TOOLS.filter(matches);
    if(task==='favorites')return favorites.map(id=>TOOLS.find(t=>t.id===id)).filter((t):t is Tool=>Boolean(t));
    if(task==='recent')return [...new Set([...recentIds,...BIO_COMMON])].map(id=>TOOLS.find(t=>t.id===id)).filter((t):t is Tool=>Boolean(t));
    return TOOLS.filter(t=>bioTaskOf(t.id)?.id===task);
  },[normalizedQuery,task,favorites,recentIds]);
  const shownTools=filteredTools.slice((page-1)*8,page*8);
  useEffect(()=>setPage(1),[searchQuery,task]);
  const favoriteTools = useMemo(
    () => favorites.map((id) => TOOLS.find((t) => t.id === id)).filter((t): t is Tool => Boolean(t)),
    [favorites],
  );
  const recentTools = useMemo(
    () =>
      recentIds
        .filter((id) => !favorites.includes(id))
        .map((id) => TOOLS.find((t) => t.id === id))
        .filter((t): t is Tool => Boolean(t))
        .slice(0, 5),
    [favorites, recentIds],
  );

  const canUseQueue = Boolean(tool.golangAccelerated && !tool.upload && tool.method === 'POST' && engineStatus?.golang_online);

  const submit = () => {
    if (execMode === 'queue' && canUseQueue) {
      dispatch({
        type: 'ENQUEUE_SUBMIT',
        module: tool.path,
        payload: toPayload(tool, values),
        priority: queuePriority,
      });
      return;
    }
    dispatch({
      type: 'SUBMIT',
      spec: {
        path: tool.path,
        method: tool.method,
        body: toPayload(tool, values),
        uploadField: tool.upload?.field,
        file,
        expectBlob: tool.render === 'plasmid',
      },
    });
  };

  const setField = (name: string, value: unknown) => dispatch({ type: 'SET_FIELD', name, value });

  const handleRunAIDesign = useCallback(
    async (params: { sequence: string; start: number; end: number; task: string }): Promise<AIDesignResponse> => {
      const res = await invokeBioTool({
        path: '/api/biotools/cloning/ai-design',
        method: 'POST',
        body: params,
      });
      if (res.kind !== 'json') throw new Error('AI 设计工具返回格式异常');
      return res.data as AIDesignResponse;
    },
    [],
  );

  const handleApplyFeature = useCallback(
    (feat: GJSONFeature) => {
      // SAFETY: GJSONFeature 是质粒编辑器的 plain JSON 记录，展开后字段名与类型保持不变。
      dispatch({ type: 'APPLY_GJSON_FEATURE', feature: feat as unknown as Record<string, unknown> });
      message.success(`已将「${feat.name}」(${feat.start}..${feat.end}) 写入当前 GJSON 质粒图谱`);
    },
    [dispatch, message],
  );

  const handlePageFastq = useCallback(
    (nextOffset: number) => {
      if (tool.id !== 'ngs_fastq_stream' && tool.id !== 'ngs_fastq_upload') return;
      const nextVals = { ...values, offset: nextOffset };
      dispatch({ type: 'SET_FIELD', name: 'offset', value: nextOffset });
      dispatch({
        type: 'SUBMIT',
        spec: {
          path: tool.path,
          method: tool.method,
          body: toPayload(tool, nextVals),
          uploadField: tool.upload?.field,
          file,
          expectBlob: false,
        },
      });
    },
    [dispatch, file, tool, values],
  );

  const isFav = favorites.includes(tool.id);
  const catalogPanel=<Flex vertical gap={10}>
    <Input.Search aria-label="搜索生信工具" allowClear placeholder="搜索任务、序列格式或工具名称" value={searchQuery} onChange={e=>dispatch({type:'SET_SEARCH',query:e.target.value})}/>
    <Flex wrap gap={5}>
      <Button size="small" type={task==='favorites'&&!normalizedQuery?'primary':'default'} onClick={()=>{setTask('favorites');dispatch({type:'SET_SEARCH',query:''})}}>收藏 {favorites.length}</Button>
      <Button size="small" type={task==='recent'&&!normalizedQuery?'primary':'default'} onClick={()=>{setTask('recent');dispatch({type:'SET_SEARCH',query:''})}}>最近与常用</Button>
    </Flex>
    <div className="d509-bio-task-list">{BIO_TASKS.map(g=><button type="button" key={g.id} className={'d509-bio-task-category'+(task===g.id&&!normalizedQuery?' active':'')} onClick={()=>{setTask(g.id);dispatch({type:'SET_SEARCH',query:''})}}>
      <strong>{g.label}</strong><span>{g.hint} · {g.tools.length}</span>
    </button>)}</div>
    <Typography.Text strong>{normalizedQuery?'搜索结果':BIO_TASKS.find(g=>g.id===task)?.label??(task==='favorites'?'我的收藏':'最近与常用')} · {filteredTools.length}</Typography.Text>
    <div className="d509-bio-tool-results">{shownTools.map(t=><button type="button" key={t.id} className={'d509-bio-tool-row'+(t.id===toolId?' active':'')} onClick={()=>pickTool(t)} title={BIO_TOOL_TEXT[t.id]??t.summary}>
       <span>{favorites.includes(t.id)&&<StarFilled/>} {t.name}</span><Typography.Text type="secondary" ellipsis>{BIO_TOOL_TEXT[t.id]??t.summary}</Typography.Text>
    </button>)}</div>
    {!filteredTools.length&&<Empty description="未找到匹配工具" image={Empty.PRESENTED_IMAGE_SIMPLE}/>}
    {filteredTools.length>8&&<Pagination simple current={page} pageSize={8} total={filteredTools.length} onChange={setPage}/>}
  </Flex>;

  return (
    <PageShell
      title={
        <Flex gap={8} align="center">
          <BioToolsIcon size={26} />
          <span>生信工具</span>
        </Flex>
      }
      extra={(
        <Flex gap={8} wrap align="center" style={{ maxWidth: '100%' }}>
          <Segmented
            size="small"
            value={pageMode}
            onChange={(v) => setPageMode(v as 'plasmid' | 'catalog')}
            options={[
              { value: 'plasmid', label: '质粒工作台' },
              { value: 'catalog', label: `工具目录 ${TOOLS.length}` },
            ]}
          />
          {pageMode === 'catalog' ? (
            <>
          {queueMetrics ? (
            <Button
              size="small"
              icon={<UnorderedListOutlined />}
              onClick={() => dispatch({ type: 'OPEN_QUEUE_DRAWER', open: true })}
            >
              任务队列
            </Button>
          ) : null}
          {canUseQueue ? (
            <>
              <Segmented
                size="small"
                value={execMode}
                onChange={(v) => dispatch({ type: 'SET_EXEC_MODE', mode: v as 'sync' | 'queue' })}
                options={[
                  { label: '即时计算', value: 'sync' },
                  { label: '排队执行', value: 'queue' },
                ]}
              />
              {execMode === 'queue' ? (
                <Select
                  size="small"
                  value={queuePriority}
                  style={{ width: 84 }}
                  onChange={(v) => dispatch({ type: 'SET_QUEUE_PRIORITY', priority: v as BioQueuePriority })}
                  options={[
                    { label: '高优', value: 'high' },
                    { label: '普通', value: 'normal' },
                    { label: '低优', value: 'low' },
                  ]}
                />
              ) : null}
            </>
          ) : null}
          {tool.sample ? (
            <Button
              icon={<FileTextOutlined />}
              onClick={() => {
                dispatch({ type: 'LOAD_SAMPLE', values: tool.sample! });
                message.success(`已载入「${tool.name}」科研示例数据`);
              }}
            >
              载入示例
            </Button>
          ) : null}
          <Button
            icon={<ReloadOutlined />}
            onClick={() => dispatch({ type: 'RESET', defaults: defaultsOf(tool) })}
          >
            重置
          </Button>
          <Button
            type="primary"
            icon={<ThunderboltOutlined />}
            loading={busy}
            onClick={submit}
            disabled={tool.upload ? !file : false}
          >
            {execMode === 'queue' && canUseQueue ? '提交队列' : '运行'}
          </Button>
            </>
          ) : null}
        </Flex>
      )}
    >
      {plasmidVisited&&<Activity mode={pageMode==='plasmid'?'visible':'hidden'}><Suspense fallback={<Spin/>}><SnapGeneWorkbench/></Suspense></Activity>}
      {pageMode === 'catalog'&&(
        <>
      <Row gutter={[16,16]}>
        <Col xs={24} lg={8} xl={7}>
          {screens.lg?<Card title="按科研任务选择" size="small" styles={{body:{padding:10}}}>{catalogPanel}</Card>:
           <><Button block type="primary" ghost aria-label="选择生信工具" onClick={()=>setCatalogOpen(true)}>选择生信工具 · {bioTaskOf(tool.id)?.label}</Button>
             <Drawer title="按科研任务选择" open={catalogOpen} onClose={()=>setCatalogOpen(false)} size="100%">{catalogPanel}</Drawer></>}
        </Col>
        <Col xs={24} lg={16} xl={17}>
          <Flex vertical gap={12}>
            {favoriteTools.length > 0 || recentTools.length > 0 ? (
              <Card size="small" styles={{ body: { padding: '8px 12px' } }}>
                <Flex gap={8} align="center" wrap>
                  {favoriteTools.length > 0 ? (
                    <Flex gap={4} align="center" wrap>
                      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                        <StarFilled style={{ color: palette.brand.amber500, marginInlineEnd: 4 }} />
                        常用：
                      </Typography.Text>
                      {favoriteTools.map((ft) => (
                        <Tag
                          key={ft.id}
                          color={ft.id === tool.id ? 'purple' : 'gold'}
                          variant="filled"
                          style={{ cursor: 'pointer', marginInlineEnd: 0 }}
                          onClick={() => pickTool(ft)}
                        >
                          {ft.name}
                        </Tag>
                      ))}
                    </Flex>
                  ) : null}
                  {recentTools.length > 0 ? (
                    <Flex gap={4} align="center" wrap>
                      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                        <HistoryOutlined style={{ marginInlineEnd: 4 }} />
                        最近：
                      </Typography.Text>
                      {recentTools.map((rt) => (
                        <Tag
                          key={rt.id}
                          color={rt.id === tool.id ? 'cyan' : 'default'}
                          variant="filled"
                          style={{ cursor: 'pointer', marginInlineEnd: 0 }}
                          onClick={() => pickTool(rt)}
                        >
                          {rt.name}
                        </Tag>
                      ))}
                    </Flex>
                  ) : null}
                </Flex>
              </Card>
            ) : null}

            <Card
              size="small"
              title={
                <Flex gap={8} align="center" wrap>
                  <ExperimentOutlined />
                  <span>{tool.name}</span>
                  <Tag variant="filled">{bioTaskOf(tool.id)?.label??'科研工具'}</Tag>
                </Flex>
              }
              extra={
                <Flex gap={8} align="center" wrap>
                  <Button
                    size="small"
                    type="text"
                    icon={isFav ? <StarFilled style={{ color: palette.brand.amber500 }} /> : <StarOutlined />}
                    onClick={() => {
                      dispatch({ type: 'TOGGLE_FAVORITE', toolId: tool.id });
                      message.success(isFav ? `已取消收藏「${tool.name}」` : `已收藏「${tool.name}」到顶部快捷栏`);
                    }}
                  >
                    {isFav ? '已收藏' : '收藏'}
                  </Button>
                </Flex>
              }
            >
              <Typography.Paragraph type="secondary" style={{ marginBottom: 12 }}>
                {BIO_TOOL_TEXT[tool.id]??tool.summary}
              </Typography.Paragraph>
              <Typography.Text strong style={{display:'block',marginBottom:8}}>输入数据与参数</Typography.Text>
              <Collapse ghost size="small" items={[{key:'details',label:'方法说明与开发接口',children:<Flex vertical gap={5}><Typography.Text type="secondary">{tool.summary}</Typography.Text>{tool.tip&&<Typography.Text>{tool.tip}</Typography.Text>}<Typography.Text code>{tool.method} {tool.path}</Typography.Text></Flex>}]}/>
              {tool.upload ? (
                <Flex vertical gap={8} style={{ marginBottom: 12 }}>
                  <Flex gap={8} wrap align="center">
                    <Upload
                      accept={tool.upload.accept}
                      maxCount={1}
                      beforeUpload={() => false}
                      onChange={({ fileList }) => {
                        const next = fileList[0]?.originFileObj as File | undefined;
                        dispatch({ type: 'SET_FILE', file: next ?? null });
                      }}
                      onRemove={() => dispatch({ type: 'SET_FILE', file: null })}
                      fileList={file ? [{ uid: '1', name: file.name, size: file.size }] : []}
                    >
                      <Button icon={<CloudUploadOutlined />}>{tool.upload.hint}</Button>
                    </Upload>
                    <Button icon={<FileTextOutlined />} onClick={() => setStorageOpen(true)}>
                      从文件空间选择
                    </Button>
                  </Flex>
                </Flex>
              ) : null}
              <Form layout="vertical" size="small">
                {tool.fields
                  .filter((f) => !f.showWhen || f.showWhen(values))
                  .map((f) => (
                    <Form.Item key={f.name} label={f.label} extra={f.hint} style={{ marginBottom: 12 }}>
                      <ToolFieldInput
                        field={f}
                        value={values[f.name]}
                        onChange={(v) => setField(f.name, v)}
                      />
                    </Form.Item>
                  ))}
              </Form>
            </Card>

            {error ? <Alert type="error" showIcon title="运行失败" description={error} /> : null}
            {busy ? (
              <Flex justify="center" style={{ padding: 24 }}>
                <Spin description="正在计算…">
                  <div style={{ width: 160, height: 40 }} />
                </Spin>
              </Flex>
            ) : null}
            {imageUrl ? (
              <Card size="small" title="质粒图谱" styles={{ body: { textAlign: 'center', padding: 12 } }}>
                <Image src={imageUrl} alt="质粒图谱" style={{ maxHeight: 520 }} />
              </Card>
            ) : null}
            {result
              ? (() => {
                  const resObj = (typeof result === 'object' && result !== null ? result : {}) as Record<
                    string,
                    unknown
                  >;
                  const plotCsv = typeof resObj.plot_csv === 'string' ? resObj.plot_csv : '';
                  const newickStr = typeof resObj.newick === 'string' ? resObj.newick : '';
                  const fastaStr = typeof resObj.fasta === 'string' ? resObj.fasta : '';
                  const tsvStr = typeof resObj.tsv === 'string' ? resObj.tsv : '';
                  const plotChart =
                    typeof resObj.plot_chart === 'string' ? resObj.plot_chart : newickStr ? 'tree' : 'bar';
                  const runEngine =
                    typeof resObj.engine === 'string' && resObj.engine ? resObj.engine : lastEngine;
                  const elapsedMs = typeof resObj.elapsed_ms === 'number' ? resObj.elapsed_ms : null;

                  return (
                    <Flex vertical gap={8}>
                      <Card size="small" styles={{ body: { padding: '8px 12px' } }}>
                        <Flex align="center" justify="space-between" wrap gap={8}>
                          <Flex align="center" gap={8} wrap>
                            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                              跨模块联动：将「{tool.name}」结果一键流转至下一步
                            </Typography.Text>
                            {runEngine ? (
                              <Tag
                                color={runEngine === 'labgo-golang' ? 'cyan' : 'default'}
                                variant="filled"
                                style={{ marginInlineEnd: 0 }}
                              >
                                {runEngine === 'labgo-golang' ? 'Golang 原生引擎' : runEngine}
                                {elapsedMs !== null ? ` · ${elapsedMs} ms` : ''}
                              </Tag>
                            ) : null}
                          </Flex>
                          <Flex gap={8} wrap>
                            {plotCsv || newickStr ? (
                              <Button
                                size="small"
                                type="primary"
                                onClick={() =>
                                  dispatch({
                                    type: 'HANDOFF_PLOT',
                                    payload: {
                                      title: tool.name,
                                      chart: plotChart,
                                      csv: plotCsv,
                                      newick: newickStr,
                                    },
                                  })
                                }
                              >
                                送去 PlotStudio 绘图
                              </Button>
                            ) : null}
                            {fastaStr ? (
                              <>
                                <Button
                                  size="small"
                                  onClick={() => {
                                    void navigator.clipboard?.writeText(fastaStr);
                                    message.success('已复制 FASTA，可直接粘贴到比对/进化树或保存至文件空间');
                                  }}
                                >
                                  复制 FASTA
                                </Button>
                                <Button
                                  size="small"
                                  icon={<DownloadOutlined />}
                                  onClick={() => triggerTextDownload(`${tool.id}.fasta`, fastaStr)}
                                >
                                  下载 FASTA
                                </Button>
                              </>
                            ) : null}
                            {tsvStr ? (
                              <Button
                                size="small"
                                icon={<DownloadOutlined />}
                                onClick={() =>
                                  triggerTextDownload(
                                    `${tool.id}.tsv`,
                                    tsvStr,
                                    'text/tab-separated-values;charset=utf-8',
                                  )
                                }
                              >
                                下载 TSV
                              </Button>
                            ) : null}
                            {plotCsv ? (
                              <Button
                                size="small"
                                onClick={() => {
                                  void navigator.clipboard?.writeText(plotCsv);
                                  message.success('已复制 CSV，可直接导入多维表格');
                                }}
                              >
                                复制 CSV（进多维表格）
                              </Button>
                            ) : null}
                            <Button
                              size="small"
                              onClick={() =>
                                navigate(
                                  handoffToAgent({
                                    source: '/bio-tools',
                                    title: `生信工具 · ${tool.name}`,
                                    prompt: `请基于「${tool.name}」的计算结果进行科研解读，并给出下一步实验或可视化建议：\n${JSON.stringify(result).slice(0, 1800)}`,
                                  }),
                                )
                              }
                            >
                              转交 AI 科研助手解读
                            </Button>
                          </Flex>
                        </Flex>
                      </Card>
                      <ResultView
                        data={result}
                        tool={tool}
                        onRunAIDesign={handleRunAIDesign}
                        onApplyFeature={handleApplyFeature}
                        onPageFastq={
                          tool.id === 'ngs_fastq_stream' || tool.id === 'ngs_fastq_upload'
                            ? handlePageFastq
                            : undefined
                        }
                      />
                    </Flex>
                  );
                })()
              : null}
            {!result && !imageUrl && !busy && !error ? (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description={
                  tool.sample
                    ? '载入示例可先了解输入格式；确认数据后点击运行，结果会在此显示。'
                    : '填好参数后点「运行」，结果会显示在这里'
                }
              />
            ) : null}
          </Flex>
        </Col>
      </Row>

      <Drawer
        title={
          <Flex gap={8} align="center">
            <RocketOutlined />
            <span>科研计算任务队列</span>
            <Tag color="cyan" variant="filled">
              仅本人任务
            </Tag>
          </Flex>
        }
        open={queueDrawerOpen}
        onClose={() => dispatch({ type: 'OPEN_QUEUE_DRAWER', open: false })}
        size="large"
        extra={
          <Button
            size="small"
            icon={<ReloadOutlined />}
            loading={queueLoading}
            onClick={() => dispatch({ type: 'REFRESH_QUEUE' })}
          >
            刷新
          </Button>
        }
      >
        <Flex vertical gap={12}>
          {queueMetrics ? (
            <Row gutter={[8, 8]}>
              <Col span={6}>
                <Card size="small" styles={{ body: { padding: 10 } }}>
                  <Statistic title="并发任务槽" value={queueMetrics.workers} />
                </Card>
              </Col>
              <Col span={6}>
                <Card size="small" styles={{ body: { padding: 10 } }}>
                  <Statistic title="排队 / 运行" value={`${queueMetrics.queued} / ${queueMetrics.running}`} />
                </Card>
              </Col>
              <Col span={6}>
                <Card size="small" styles={{ body: { padding: 10 } }}>
                  <Statistic title="已完成" value={queueMetrics.completed} />
                </Card>
              </Col>
              <Col span={6}>
                <Card size="small" styles={{ body: { padding: 10 } }}>
                  <Statistic
                    title="P95 耗时"
                    value={queueMetrics.p95_elapsed_ms}
                    suffix="ms"
                    precision={2}
                  />
                </Card>
              </Col>
            </Row>
          ) : null}

          <Alert
            type="info"
            showIcon
            title="任务执行规则"
            description={`队列容量上限 ${queueMetrics?.max_queue_size ?? 128}，按任务优先级调度；单任务最长 45 秒，仅显示本人可访问的计算结果。`}
          />

          <Table
            size="small"
            rowKey="id"
            loading={queueLoading && queueJobs.length === 0}
            pagination={{ pageSize: 8 }}
            dataSource={queueJobs}
            locale={{ emptyText: '暂无队列任务，可在右上角切换「排队执行」并点击「提交队列」' }}
            columns={[
              {
                title: '模块',
                dataIndex: 'module',
                key: 'module',
                render: (mod: string, rec) => {
                  const matched = toolByModule(mod);
                  return (
                    <Flex vertical gap={2}>
                      <Typography.Text strong={rec.id === activeJobId} style={{ fontSize: 12 }}>
                        {matched ? matched.name : mod}
                      </Typography.Text>
                      <Typography.Text type="secondary" style={{ fontSize: 11 }}>
                        {rec.id}
                      </Typography.Text>
                    </Flex>
                  );
                },
              },
              {
                title: '优先级',
                dataIndex: 'priority',
                key: 'priority',
                width: 68,
                render: (p: BioQueuePriority) => {
                  const meta = PRIORITY_META[p] ?? PRIORITY_META.normal;
                  return (
                    <Tag color={meta.color} variant="filled" style={{ marginInlineEnd: 0 }}>
                      {meta.label}
                    </Tag>
                  );
                },
              },
              {
                title: '状态',
                dataIndex: 'status',
                key: 'status',
                width: 82,
                render: (s: BioJobStatus) => {
                  const meta = JOB_STATUS_META[s] ?? JOB_STATUS_META.queued;
                  return (
                    <Tag color={meta.color} variant="filled" style={{ marginInlineEnd: 0 }}>
                      {meta.label}
                    </Tag>
                  );
                },
              },
              {
                title: '耗时',
                dataIndex: 'elapsed_ms',
                key: 'elapsed_ms',
                width: 76,
                render: (ms?: number) => (ms !== undefined && ms > 0 ? `${ms} ms` : '—'),
              },
              {
                title: '操作',
                key: 'actions',
                width: 112,
                render: (_: unknown, rec) => {
                  if (rec.status === 'queued' || rec.status === 'running') {
                    return (
                      <Button
                        size="small"
                        danger
                        icon={<StopOutlined />}
                        onClick={() => dispatch({ type: 'CANCEL_JOB', jobId: rec.id })}
                      >
                        取消
                      </Button>
                    );
                  }
                  if (rec.status === 'completed') {
                    return (
                      <Button
                        size="small"
                        type="primary"
                        onClick={() => {
                          const matched = toolByModule(rec.module);
                          if (matched && matched.id !== toolId) {
                            pickTool(matched);
                          }
                          dispatch({ type: 'LOAD_JOB_RESULT', jobId: rec.id });
                        }}
                      >
                        载入结果
                      </Button>
                    );
                  }
                  return (
                    <Typography.Text type="secondary" style={{ fontSize: 11 }}>
                      {rec.error ? rec.error.slice(0, 28) : '—'}
                    </Typography.Text>
                  );
                },
              },
            ]}
          />
        </Flex>
      </Drawer>
        </>
      )}
      <FileStoragePickerModal
        open={storageOpen}
        onClose={() => setStorageOpen(false)}
        accept={tool.upload?.accept}
        title={`从文件空间选择 · ${tool.name}`}
        onSelect={(pickedFile) => dispatch({ type: 'SET_FILE', file: pickedFile })}
      />
    </PageShell>
  );
}
