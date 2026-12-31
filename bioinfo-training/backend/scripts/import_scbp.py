#!/usr/bin/env python3
"""从 theislab/single-cell-best-practices (Apache-2.0) 导入完整课程为平台种子 YAML。

读取上游 myst.yml 的 ToC 与全部 .md / .ipynb markdown 单元格，生成：
    backend/seed/courses/SC-BEST-PRACTICES.yaml
模块按上游 Part 组织，每章一个课时；保留原版章节链接与关键代码。
"""
from __future__ import annotations

import json
import re
import yaml
from pathlib import Path

SRC = Path("/tmp/scbp/jupyter-book")
OUT = Path(__file__).resolve().parents[1] / "seed" / "courses" / "SC-BEST-PRACTICES.yaml"

# 模块定义：(上游标题片段, 中文标题, 导读)
MODULE_DEFS = [
    ("Introduction", "第一单元：单细胞分析导论与数据结构", "建立单细胞多组学分析的整体框架，理解 AnnData / MuData 数据模型与生态互操作。"),
    ("RNA", "第二单元：scRNA-seq 数据与预处理", "从测序数据生成到质控、归一化、高变基因选择与降维，掌握全流程最佳实践。"),
    ("Identifying cellular structure", "第三单元：细胞结构识别", "聚类、细胞类型注释与跨批次整合：如何避免过校正与生物学信号丢失。"),
    ("Inferring trajectories", "第四单元：轨迹推断与 RNA 速度", "拟时序、RNA velocity 与谱系追踪，理解发育与分化过程的推断假设。"),
    ("Dealing with conditions", "第五单元：条件比较与差异分析", "差异表达、组成变化、通路富集与扰动建模，处理生物学重复与混杂因素。"),
    ("Modeling mechanisms", "第六单元：调控机制建模与反卷积", "基因调控网络、细胞通讯与 bulk 反卷积，从相关走向机制假设。"),
    ("Chromatin Accessibility", "第七单元：染色质可及性（scATAC-seq）", "scATAC-seq 的质控、降维聚类、Peak/Motif 与 ATAC 调控网络。"),
    ("Spatial omics", "第八单元：空间组学", "空间数据结构、邻域分析、空间域、SVGs、空间反卷积与插补。"),
    ("Surface protein", "第九单元：表面蛋白（CITE-seq）", "ADT 质控、归一化、双细胞检测、降维、批次校正与注释。"),
    ("Adaptive immune receptor repertoire", "第十单元：免疫受体库与多模态整合", "TCR/BCR 剖析、克隆型与特异性，以及多模态整合、生态与 GPU 加速。"),
]

# 常见章节题名中文对照（未命中则保留英文原题）
CN_TITLES = {
    "preamble": "单细胞最佳分析实践：序言",
    "prior_art": "单细胞组学发展脉络与先修基础",
    "fundamental_data_structures_and_frameworks": "基础数据结构：AnnData 与 scverse 框架",
    "advanced_data_structures_and_frameworks": "进阶数据结构与 MuData 多模态框架",
    "scrna_seq": "scRNA-seq 数据生成原理",
    "raw_data_processing": "从原始测序数据到表达矩阵",
    "quality_control": "质量控制（QC）与双细胞/环境 RNA",
    "normalization": "归一化与深度校正",
    "feature_selection": "高变基因（HVG）选择",
    "dimensionality_reduction": "降维：PCA、邻域图与 UMAP",
    "clustering": "聚类与分辨率选择",
    "annotation": "细胞类型注释与自动注释",
    "integration": "批次整合与标签迁移",
    "pseudotemporal": "拟时序与轨迹推断",
    "rna_velocity": "RNA velocity 与细胞状态流向",
    "lineage_tracing": "谱系追踪与细胞命运",
    "differential_gene_expression": "差异基因表达分析",
    "compositional": "细胞组成与比例变化分析",
    "gsea_pathway": "通路与基因集富集分析",
    "perturbation_modeling": "扰动建模与因果推断",
    "gene_regulatory_networks": "基因调控网络（GRN）推断",
    "cell_cell_communication": "细胞-细胞通讯分析",
    "bulk_deconvolution": "Bulk 转录组反卷积",
    "introduction": "染色质可及性 / 空间组学导论",
    "dimensionality_reduction_clustering": "scATAC 降维与聚类",
    "peaks_motifs": "Peak 与 Motif 分析",
    "gene_regulatory_networks_atac": "scATAC 调控网络",
    "data_structures": "空间数据结构与坐标系",
    "neighborhood": "空间邻域分析",
    "domains": "空间域识别",
    "spatially_variable_genes": "空间可变基因（SVGs）",
    "deconvolution": "空间反卷积",
    "imputation": "空间转录组插补",
    "doublet_detection": "表面蛋白双细胞检测",
    "batch_correction": "表面蛋白批次校正",
    "ir_profiling": "免疫受体库剖析",
    "clonotype": "克隆型与克隆扩增",
    "specificity": "抗原特异性预测",
    "paired_integration": "配对多模态整合",
    "advanced_integration": "高级多模态整合",
    "interoperability": "scverse 生态互操作",
    "rapids_singlecell": "GPU 加速单细胞分析（rapids-singlecell）",
    "outlook": "单细胞分析展望",
}

