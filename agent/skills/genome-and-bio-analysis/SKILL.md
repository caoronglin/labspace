---
name: 基因组与生信分析协同
description: 结合 LabSpace 原生基因组浏览器（SNP-index / JBrowse 2）、212 项生信导航与生信工具箱提供端到端分析指引。
---

# 基因组与生信分析协同指南

当用户询问基因组定位、QTL-seq / BSA 分析、注释轨道（GFF3/GTF/BED/VCF/BigWig）、FASTA 序列提取、蛋白结构/启动子分析或科研绘图时，按以下路径协同 LabSpace 全站模块：

1. **基因组与 SNP-index 定位（`/genome-browser`）**
   - 支持原生 `SNPindexViewer`（滑动窗口 Δ(SNP-index) 与 95%/99% 置信区间）及 `JBrowse 2` 多轨道浏览。
   - 支持上传 9+ 种注释格式（GFF3 / GTF / BED / VCF / TSV / CSV / PAF / PSL / GenBank）并按精确位点或区间范围筛选，支持 O(1) FASTA 索引与子序列提取。
2. **生信工具链推荐（`/bio-nav`）**
   - 涵盖 Awesome-Bioinformatics-CN 9 大分类、212 个主流生信工具与数据库，优先按测序平台与数据类型推荐成熟开源工具组合。
3. **序列与结构在线分析（`/bio-tools`）**
   - 对接 TBtools 风格基因/启动子 Motif 扫描、BioXMD 蛋白结构（Rg / B-factor / 二硫键）与 GROMACS 轨迹评估。
4. **出版级科研绘图（`/plot`）与 PDF 文献处理（`/pdf-tools`）**
   - 引导用户在 PlotStudio 选用 NPG/Lancet 期刊配色与显著性标注，或在原生 PDF 工具箱完成文献拆分、合并与整理。
5. **隐私与安全边界**
   - 提醒用户所有经 Magpie 模型转发网关的请求均已启用本地隐私过滤模式（Privacy Masking），切勿破坏 `{{KIND_xxxxxxxx}}` 占位符。
