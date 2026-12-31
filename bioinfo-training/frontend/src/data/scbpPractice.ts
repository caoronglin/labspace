/** 由 theislab/single-cell-best-practices 课程要点生成的随堂自测（Apache-2.0）。 */
import type { ModulePractice } from './rnaseqPractice';

export const SCBP_PRACTICE: Record<number, ModulePractice> = {
  1: { labType: 'sc_data', quizzes: [
    {"id": "scbp-1-1", "question": "AnnData 的 X、obs、var 分别存放什么？", "options": ["细胞元数据", "基因元数据", "表达矩阵（细胞×基因）"], "answerIndex": 2, "explanation": "顺序对应 X / obs / var；三者通过 obs_names 与 var_names 对齐。"},
    {"id": "scbp-1-2", "question": "为什么单细胞生态强调 AnnData / MuData 互操作？", "options": ["减少重复转换与信息丢失", "提升绘图分辨率", "替代统计检验"], "answerIndex": 0, "explanation": "统一数据模型让 scanpy、scvi、squidpy 等工具共享同一份对象与注释。"},
  ] },
  2: { labType: 'sc_qc', quizzes: [
    {"id": "scbp-2-1", "question": "scRNA-seq 数据为什么零值特别多？", "options": ["drop-out 与低捕获效率", "基因不表达", "测序深度过高"], "answerIndex": 0, "explanation": "低 mRNA 捕获导致技术性零值，但也可能是真实生物学沉默，QC 不能简单删零。"},
    {"id": "scbp-2-2", "question": "归一化与 HVG 选择的正确顺序通常是？", "options": ["先 HVG → 再归一化", "先归一化 → 再选 HVG", "两者互不相关"], "answerIndex": 1, "explanation": "最佳实践要求在归一化后的对数尺度上选高变基因，避免深度偏差主导方差。"},
    {"id": "scbp-2-3", "question": "QC 阈值设定最应警惕什么？", "options": ["阈值太宽松", "不看线粒体比例", "误删真实生物学群体"], "answerIndex": 2, "explanation": "QC 与生物学混杂（如高代谢细胞线粒体比例高），需结合分布与生物学背景。"},
  ] },
  3: { labType: 'sc_cluster', quizzes: [
    {"id": "scbp-3-1", "question": "聚类分辨率过高会导致什么？", "options": ["所有细胞聚成一类", "过度切分同一细胞类型", "自动修正批次效应"], "answerIndex": 1, "explanation": "分辨率越高簇越多，需结合标志基因与生物学知识判断是否过度拆分。"},
    {"id": "scbp-3-2", "question": "批次整合时为何要警惕“过校正”？", "options": ["会让表达量变高", "只影响 UMAP 不影响聚类", "可能抹平真实生物学差异"], "answerIndex": 2, "explanation": "整合过度会把处理组与对照组强行混合，应先保留未整合 result 作对照。"},
  ] },
  4: { labType: 'sc_velocity', quizzes: [
    {"id": "scbp-4-1", "question": "RNA velocity 依赖哪两类转录本区分？", "options": ["线粒体与核基因", "甲基化与乙酰化", "未剪接与已剪接 mRNA"], "answerIndex": 2, "explanation": "未剪接（pre-mRNA）与已剪接成熟 mRNA 的比例可估计转录动力学方向。"},
    {"id": "scbp-4-2", "question": "拟时序结果应如何解读？", "options": ["是一种推断假设，需实验验证", "等同于真实谱系", "由测序深度决定"], "answerIndex": 0, "explanation": "轨迹推断基于表达相似性，不能单独证明细胞命运因果关系。"},
  ] },
  5: { labType: 'sc_de', quizzes: [
    {"id": "scbp-5-1", "question": "单细胞差异表达为何强调伪重复（pseudobulk）或合适统计模型？", "options": ["避免把细胞当独立生物学重复导致假阳性", "让 p 值更小", "替代归一化"], "answerIndex": 0, "explanation": "同一供体的细胞不是独立生物学重复；忽略供体层级会严重膨胀显著性。"},
    {"id": "scbp-5-2", "question": "组成变化分析回答的问题与 DEG 有何不同？", "options": ["某基因表达量是否变化", "细胞类型比例是否变化", "测序仪是否故障"], "answerIndex": 1, "explanation": "compositional 分析关注各群占比，DEG 关注群内基因表达差异，二者互补。"},
  ] },
  6: { labType: 'sc_grn', quizzes: [
    {"id": "scbp-6-1", "question": "细胞通讯推断的配体-受体共表达为什么只是“候选”？", "options": ["基因名拼错", "转录水平不等于蛋白活性与空间接触", "数据库太小"], "answerIndex": 1, "explanation": "需结合空间邻近、蛋白丰度与通路活性做多层验证。"},
    {"id": "scbp-6-2", "question": "GRN 推断最需要哪类信号？", "options": ["细胞数量", "测序平台型号", "转录因子与靶基因的共变/调控证据"], "answerIndex": 2, "explanation": "单细胞共表达结合创伤或扰动信号可提升调控网络推断可信度。"},
  ] },
  7: { labType: 'sc_atac', quizzes: [
    {"id": "scbp-7-1", "question": "scATAC-seq 的峰（peak）矩阵特征是什么？", "options": ["细胞 × 蛋白丰度", "空间像素 × 基因", "细胞 × 基因组区间，高度稀疏"], "answerIndex": 2, "explanation": "ATAC 记录开放染色质区间，稀疏性远高于 RNA，常用 LSI 而非 PCA 降维。"},
    {"id": "scbp-7-2", "question": "为什么 scATAC 常用 LSI 而不是 PCA？", "options": ["对稀疏二值/计数矩阵更稳健", "运行更慢", "不需要峰调用"], "answerIndex": 0, "explanation": "LSI（潜在语义索引）适合高维稀疏文本状矩阵，是 Signac/ArchR 的标准做法。"},
  ] },
  8: { labType: 'sc_spatial', quizzes: [
    {"id": "scbp-8-1", "question": "空间可变基因（SVG）与 HVG 的差别是？", "options": ["SVG 额外考虑空间自相关", "HVG 只能用于空间数据", "两者完全相同"], "answerIndex": 0, "explanation": "SVG 检测表达随空间位置显著变化（如 Moran's I），而非仅总体方差高。"},
    {"id": "scbp-8-2", "question": "空间反卷积的目的是？", "options": ["提高测序 reads 数", "估计每个 spot 中细胞类型比例", "替代 H&E 染色"], "answerIndex": 1, "explanation": "Visium 等 spot 包含多个细胞，需借助单细胞参考推断组成比例。"},
  ] },
  9: { labType: 'sc_cite', quizzes: [
    {"id": "scbp-9-1", "question": "CITE-seq 的 ADT 归一化为什么不能照搬 RNA 的 log1p？", "options": ["ADT 是整数计数", "ADT 存在背景抗体与不同量级，需去背景与 CLR/DSB", "RNA 不能归一化"], "answerIndex": 1, "explanation": "表面蛋白有抗体背景与非特异性结合，需专门去背景（DSB/CLR）。"},
    {"id": "scbp-9-2", "question": "表面蛋白为什么有助于双细胞检测？", "options": ["ADT reads 更长", "蛋白不会降解", "两类细胞的表面标志会同时高表达"], "answerIndex": 2, "explanation": "ADT 可揭示同型或异型双细胞的混合标志，补充 RNA 双细胞检测。"},
  ] },
  10: { labType: 'sc_tcr', quizzes: [
    {"id": "scbp-10-1", "question": "克隆型（clonotype）通常由什么定义？", "options": ["细胞大小", "线粒体突变", "TCR/BCR 的 V(D)J 序列与 CDR3"], "answerIndex": 2, "explanation": "CDR3 互补决定区决定抗原识别，是定义克隆扩增的核心。"},
    {"id": "scbp-10-2", "question": "多模态整合中“成对（paired）”指的是？", "options": ["同一细胞同时测得多种模态", "两个样本配对", "两份代码配对"], "answerIndex": 0, "explanation": "CITE-seq、10x Multiome 在同一细胞上同时测 RNA+ADT 或 RNA+ATAC。"},
  ] },
};