# 以文件路径区分的准确中文标题（同名 slug 在多个模块出现，不能只按 stem 查表）
CN_TITLES_BY_PATH = {
    "preamble": "单细胞最佳分析实践：序言",
    "introduction/prior_art": "单细胞组学发展脉络与先修基础",
    "introduction/fundamental_data_structures_and_frameworks": "基础数据结构：AnnData 与 scverse 框架",
    "introduction/advanced_data_structures_and_frameworks": "进阶数据结构与 MuData 多模态框架",
    "introduction/scrna_seq": "scRNA-seq 数据生成原理",
    "introduction/raw_data_processing": "从原始测序数据到表达矩阵",
    "preprocessing_visualization/quality_control": "质量控制（QC）与双细胞/环境 RNA",
    "preprocessing_visualization/normalization": "归一化与深度校正",
    "preprocessing_visualization/feature_selection": "高变基因（HVG）选择",
    "preprocessing_visualization/dimensionality_reduction": "降维：PCA、邻域图与 UMAP",
    "cellular_structure/clustering": "聚类与分辨率选择",
    "cellular_structure/annotation": "细胞类型注释与自动注释",
    "cellular_structure/integration": "批次整合与标签迁移",
    "trajectories/pseudotemporal": "拟时序与轨迹推断",
    "trajectories/rna_velocity": "RNA velocity 与细胞状态流向",
    "trajectories/lineage_tracing": "谱系追踪与细胞命运",
    "conditions/differential_gene_expression": "差异基因表达分析",
    "conditions/compositional": "细胞组成与比例变化分析",
    "conditions/gsea_pathway": "通路与基因集富集分析",
    "conditions/perturbation_modeling": "扰动建模与因果推断",
    "mechanisms/gene_regulatory_networks": "基因调控网络（GRN）推断",
    "mechanisms/cell_cell_communication": "细胞-细胞通讯分析",
    "deconvolution/bulk_deconvolution": "Bulk 转录组反卷积",
    "chromatin_accessibility/introduction": "染色质可及性导论",
    "chromatin_accessibility/quality_control": "scATAC-seq 质量控制",
    "chromatin_accessibility/dimensionality_reduction_clustering": "scATAC 降维与聚类",
    "chromatin_accessibility/peaks_motifs": "Peak 与 Motif 分析",
    "chromatin_accessibility/gene_regulatory_networks_atac": "scATAC 调控网络",
    "spatial/introduction": "空间组学导论",
    "spatial/data_structures": "空间数据结构与坐标系",
    "spatial/neighborhood": "空间邻域分析",
    "spatial/domains": "空间域识别",
    "spatial/spatially_variable_genes": "空间可变基因（SVGs）",
    "spatial/deconvolution": "空间反卷积",
    "spatial/imputation": "空间转录组插补",
    "surface_protein/quality_control": "表面蛋白（ADT）质量控制",
    "surface_protein/normalization": "表面蛋白归一化",
    "surface_protein/doublet_detection": "表面蛋白双细胞检测",
    "surface_protein/dimensionality_reduction": "表面蛋白降维",
    "surface_protein/batch_correction": "表面蛋白批次校正",
    "surface_protein/annotation": "表面蛋白细胞类型注释",
    "air_repertoire/ir_profiling": "免疫受体库剖析",
    "air_repertoire/clonotype": "克隆型与克隆扩增",
    "air_repertoire/specificity": "抗原特异性预测",
    "air_repertoire/multimodal_integration": "整合 AIR 与转录组",
    "multimodal_integration/paired_integration": "配对多模态整合",
    "multimodal_integration/advanced_integration": "高级多模态整合",
    "introduction/interoperability": "scverse 生态互操作",
    "introduction/rapids_singlecell": "GPU 加速单细胞分析（rapids-singlecell）",
    "outlook": "单细胞分析展望",
}

# 每模块自测题（基于上游最佳实践结论）
MODULE_QUIZZES = {
    1: [
        ("AnnData 的 X、obs、var 分别存放什么？", ["表达矩阵（细胞×基因）", "细胞元数据", "基因元数据"], "顺序对应 X / obs / var；三者通过 obs_names 与 var_names 对齐。"),
        ("为什么单细胞生态强调 AnnData / MuData 互操作？", ["减少重复转换与信息丢失", "提升绘图分辨率", "替代统计检验"], "统一数据模型让 scanpy、scvi、squidpy 等工具共享同一份对象与注释。"),
    ],
    2: [
        ("scRNA-seq 数据为什么零值特别多？", ["drop-out 与低捕获效率", "基因不表达", "测序深度过高"], "低 mRNA 捕获导致技术性零值，但也可能是真实生物学沉默，QC 不能简单删零。"),
        ("归一化与 HVG 选择的正确顺序通常是？", ["先归一化 → 再选 HVG", "先 HVG → 再归一化", "两者互不相关"], "最佳实践要求在归一化后的对数尺度上选高变基因，避免深度偏差主导方差。"),
        ("QC 阈值设定最应警惕什么？", ["误删真实生物学群体", "阈值太宽松", "不看线粒体比例"], "QC 与生物学混杂（如高代谢细胞线粒体比例高），需结合分布与生物学背景。"),
    ],
    3: [
        ("聚类分辨率过高会导致什么？", ["过度切分同一细胞类型", "所有细胞聚成一类", "自动修正批次效应"], "分辨率越高簇越多，需结合标志基因与生物学知识判断是否过度拆分。"),
        ("批次整合时为何要警惕“过校正”？", ["可能抹平真实生物学差异", "会让表达量变高", "只影响 UMAP 不影响聚类"], "整合过度会把处理组与对照组强行混合，应先保留未整合 result 作对照。"),
    ],
    4: [
        ("RNA velocity 依赖哪两类转录本区分？", ["未剪接与已剪接 mRNA", "线粒体与核基因", "甲基化与乙酰化"], "未剪接（pre-mRNA）与已剪接成熟 mRNA 的比例可估计转录动力学方向。"),
        ("拟时序结果应如何解读？", ["是一种推断假设，需实验验证", "等同于真实谱系", "由测序深度决定"], "轨迹推断基于表达相似性，不能单独证明细胞命运因果关系。"),
    ],
    5: [
        ("单细胞差异表达为何强调伪重复（pseudobulk）或合适统计模型？", ["避免把细胞当独立生物学重复导致假阳性", "让 p 值更小", "替代归一化"], "同一供体的细胞不是独立生物学重复；忽略供体层级会严重膨胀显著性。"),
        ("组成变化分析回答的问题与 DEG 有何不同？", ["细胞类型比例是否变化", "某基因表达量是否变化", "测序仪是否故障"], "compositional 分析关注各群占比，DEG 关注群内基因表达差异，二者互补。"),
    ],
    6: [
        ("细胞通讯推断的配体-受体共表达为什么只是“候选”？", ["转录水平不等于蛋白活性与空间接触", "基因名拼错", "数据库太小"], "需结合空间邻近、蛋白丰度与通路活性做多层验证。"),
        ("GRN 推断最需要哪类信号？", ["转录因子与靶基因的共变/调控证据", "细胞数量", "测序平台型号"], "单细胞共表达结合创伤或扰动信号可提升调控网络推断可信度。"),
    ],
    7: [
        ("scATAC-seq 的峰（peak）矩阵特征是什么？", ["细胞 × 基因组区间，高度稀疏", "细胞 × 蛋白丰度", "空间像素 × 基因"], "ATAC 记录开放染色质区间，稀疏性远高于 RNA，常用 LSI 而非 PCA 降维。"),
        ("为什么 scATAC 常用 LSI 而不是 PCA？", ["对稀疏二值/计数矩阵更稳健", "运行更慢", "不需要峰调用"], "LSI（潜在语义索引）适合高维稀疏文本状矩阵，是 Signac/ArchR 的标准做法。"),
    ],
    8: [
        ("空间可变基因（SVG）与 HVG 的差别是？", ["SVG 额外考虑空间自相关", "HVG 只能用于空间数据", "两者完全相同"], "SVG 检测表达随空间位置显著变化（如 Moran's I），而非仅总体方差高。"),
        ("空间反卷积的目的是？", ["估计每个 spot 中细胞类型比例", "提高测序 reads 数", "替代 H&E 染色"], "Visium 等 spot 包含多个细胞，需借助单细胞参考推断组成比例。"),
    ],
    9: [
        ("CITE-seq 的 ADT 归一化为什么不能照搬 RNA 的 log1p？", ["ADT 存在背景抗体与不同量级，需去背景与 CLR/DSB", "ADT 是整数计数", "RNA 不能归一化"], "表面蛋白有抗体背景与非特异性结合，需专门去背景（DSB/CLR）。"),
        ("表面蛋白为什么有助于双细胞检测？", ["两类细胞的表面标志会同时高表达", "ADT reads 更长", "蛋白不会降解"], "ADT 可揭示同型或异型双细胞的混合标志，补充 RNA 双细胞检测。"),
    ],
    10: [
        ("克隆型（clonotype）通常由什么定义？", ["TCR/BCR 的 V(D)J 序列与 CDR3", "细胞大小", "线粒体突变"], "CDR3 互补决定区决定抗原识别，是定义克隆扩增的核心。"),
        ("多模态整合中“成对（paired）”指的是？", ["同一细胞同时测得多种模态", "两个样本配对", "两份代码配对"], "CITE-seq、10x Multiome 在同一细胞上同时测 RNA+ADT 或 RNA+ATAC。"),
    ],
}


def _latex_to_text(expr: str) -> str:
    """把常见 LaTeX 数学片段转为可读纯文本，移除 $ 与反斜杠命令。"""
    s = expr.strip()
    s = s.replace("\\\\", " ").replace("&", " ")
    s = re.sub(r"\\begin\{[^{}]*\}|\\end\{[^{}]*\}", " ", s)
    for _ in range(4):
        s = re.sub(r"\\frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}", r"(\1)/(\2)", s)
        s = re.sub(
            r"\\(?:text|mathrm|mathbf|mathit|mathcal|mathbb|operatorname|mathop)\s*\{([^{}]*)\}",
            r"\1",
            s,
        )
    s = re.sub(r"\\sqrt\s*\{([^{}]*)\}", r"√(\1)", s)
    symbols = {
        r"\mu": "μ", r"\alpha": "α", r"\beta": "β", r"\gamma": "γ", r"\delta": "δ",
        r"\epsilon": "ε", r"\lambda": "λ", r"\sigma": "σ", r"\theta": "θ", r"\pi": "π",
        r"\rho": "ρ", r"\tau": "τ", r"\phi": "φ", r"\omega": "ω", r"\sum": "Σ",
        r"\prod": "Π", r"\int": "∫", r"\partial": "∂", r"\infty": "∞", r"\times": "×",
        r"\cdot": "·", r"\pm": "±", r"\approx": "≈", r"\neq": "≠", r"\leq": "≤",
        r"\geq": "≥", r"\le": "≤", r"\ge": "≥", r"\in": "∈", r"\notin": "∉",
        r"\subset": "⊂", r"\to": "→", r"\rightarrow": "→", r"\leftarrow": "←",
        r"\mid": "|", r"\ldots": "…", r"\dots": "…", r"\quad": " ", r"\qquad": " ",
        r"\,": " ", r"\;": " ", r"\!": "", r"\left": "", r"\right": "",
    }
    for k, v in sorted(symbols.items(), key=lambda kv: -len(kv[0])):
        s = s.replace(k, v)
    s = re.sub(r"\\(?:nolimits|limits)\b", "", s)
    s = re.sub(r"\\[A-Za-z]+\*?", "", s)
    s = s.replace("{", "").replace("}", "").replace("\\", "")
    s = re.sub(r"\s+", " ", s).strip()
    s = re.sub(r"\(\s+", "(", s)
    s = re.sub(r"\s+\)", ")", s)
    return s


def _clean_inline(text: str) -> str:
    """清理行内 Markdown / LaTeX / MyST 标记，保留可读文字。"""
    text = re.sub(r"\$([^$\n]+)\$", lambda m: _latex_to_text(m.group(1)), text)
    # 引用角色整体移除（避免把引用键文本混入正文，也避免吞掉前一个单词）
    text = re.sub(r"\s*\{cite(?::[a-z]+)?\}`[^`]*`", "", text)
    text = re.sub(r"\{[A-Za-z0-9:_-]+\}`([^`]*)`", r"\1", text)
    text = re.sub(r"\{[A-Za-z0-9:_-]+\}\[([^\]]*)\]", r"\1", text)
    text = re.sub(r"!\[[^\]]*\]\([^)]*\)", "", text)
    text = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", text)
    # 先移除 HTML 标签（含属性），再把剩余 <术语> 还原为纯文字
    text = re.sub(r"<!--.*?-->", "", text, flags=re.S)
    text = re.sub(
        r"</?(?:div|p|span|sup|sub|br|hr|img|figure|figcaption|a|blockquote|strong|em|b|i|code|pre)\b[^>]*>",
        "",
        text,
        flags=re.I,
    )
    text = re.sub(r"<([A-Za-z][^<>\n]{1,120})>", r"\1", text)
    text = re.sub(r"\*\*([^*]+)\*\*", r"\1", text)
    text = re.sub(r"__([^_]+)__", r"\1", text)
    text = re.sub(r"(?<!\*)\*([^*\n]+)\*(?!\*)", r"\1", text)
    text = re.sub(r"`([^`\n]+)`", r"\1", text)
    # 兜底清理未包裹在角色里的引用键（支持小写/数字/Unicode 词尾；不吞前词）
    text = re.sub(r"(?<![A-Za-z0-9])[A-Za-z]{1,20}:[A-Za-z0-9][\w./-]*", "", text)
    # 移除引用键后收敛孤立标点与空括号
    text = re.sub(r"\(\s*[,;:]?\s*\)", "", text)
    text = re.sub(r"\(\s*\)", "", text)
    text = re.sub(r"\[\s*[,;:]?\s*\]", "", text)
    text = re.sub(r"\{\s*[,;:]?\s*\}", "", text)
    text = re.sub(r"(\s*,\s*){2,}", ", ", text)
    text = re.sub(r",\s*([).;:!?])", r"\1", text)
    text = re.sub(r"([(])\s*,\s*", r"\1", text)
    text = re.sub(r"(?<!\.)\.{2}(?!\.)", ".", text)
    text = re.sub(r"\s+([,.;:!?])(?=\s|$)", r"\1", text)
    text = re.sub(r"([,;])\s*$", "", text)
    # 任意残余 LaTeX 命令 / 美元符号
    text = re.sub(r"\\[A-Za-z]+\*?", "", text).replace("\\", "").replace("$", "")
    text = re.sub(r"\s{2,}", " ", text).strip()
    return text.replace("&nbsp;", " ").replace("&amp;", "&")


def clean_myst(text: str) -> str:
    """把上游 Markdown / MyST 清洗成平台纯文本格式（无围栏、无 :::、无失效图片、无 LaTeX/引用键）。"""
    text = re.sub(r"^---\n.*?\n---\n", "", text, flags=re.S)
    text = re.sub(r"^\([^)]+\)=\s*$", "", text, flags=re.M)
    text = re.sub(r"<!--.*?-->", "", text, flags=re.S)
    # 展示数学与跨行数学先整体转成纯文本
    text = re.sub(r"\$\$(.*?)\$\$", lambda m: "\n\n" + _latex_to_text(m.group(1)) + "\n\n", text, flags=re.S)
    text = re.sub(r"(?<!\\)\$(?!\$)(.+?)(?<!\\)\$(?!\$)", lambda m: _latex_to_text(m.group(1)), text, flags=re.S)
    lines = text.splitlines()
    out: list[str] = []

    def add_prose(line: str) -> None:
        s = line.strip()
        if not s:
            out.append("")
            return
        if re.fullmatch(r":{3,}", s) or s.startswith("```"):
            return
        if re.match(r"^:[A-Za-z0-9_-]+:", s):
            return
        heading = re.match(r"^#{1,6}\s+(.*)$", s)
        if heading:
            s = heading.group(1).strip()
        s = re.sub(r"^>\s?", "", s)
        s = re.sub(r"^[-*+]\s+", "• ", s)
        s = _clean_inline(s)
        if s:
            out.append(s)

    i = 0
    while i < len(lines):
        raw = lines[i]
        stripped = raw.strip()
        directive = re.match(r"^:::\{?([A-Za-z0-9_-]+)\}?\s*(.*)$", stripped)
        if directive:
            kind = directive.group(1).lower()
            title = directive.group(2).strip()
            body: list[str] = []
            depth = 1
            i += 1
            while i < len(lines):
                st = lines[i].strip()
                if re.match(r"^:::\{?[A-Za-z0-9_-]+\}?", st):
                    depth += 1
                elif re.fullmatch(r":{3,}", st):
                    depth -= 1
                    if depth == 0:
                        i += 1
                        break
                if depth > 0:
                    body.append(lines[i])
                i += 1
            if kind in ("figure", "image", "code", "code-cell", "math"):
                continue
            if title and kind in (
                "admonition", "tip", "note", "warning", "important", "caution", "attention", "error", "hint",
            ):
                add_prose(f"【{title}】")
            for ln in body:
                if re.match(r"^\s*:[A-Za-z0-9_-]+:", ln):
                    continue
                add_prose(ln)
            continue
        if stripped.startswith("```"):
            info = stripped[3:].strip()
            block: list[str] = []
            i += 1
            while i < len(lines) and not lines[i].strip().startswith("```"):
                block.append(lines[i])
                i += 1
            if i < len(lines):
                i += 1
            if info.startswith("{"):
                m = re.match(r"\{([A-Za-z0-9_-]+)\}\s*(.*)", info)
                kind = (m.group(1) if m else "").lower()
                title = (m.group(2) if m else "").strip()
                if kind in ("image", "figure", "math", "eval"):
                    continue
                if title and kind in (
                    "admonition", "tip", "note", "warning", "important", "caution", "attention", "error", "hint",
                ):
                    add_prose(f"【{title}】")
                for ln in block:
                    if re.match(r"^\s*:[A-Za-z0-9_-]+:", ln):
                        continue
                    add_prose(ln)
                continue
            out.append("")
            for ln in block:
                out.append("    " + ln.rstrip() if ln.strip() else "")
            out.append("")
            continue
        add_prose(raw)
        i += 1

    cleaned: list[str] = []
    prev_blank = False
    for ln in out:
        blank = not ln.strip()
        if blank and prev_blank:
            continue
        cleaned.append("" if blank else ln)
        prev_blank = blank
    return "\n".join(cleaned).strip()


def extract(file_path: Path) -> dict:
    if file_path.suffix == ".md":
        raw = file_path.read_text(encoding="utf-8", errors="replace")
        title_m = re.search(r"^#\s+(.+)", raw, flags=re.M)
        return {"title": title_m.group(1).strip() if title_m else file_path.stem.replace("_", " ").title(),
                "prose": clean_myst(raw), "code": ""}
    nb = json.loads(file_path.read_text(encoding="utf-8", errors="replace"))
    title = file_path.stem.replace("_", " ").title()
    prose_parts: list[str] = []
    code_parts: list[str] = []
    for cell in nb.get("cells", []):
        src = "".join(cell.get("source") or [])
        if cell.get("cell_type") == "markdown":
            h1 = re.search(r"^#\s+(.+)", src, flags=re.M)
            if h1 and title.lower() == file_path.stem.replace("_", " ").title().lower():
                title = h1.group(1).strip()
            cleaned = clean_myst(src)
            if len(cleaned) > 20:
                prose_parts.append(cleaned)
        elif cell.get("cell_type") == "code" and len(code_parts) < 2:
            lines = [ln for ln in src.splitlines() if not ln.strip().startswith("#") and ln.strip()]
            body = "\n".join(lines[:18]).strip()
            if body and ("sc." in body or "anndata" in body or "squidpy" in body or "scanpy" in body or "import " in body):
                code_parts.append(body[:700])
    return {"title": title, "prose": "\n\n".join(prose_parts), "code": "\n\n".join(code_parts)}


def slug_of(file_path: str) -> str:
    return Path(file_path).stem


def module_index(parts: list[str], file_path: str) -> int:
    # 上游 ToC 的嵌套标题（parts）决定模块；RNA 大部下再分子部
    labels = " | ".join(parts)
    top = parts[0] if parts else "Introduction"
    if top == "Introduction":
        return 0  # 序言、发展脉络与 AnnData / MuData 数据结构
    if "Data basics" in labels or "Preprocessing and visualization" in labels:
        return 1
    if "Identifying cellular structure" in labels:
        return 2
    if "Inferring trajectories" in labels:
        return 3
    if "Dealing with conditions" in labels:
        return 4
    if "Modeling mechanisms" in labels or "Deconvolution" in labels:
        return 5
    mapping = {
        "Chromatin Accessibility": 6,
        "Spatial omics": 7,
        "Surface protein": 8,
        "Adaptive immune receptor repertoire": 9,
        "Multimodal integration": 9,
        "Ecosystem and performance": 9,
    }
    return mapping.get(top, 9)


def yaml_multiline(text: str, indent: int = 10) -> str:
    """输出 block scalar，避免 YAML 长文本转义问题。"""
    pad = " " * indent
    lines = [pad + ln if ln.strip() else "" for ln in text.strip().splitlines()]
    return "|\n" + "\n".join(lines) + "\n"


def main() -> None:
    toc = yaml.safe_load((SRC / "myst.yml").read_text(encoding="utf-8"))["project"]["toc"]

    def walk(items, parts=None):
        out = []
        for it in items:
            if "file" in it:
                out.append((parts or [], it["file"]))
            if "children" in it:
                out += walk(it["children"], (parts or []) + [it.get("title", "")])
        return out

    entries = [(p, f) for p, f in walk(toc) if not f.startswith(("acknowledgements", "glossary", "CHANGELOG"))]
    buckets: dict[int, list[tuple[list[str], str]]] = {i: [] for i in range(10)}
    for parts, f in entries:
        buckets[module_index(parts, f)].append((parts, f))

    lines = [
        "# 由 theislab/single-cell-best-practices (Apache-2.0) 全本导入并投影到平台课程体系",
        "# 来源：https://www.sc-best-practices.org/  ·  引用：Heumos et al., Nat Rev Genet 2023",
        "schema_version: 1",
        "code: SC-BEST-PRACTICES",
        "title: 单细胞最佳分析实践（Single-cell Best Practices）",
        "category: singlecell",
        "summary: 全本导入 theislab/single-cell-best-practices：从 AnnData 数据结构、scRNA-seq 预处理、细胞结构、轨迹与条件分析，到 scATAC-seq、空间组学、表面蛋白与免疫受体库，共 50 章完整内容与互动自测。",
        "objectives:",
    ]
    for _, cn, desc in MODULE_DEFS:
        lines.append(f"- {cn}：{desc}")
    lines += ["is_public: true", "estimated_hours: 48", "instructor: null", "modules:"]

    for mi, (_, cn, desc) in enumerate(MODULE_DEFS, 1):
        lines.append(f"- position: {mi}")
        lines.append(f"  title: {cn}")
        lines.append(f"  description: {desc}")
        lines.append(f"  content: {desc}")
        lines.append("  lessons:")
        for li, (parts, f) in enumerate(buckets[mi - 1], 1):
            fp = SRC / f
            info = extract(fp)
            slug = slug_of(f)
            path_key = f.rsplit(".", 1)[0]
            cn_title = CN_TITLES_BY_PATH.get(path_key) or CN_TITLES.get(slug, info["title"])
            origin = f"https://www.sc-best-practices.org/{f.rsplit('.', 1)[0]}.html"
            prose = info["prose"][:3200]
            body = [
                f"原版章节：{origin}",
                f"章节路径：{' / '.join(parts)}" if parts else "章节路径：Introduction",
                "",
                f"【本章导读】{cn_title}（{info['title']}）",
                desc,
                "",
                "【原书要点（节选）】",
                prose,
            ]
            if info["code"]:
                body += ["", "【关键代码（Scanpy / scverse）】"]
                body += ["    " + ln if ln.strip() else "" for ln in info["code"].splitlines()]
            quiz = MODULE_QUIZZES.get(mi, [])
            if quiz and li == len(buckets[mi - 1]):
                body += ["", "【随堂自测（在课程「随堂自测」页签中作答并查看解析）】"]
                for qi, (q, opts, _ans) in enumerate(quiz, 1):
                    body.append(f"{qi}. {q}")
            lines.append(f"  - position: {li}")
            lines.append(f"    title: {cn_title}")
            lines.append("    content: " + yaml_multiline("\n".join(body), 10).rstrip("\n"))

    OUT.write_text("\n".join(lines) + "\n", encoding="utf-8")
    # 同时导出互动自测数据（正确答案位置按模块轮转，避免总是 A）
    ts_path = OUT.parents[3] / "frontend" / "src" / "data" / "scbpPractice.ts"
    ts_lines = [
        "/** 由 theislab/single-cell-best-practices 课程要点生成的随堂自测（Apache-2.0）。 */",
        "import type { ModulePractice } from './rnaseqPractice';",
        "",
        "export const SCBP_PRACTICE: Record<number, ModulePractice> = {",
    ]
    # 为每模块生成 2~3 题，按模块映射到该模块的最后一章
    topic_map = ['sc_data', 'sc_qc', 'sc_cluster', 'sc_velocity', 'sc_de', 'sc_grn', 'sc_atac', 'sc_spatial', 'sc_cite', 'sc_tcr']
    for mi in range(1, 11):
        quizzes = []
        for qi, (q, opts, ans) in enumerate(MODULE_QUIZZES.get(mi, []), 1):
            correct = opts[0]
            others = opts[1:]
            rot = (mi + qi) % 3
            ordered = others[:rot] + [correct] + others[rot:]
            quizzes.append({
                "id": f"scbp-{mi}-{qi}",
                "question": q,
                "options": ordered,
                "answerIndex": rot,
                "explanation": ans,
            })
        ts_lines.append(f"  {mi}: {{ labType: '{topic_map[mi-1]}', quizzes: [")
        for item in quizzes:
            ts_lines.append("    " + json.dumps(item, ensure_ascii=False) + ",")
        ts_lines.append("  ] },")
    ts_lines += ["};", ""]
    ts_path.write_text("\n".join(ts_lines), encoding="utf-8")

    print(f"wrote {OUT}: {len(entries)} chapters, {sum(len(v) for v in buckets.values())} lessons, {OUT.stat().st_size} bytes")
    print("wrote", ts_path)
    for i in range(10):
        print(f"  module {i+1}: {len(buckets[i])} lessons")


if __name__ == "__main__":
    main()
