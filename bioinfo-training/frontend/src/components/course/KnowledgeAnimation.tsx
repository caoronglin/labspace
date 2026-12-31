import { useEffect, useMemo, useState } from 'react';
import { Button, Card, Flex, Segmented, Space, Tag, Typography } from 'antd';
import {
  CaretRightOutlined,
  PauseOutlined,
  StepBackwardOutlined,
  StepForwardOutlined,
} from '@ant-design/icons';

export type AnimatedTopic =
  | 'dp' | 'blast' | 'hmm' | 'splice' | 'phred' | 'coverage'
  | 'sc_data' | 'sc_qc' | 'sc_cluster' | 'sc_velocity' | 'sc_de'
  | 'sc_grn' | 'sc_atac' | 'sc_spatial' | 'sc_cite' | 'sc_tcr';

interface Step {
  title: string;
  narration: string;
}

const TOPIC_META: Record<AnimatedTopic, { label: string; steps: Step[] }> = {
  dp: {
    label: '动态规划比对（NW / SW）',
    steps: [
      { title: '初始化矩阵', narration: '全局比对首行首列按线性空位罚分递减；局部比对首行首列全部填 0，允许任意位置重启。' },
      { title: '逐格填充', narration: '每个单元取「左上 + 替换分 / 上方 − 罚分 / 左侧 − 罚分」三者最大；局部比对再与 0 取 max。' },
      { title: '定位最优分', narration: '全局比对最优解在右下角；局部比对在全矩阵最高分单元处开始回溯。' },
      { title: '回溯路径', narration: '沿得分来源回溯，得到最优比对；局部比对遇到 0 即停止。' },
    ],
  },
  blast: {
    label: 'BLAST 三阶段启发式搜索',
    steps: [
      { title: '建词表（List）', narration: '把查询序列切成固定长度的词 w，并生成得分 ≥ T 的邻域词；w 或 T 越大越快、越严格。' },
      { title: '扫描（Scan）', narration: '在数据库中快速查找命中种子，双命中（Two-Hit）且同对角线上才触发扩展，显著减少随机命中。' },
      { title: '扩展（Extend）', narration: '从种子向两侧按打分矩阵延伸，得分下降时停止，得到 HSP。' },
      { title: '统计显著性', narration: '转换为 Bit Score 并计算 E-value；E 随数据库长度线性增大，随 Bit Score 指数下降。' },
    ],
  },
  hmm: {
    label: 'Profile HMM 状态路径',
    steps: [
      { title: 'Match 状态', narration: 'M₁…Mₖ 对应多序列比对的保守列，每个状态保存 20 种氨基酸的发射概率。' },
      { title: 'Insert 状态', narration: 'Iₖ 允许保守列之间出现可变长度插入，靠自环概率容纳长环区。' },
      { title: 'Delete 状态', narration: 'Dₖ 是静默状态，不发射任何字符，用于跳过某个保守位点（缺失）。' },
      { title: 'Viterbi 路径', narration: '动态规划找出最可能的 M/I/D 状态序列；伪计数避免零概率让整条路径似然归零。' },
    ],
  },
  splice: {
    label: 'RNA-seq 剪接比对与 CIGAR N',
    steps: [
      { title: '成熟 mRNA', narration: '真核 mRNA 已切除内含子：外显子 1 与外显子 2 直接相连，跨越剪接位点的 read 不含内含子碱基。' },
      { title: '参考基因组', narration: '基因组上两个外显子之间隔着内含子；普通比对器不允许大段跳过，会把 read 截断。' },
      { title: '剪接感知比对', narration: 'HISAT2/STAR/minimap2 splice 识别剪接位点，用 CIGAR N 标示跳过区域（50M2000N50M）。' },
      { title: '定量与解读', narration: 'S / H 为软硬剪切，M 为匹配错配，I / D 为插入缺失；read 跨越 N 正是基因可变剪接的证据。' },
    ],
  },
  phred: {
    label: 'FASTQ 与 Phred 质量值',
    steps: [
      { title: '四行记录', narration: '@ 标识行、序列行、+ 分隔行、质量行；质量字符与碱基一一对应（Phred+33）。' },
      { title: 'Q → 错误率', narration: 'Q = −10·log₁₀(p)：Q20 = 1%、Q30 = 0.1%、Q40 = 0.01% 错误率。' },
      { title: '3′ 末端衰减', narration: 'Illumina 测序质量通常从 5′ 向 3′ 下降，fastp 据此修剪低质量末端。' },
      { title: '质量过滤', narration: '设置 -q 20 判定不合格碱基、-u 40 限制单条 read 不合格比例，避免过度修剪。' },
    ],
  },
  coverage: {
    label: '测序深度与覆盖度模型',
    steps: [
      { title: '随机采样', narration: 'reads 在基因组上近似随机落下；深度 c = L·N / G（读长 × 条数 / 基因组大小）。' },
      { title: '泊松分布', narration: '任意位点被覆盖 k 次的概率 P(X=k) = e⁻ᶜ·cᵏ/k!，未覆盖概率为 e⁻ᶜ。' },
      { title: '覆盖盲区', narration: '即使 5× 深度仍有约 0.7% 位点完全没读到；真核从头组装常需 30–50×。' },
      { title: '评估组装', narration: 'N50 / L50 衡量连续性，BUSCO 检测保守单拷贝基因完整度，二者缺一不可。' },
    ],
  },

  sc_data: {
    label: '单细胞数据对象（AnnData / MuData）',
    steps: [
      { title: '细胞 × 基因矩阵', narration: 'X 是细胞 × 基因的稀疏矩阵，行对应细胞（obs），列对应基因（var）。' },
      { title: 'obs / var 元数据', narration: 'obs 保存每个细胞的条件、批次与 QC 指标，var 保存基因名与注释，三者通过名称索引对齐。' },
      { title: '稀疏存储', narration: '单细胞矩阵零值占绝大多数，使用 CSR/CSC 稀疏矩阵存储可显著降低内存占用。' },
      { title: 'MuData 多模态', narration: 'MuData 把 RNA、ATAC、ADT 等模态放进同一对象，共享细胞级元数据并支持跨模态联合分析。' },
    ],
  },
  sc_qc: {
    label: '单细胞质量控制与双细胞过滤',
    steps: [
      { title: '深度与检出基因', narration: '低深度与低检出基因数提示空滴或破损细胞；过高深度与基因数可能是双细胞或同型多细胞。' },
      { title: '线粒体与核糖体比例', narration: '线粒体比例升高常提示细胞膜破损、胞质 RNA 流失；阈值必须结合细胞类型与组织背景。' },
      { title: '环境 RNA 与双细胞', narration: '游离 RNA 会污染液滴，双细胞会混合两类标志；可用 SoupX/DecontX 与 DoubletFinder/scDblFinder 检测。' },
      { title: '避免误删真实群体', narration: 'QC 阈值不能机械套用；高代谢细胞本身线粒体比例较高，需查看分布并保留生物学合理群体。' },
    ],
  },
  sc_cluster: {
    label: '降维、聚类与细胞类型注释',
    steps: [
      { title: 'PCA 与邻域图', narration: '先选高变基因并归一化，再做 PCA 与 kNN 邻域图；邻域图的边连接表达相近的细胞。' },
      { title: 'Leiden / Louvain 聚类', narration: '社区发现算法在邻域图上聚类，分辨率越高得到的簇越多；需检查是否过度切分。' },
      { title: '标志基因与注释', narration: '每个簇结合差异标志基因、参考图谱与自动注释工具命名，避免把批次或技术噪声当成细胞类型。' },
      { title: '过校正与整合', narration: '批次整合要保留真实生物学差异；应先观察未整合结果，再判断是否需要 Harmony/scVI 等方法。' },
    ],
  },
  sc_velocity: {
    label: 'RNA velocity：未剪接与已剪接转录本',
    steps: [
      { title: '未剪接 u 与已剪接 s', narration: '新生 pre-mRNA（未剪接）与成熟 mRNA（已剪接）的比例反映转录速率，是 RNA velocity 的基础。' },
      { title: '剪接动力学', narration: '通过 α（转录速率）、β（剪接速率）、γ（降解速率）建模，推断每个基因的导数方向。' },
      { title: '邻域细胞平滑', narration: '单细胞噪声较大，velocity 向量常在 kNN 邻域内平滑后再投射到 UMAP 或 PCA 空间。' },
      { title: '轨迹与解释边界', narration: 'RNA velocity 给出方向假设，可结合拟时序、谱系追踪与实验扰动验证，不能单独证明细胞命运。' },
    ],
  },
  sc_de: {
    label: '条件比较与差异表达（伪重复）',
    steps: [
      { title: '细胞不是独立重复', narration: '同一供体的多个细胞共享生物学背景，直接按细胞检验会膨胀显著性。' },
      { title: 'Pseudobulk 聚合', narration: '先按供体/样本聚合为 pseudobulk 表达矩阵，再以供体为重复进行差异检验。' },
      { title: '组成变化与通路', narration: '差异分析之外还要检查组间细胞类型比例变化，并做 GSEA/富集分析解释机制。' },
      { title: '扰动与混杂', narration: '条件效应要与批次、组织来源与细胞组成混杂区分，必要时联合建模或分层分析。' },
    ],
  },
  sc_grn: {
    label: '基因调控网络与细胞通讯',
    steps: [
      { title: '共表达与调控证据', narration: 'TF-靶基因共表达只是第一步，还需 motif 富集、染色质可及性或扰动实验提高可信度。' },
      { title: 'GRN 推断', narration: 'SCENIC/GRNBoost 等方法推断调控模块（regulon），再评估其在细胞类型或条件下的活性。' },
      { title: '细胞通讯候选', narration: '配体-受体共表达提示候选通讯，但需结合蛋白丰度、空间邻域与下游通路响应。' },
      { title: '从相关到机制', narration: '网络结果应作为实验假设来源，用扰动与功能实验验证关键调控关系。' },
    ],
  },
  sc_atac: {
    label: 'scATAC-seq：峰、Motif 与 LSI',
    steps: [
      { title: '细胞 × Peak 稀疏矩阵', narration: 'scATAC 记录开放染色质区间，矩阵比 scRNA 更稀疏，常用 TF-IDF 与 LSI 降维。' },
      { title: '聚类与 Peak 注释', narration: '降维聚类后按 Peak 邻近基因与标志 Peak 注释细胞类型，并检查峰的质量。' },
      { title: 'Motif 富集', narration: '在细胞类型特异 Peak 中做 Motif 富集，推断驱动开放状态的转录因子。' },
      { title: 'ATAC 调控网络', narration: '结合基因活性评分、TF Motif 与染色质环等信息构建 scATAC 调控网络。' },
    ],
  },
  sc_spatial: {
    label: '空间组学：邻域、SVG 与反卷积',
    steps: [
      { title: '空间坐标与 spot', narration: 'Visium 等技术的 spot 通常含多个细胞，坐标与组织学图像共同定义空间位置。' },
      { title: '邻域与空间域', narration: '基于空间邻接构建邻域图，识别空间域并分析细胞邻域组成。' },
      { title: '空间可变基因', narration: "SVG 检测具有空间自相关的基因（如 Moran's I），不同于只按方差选出的 HVG。" },
      { title: '空间反卷积与插补', narration: '多细胞 spot 需借助单细胞参考做反卷积，并用空间邻域信息插补缺失表达。' },
    ],
  },
  sc_cite: {
    label: 'CITE-seq 表面蛋白（ADT）与双细胞',
    steps: [
      { title: 'RNA + ADT 双模态', narration: 'CITE-seq 在同一细胞内同时测转录组与表面蛋白标签（ADT），共享细胞级条码。' },
      { title: 'ADT 背景校正', narration: '表面蛋白存在抗体背景与非特异结合，需要 CLR/DSB 等专门归一化，不能照搬 RNA 的 log1p。' },
      { title: '双细胞检测', narration: '同型或异型双细胞会在 ADT 上同时呈现两类标志，结合 RNA 与 ADT 能提高检测灵敏度。' },
      { title: '多模态整合', narration: 'RNA 与 ADT 可分别降维后做 WNN/MOFA 等多模态整合，用于细胞类型注释与状态分析。' },
    ],
  },
  sc_tcr: {
    label: 'AIR 免疫受体库与多模态整合',
    steps: [
      { title: 'V(D)J 与 CDR3', narration: 'TCR/BCR 的 V(D)J 重排与 CDR3 序列定义克隆型，决定抗原识别特异性。' },
      { title: '克隆扩增', narration: '比较克隆大小与细胞表型，可识别抗原驱动的扩增克隆与组织驻留特征。' },
      { title: '抗原特异性预测', narration: '结合 CDR3 序列、表位数据库与机器学习模型预测抗原特异性，候选结果需实验验证。' },
      { title: '多模态整合', narration: 'AIR 与转录组、表面蛋白联合分析时，需处理配对/非配对模态并保留克隆型与细胞表型对应关系。' },
    ],
  },
};

function DpVisual({ step, mode }: { step: number; mode: 'global' | 'local' }) {
  const rows = 5;
  const cols = 6;
  const a = 'GAATTC';
  const b = 'GGATCG';
  // 预置一组可读的示意得分，重点展示“填充波”与“回溯路径”
  const cells: number[][] = Array.from({ length: rows + 1 }, (_, i) =>
    Array.from({ length: cols + 1 }, (_, j) => {
      if (mode === 'local') return Math.max(0, i + j - Math.abs(i - j) + (a[i - 1] === b[j - 1] ? 4 : -2));
      return i * -4 + j * -4 + Math.min(i, j) * 3 + (i && j && a[i - 1] === b[j - 1] ? 3 : 0);
    }),
  );
  const max = Math.max(...cells.flat());
  const trace = [
    [4, 5], [3, 4], [2, 3], [2, 2], [1, 1], [0, 0],
  ];
  const wave = Math.min(rows + cols, step * 3 + 1);
  return (
    <svg viewBox="0 0 360 230" className="bio-anim-svg" role="img" aria-label="动态规划矩阵填充示意">
      <text x="44" y="16" className="bio-anim-label">序列 B → {b}</text>
      <text x="8" y="40" className="bio-anim-label">{a}</text>
      {cells.map((row, i) =>
        row.map((v, j) => {
          const filled = i + j <= wave || step >= 3;
          const onTrace = step === 3 && trace.some(([r, c]) => r === i && c === j);
          const isBest = step === 2 && v === max;
          return (
            <g key={`${i}-${j}`}>
              <rect
                x={34 + j * 48}
                y={24 + i * 36}
                width="44"
                height="32"
                rx="6"
                className={onTrace ? 'bio-anim-cell is-trace' : isBest ? 'bio-anim-cell is-best' : filled ? 'bio-anim-cell is-filled' : 'bio-anim-cell'}
              />
              <text x={56 + j * 48} y={44 + i * 36} className="bio-anim-num" textAnchor="middle">
                {filled ? v : '·'}
              </text>
            </g>
          );
        }),
      )}
      {step === 3 && (
        <polyline
          points={trace.map(([r, c]) => `${56 + c * 48},${40 + r * 36}`).join(' ')}
          fill="none"
          className="bio-anim-trace"
        />
      )}
      {step === 3 && <circle cx={56 + 5 * 48} cy={40 + 4 * 36} r="5" className="bio-anim-dot" />}
    </svg>
  );
}

function BlastVisual({ step }: { step: number }) {
  const words = ['ATG', 'TGC', 'GCA', 'CAT', 'ATC'];
  return (
    <svg viewBox="0 0 360 210" className="bio-anim-svg" role="img" aria-label="BLAST 三阶段示意">
      <text x="10" y="22" className="bio-anim-label">查询序列</text>
      {words.map((w, i) => (
        <g key={w}>
          <rect x={10 + i * 68} y="30" width="60" height="26" rx="6"
            className={`bio-anim-word${step >= 1 ? ' is-active' : ''}`} />
          <text x={40 + i * 68} y="47" className="bio-anim-num" textAnchor="middle">{w}</text>
        </g>
      ))}
      <path d="M180 62 L180 86" className="bio-anim-trace" />
      <text x="10" y="108" className="bio-anim-label">数据库扫描 · 双命中种子</text>
      {[0, 1, 2, 3, 4].map((i) => (
        <rect key={i} x={10 + i * 68} y="118" width="60" height="20" rx="5"
          className={`bio-anim-hit${step >= 2 && (i === 1 || i === 3) ? ' is-hit' : ''}`} />
      ))}
      <path d="M180 144 L180 166" className="bio-anim-trace" />
      <text x="10" y="190" className="bio-anim-label">
        {step >= 3 ? 'HSP 扩展 → Bit Score S′ → E = m·n·2⁻ˢ′' : '等待扩展…'}
      </text>
    </svg>
  );
}

function HmmVisual({ step }: { step: number }) {
  const states = ['B', 'M₁', 'I₁', 'D₁', 'M₂', 'M₃', 'E'];
  const x = (i: number) => 26 + i * 48;
  const activePath = [
    [0, 1], [1, 2], [2, 1], [1, 3], [3, 4], [4, 5], [5, 6],
  ];
  return (
    <svg viewBox="0 0 360 190" className="bio-anim-svg" role="img" aria-label="Profile HMM 状态机示意">
      {states.map((s, i) => (
        <g key={s}>
          <circle cx={x(i)} cy="70" r="18" className={`bio-anim-node${step >= 3 && activePath.some(([a, b]) => a === i || b === i) ? ' is-active' : ''}`} />
          <text x={x(i)} y="75" className="bio-anim-num" textAnchor="middle">{s}</text>
          {i > 0 && <line x1={x(i - 1) + 18} y1="70" x2={x(i) - 18} y2="70" className="bio-anim-trace" />}
        </g>
      ))}
      <path d={`M ${x(2)} 88 C ${x(2) - 12} 128, ${x(2) + 12} 128, ${x(2)} 88`} className="bio-anim-trace" />
      <text x="10" y="152" className="bio-anim-label">
        {step === 0 ? 'M 状态：发射保守列字符' : step === 1 ? 'I 状态：自环容纳可变插入' : step === 2 ? 'D 状态：静默跳过保守列' : 'Viterbi：找最可能的 M/I/D 路径'}
      </text>
    </svg>
  );
}

function SpliceVisual({ step }: { step: number }) {
  return (
    <svg viewBox="0 0 360 200" className="bio-anim-svg" role="img" aria-label="RNA-seq 剪接比对与 CIGAR N 示意">
      <text x="10" y="22" className="bio-anim-label">参考基因组（含内含子）</text>
      <rect x="12" y="32" width="100" height="24" rx="6" className="bio-anim-exon" />
      <rect x="112" y="32" width="136" height="24" className="bio-anim-intron" />
      <rect x="248" y="32" width="100" height="24" rx="6" className="bio-anim-exon" />
      <text x="62" y="48" className="bio-anim-num" textAnchor="middle">Exon 1 (50M)</text>
      <text x="180" y="48" className="bio-anim-num" textAnchor="middle">Intron (2000N)</text>
      <text x="298" y="48" className="bio-anim-num" textAnchor="middle">Exon 2 (50M)</text>

      <text x="10" y="96" className="bio-anim-label">成熟 mRNA / Read</text>
      <rect x="12" y="106" width="100" height="24" rx="6" className="bio-anim-exon" />
      <rect x="112" y="106" width="136" height="24" rx="6"
        className={`bio-anim-skip${step >= 2 ? ' is-skipped' : ''}`} />
      <rect x="248" y="106" width="100" height="24" rx="6" className="bio-anim-exon" />
      <text x="180" y="122" className="bio-anim-num" textAnchor="middle">{step >= 2 ? '⇢ 跳过（N）' : '尚未识别剪接'}</text>

      <path d="M62 60 L62 102 M298 60 L298 102" className="bio-anim-trace" />
      <text x="10" y="168" className="bio-anim-label">
        {step >= 3 ? 'CIGAR = 50M2000N50M · S 软剪切 / I 插入 / D 缺失' : '剪接比对器识别 GT–AG 剪接信号'}
      </text>
    </svg>
  );
}

function PhredVisual({ step }: { step: number }) {
  const quals = [38, 36, 34, 33, 32, 30, 29, 27, 24, 20, 16, 12];
  return (
    <svg viewBox="0 0 360 200" className="bio-anim-svg" role="img" aria-label="FASTQ 与质量衰减示意">
      <text x="10" y="22" className="bio-anim-label">@read1 / 1  ·  ATGCGTACGTAA</text>
      <text x="10" y="42" className="bio-anim-label">+  ·  IIIIIIIIIIIH?5</text>
      <line x1="16" y1="150" x2="344" y2="150" className="bio-anim-trace" />
      <line x1="16" y1={150 - 20 * 3} x2="344" y2={150 - 20 * 3} className="bio-anim-threshold" />
      <text x="280" y={150 - 20 * 3 - 4} className="bio-anim-label">Q30 = 0.1%</text>
      {quals.map((q, i) => (
        <g key={i}>
          <rect x={18 + i * 27} y={150 - q * 3} width="20" height={q * 3} rx="3"
            className={`bio-anim-bar${step >= 2 && q < 20 ? ' is-low' : step >= 1 && q >= 30 ? ' is-high' : ''}`} />
          <text x={28 + i * 27} y="166" className="bio-anim-num" textAnchor="middle" fontSize="8">{q}</text>
        </g>
      ))}
      <text x="10" y="190" className="bio-anim-label">
        {step >= 3 ? '-q 20 -u 40：低质量末端修剪，整条不合格比例过高则丢弃' : '质量从 5′ 向 3′ 逐步下降'}
      </text>
    </svg>
  );
}

function CoverageVisual({ step }: { step: number }) {
  const reads = 6 + step * 10;
  return (
    <svg viewBox="0 0 360 180" className="bio-anim-svg" role="img" aria-label="Lander–Waterman 覆盖度示意">
      <text x="10" y="22" className="bio-anim-label">基因组片段 · 深度 c = L·N / G</text>
      <line x1="16" y1="70" x2="344" y2="70" className="bio-anim-trace" />
      {Array.from({ length: reads }, (_, i) => {
        const start = 20 + ((i * 53) % 270);
        return (
          <rect key={i} x={start} y={48 + (i % 4) * 12} width="46" height="7" rx="3"
            className="bio-anim-bar" opacity={0.75} />
        );
      })}
      <text x="10" y="132" className="bio-anim-label">
        覆盖概率 = 1 − e⁻ᶜ  ·  未覆盖 = e⁻ᶜ
      </text>
      <text x="10" y="158" className="bio-anim-label">
        {step >= 2 ? '5× 深度仍有 ≈0.7% 盲区；组装常需 30–50×' : 'reads 随机落下，浅覆盖会留下缺口'}
      </text>
    </svg>
  );
}

type SingleCellTopic = Extract<AnimatedTopic, `sc_${string}`>;

function SingleCellVisual({ topic, step }: { topic: SingleCellTopic; step: number }) {
  const meta = TOPIC_META[topic];
  const footer = meta.steps[Math.min(step, meta.steps.length - 1)]?.title ?? '';
  const frame = (children: React.ReactNode) => (
    <svg viewBox="0 0 380 220" className="bio-anim-svg" role="img" aria-label={meta.label}>
      <text x="14" y="20" className="bio-anim-label">{meta.label}</text>
      {children}
      <text x="14" y="210" className="bio-anim-label">{footer}</text>
    </svg>
  );

  if (topic === 'sc_de') {
    const bars = [42, 58, 48, 72, 65, 86];
    return frame(
      <>
        {bars.map((h, i) => (
          <g key={i}>
            <rect x={54 + i * 44} y={174 - h} width="26" height={h} rx="4"
              className={`bio-anim-bar${step >= 3 && i >= 3 ? ' is-high' : ''}`} />
            <text x={67 + i * 44} y="192" className="bio-anim-num" textAnchor="middle">{i < 3 ? 'A' : 'B'}{i + 1}</text>
          </g>
        ))}
        <line x1="42" y1="174" x2="338" y2="174" className="bio-anim-trace" />
        <text x="252" y="42" className="bio-anim-label">条件 A / 条件 B</text>
      </>,
    );
  }
  if (topic === 'sc_grn') {
    const nodes: Array<[number, number, string]> = [[62, 74, 'TF'], [150, 52, 'G1'], [240, 72, 'G2'], [312, 120, 'G3'], [160, 146, 'G4'], [80, 152, 'G5']];
    const edges = [[0, 1], [0, 2], [1, 3], [2, 3], [2, 4], [4, 5], [0, 5]];
    return frame(
      <>
        {edges.map(([a, b], i) => (
          <line key={i} x1={nodes[a][0]} y1={nodes[a][1]} x2={nodes[b][0]} y2={nodes[b][1]}
            className={`bio-anim-trace${step >= 2 ? ' is-active' : ''}`} />
        ))}
        {nodes.map(([x, y, label], i) => (
          <g key={label}>
            <circle cx={x} cy={y} r="18" className={`bio-anim-node${step >= 1 && i < 3 ? ' is-active' : ''}`} />
            <text x={x} y={y + 4} className="bio-anim-num" textAnchor="middle">{label}</text>
          </g>
        ))}
      </>,
    );
  }
  if (topic === 'sc_atac') {
    const peaks = [58, 96, 142, 190, 244, 292];
    return frame(
      <>
        {[0, 1, 2, 3].map((track) => (
          <g key={track}>
            <text x="16" y={58 + track * 34} className="bio-anim-label">C{track + 1}</text>
            <line x1="38" y1={58 + track * 34} x2="352" y2={58 + track * 34} className="bio-anim-trace" />
            {peaks.filter((_, i) => (i + track) % 2 === 0).map((x) => (
              <rect key={`${track}-${x}`} x={x} y={46 + track * 34} width="28" height="12" rx="3"
                className={`bio-anim-hit${step >= 1 ? ' is-hit' : ''}`} />
            ))}
          </g>
        ))}
      </>,
    );
  }
  if (topic === 'sc_spatial') {
    const spots = Array.from({ length: 24 }, (_, i) => ({ x: 58 + (i % 8) * 36 + Math.floor(i / 8) * 6, y: 56 + Math.floor(i / 8) * 36 }));
    return frame(
      <>
        {spots.map((pt, i) => (
          <circle key={i} cx={pt.x} cy={pt.y} r={step >= 2 && i % 3 === 0 ? 13 : 10}
            className={`bio-anim-node${step >= 3 && i >= 17 ? ' is-active' : ''}`} style={{ opacity: 0.55 + (i % 4) * 0.12 }} />
        ))}
        <text x="310" y="196" className="bio-anim-label">组织切片坐标</text>
      </>,
    );
  }
  if (topic === 'sc_tcr') {
    const clones = [[66, 78, 20], [138, 74, 12], [206, 82, 24], [286, 74, 8], [110, 150, 15], [230, 154, 18]];
    return frame(
      <>
        {clones.map(([x, y, r], i) => (
          <g key={i}>
            <circle cx={x} cy={y} r={r} className={`bio-anim-node${step >= 1 && i === 2 ? ' is-active' : ''}`} />
            <circle cx={x + r + 8} cy={y - 2} r="6" className="bio-anim-dot" />
          </g>
        ))}
        <text x="270" y="190" className="bio-anim-label">克隆扩增大小</text>
      </>,
    );
  }
  const grid = Array.from({ length: 32 }, (_, i) => i);
  return frame(
    <>
      {grid.map((i) => {
        const r = Math.floor(i / 8);
        const c = i % 8;
        const x = 42 + c * 36;
        const y = 42 + r * 34;
        const cluster = (r + Math.floor(c / 2)) % 4;
        const clusterFill = ['var(--bio-brand, #2b5ce6)', '#0f9f8f', '#7c3aed', '#d97706'][cluster];
        const isLowQc = topic === 'sc_qc' && (i % 7 === 0 || i % 11 === 0);
        const filled = step >= 1 && !isLowQc;
        return (
          <g key={i}>
            <rect x={x} y={y} width="26" height="24" rx="6"
              className={`bio-anim-cell${filled ? ' is-filled' : ''}${step >= 2 && topic === 'sc_cluster' ? ' is-best' : ''}`}
              style={topic === 'sc_cluster' && filled ? { fill: clusterFill, opacity: 0.75 } : undefined} />
            {topic === 'sc_velocity' && step >= 2 ? (
              <line x1={x + 3} y1={y + 12} x2={x + 23} y2={y + 12} className="bio-anim-trace"
                style={{ transform: i % 2 ? 'rotate(18deg)' : 'rotate(-18deg)', transformOrigin: `${x + 13}px ${y + 12}px` }} />
            ) : null}
            {topic === 'sc_cite' && step >= 2 ? (
              <circle cx={x + 20} cy={y + 5} r="3" className="bio-anim-dot" />
            ) : null}
            {isLowQc && step >= 1 ? (
              <line x1={x + 3} y1={y + 3} x2={x + 23} y2={y + 21} className="bio-anim-trace" />
            ) : null}
          </g>
        );
      })}
      {topic === 'sc_data' ? (
        <>
          <text x="16" y="38" className="bio-anim-label">细胞</text>
          <text x="16" y="178" className="bio-anim-label">基因</text>
        </>
      ) : null}
    </>,
  );
}

const RENDERERS: Record<AnimatedTopic, (step: number) => React.ReactNode> = {
  dp: (s) => <DpVisual step={s} mode="global" />,
  blast: (s) => <BlastVisual step={s} />,
  hmm: (s) => <HmmVisual step={s} />,
  splice: (s) => <SpliceVisual step={s} />,
  phred: (s) => <PhredVisual step={s} />,
  coverage: (s) => <CoverageVisual step={s} />,
  sc_data: (s) => <SingleCellVisual topic="sc_data" step={s} />,
  sc_qc: (s) => <SingleCellVisual topic="sc_qc" step={s} />,
  sc_cluster: (s) => <SingleCellVisual topic="sc_cluster" step={s} />,
  sc_velocity: (s) => <SingleCellVisual topic="sc_velocity" step={s} />,
  sc_de: (s) => <SingleCellVisual topic="sc_de" step={s} />,
  sc_grn: (s) => <SingleCellVisual topic="sc_grn" step={s} />,
  sc_atac: (s) => <SingleCellVisual topic="sc_atac" step={s} />,
  sc_spatial: (s) => <SingleCellVisual topic="sc_spatial" step={s} />,
  sc_cite: (s) => <SingleCellVisual topic="sc_cite" step={s} />,
  sc_tcr: (s) => <SingleCellVisual topic="sc_tcr" step={s} />,
};

export function topicOfChapter(courseCode: string, position: number): AnimatedTopic {
  if (courseCode === 'SC-BEST-PRACTICES') {
    return ([
      'sc_data', 'sc_qc', 'sc_cluster', 'sc_velocity', 'sc_de',
      'sc_grn', 'sc_atac', 'sc_spatial', 'sc_cite', 'sc_tcr',
    ][position - 1] ?? 'sc_data') as AnimatedTopic;
  }
  if (courseCode === 'BIO-RNASEQ-101') return position === 2 ? 'phred' : 'coverage';
  if (courseCode === 'BIO-RNASEQ-201') return position === 1 ? 'splice' : 'phred';
  if (courseCode === 'BIOINFO-LAB') {
    return ([ 'phred', 'dp', 'blast', 'hmm', 'hmm' ][position - 1] ?? 'phred') as AnimatedTopic;
  }
  return ([ 'phred', 'dp', 'blast', 'hmm', 'hmm', 'coverage', 'coverage', 'splice' ][position - 1] ?? 'phred') as AnimatedTopic;
}

export default function KnowledgeAnimation({
  topic,
  title,
}: {
  topic: AnimatedTopic;
  title?: string;
}) {
  const meta = TOPIC_META[topic];
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [dpMode, setDpMode] = useState<'global' | 'local'>('global');
  const reducedMotion = useMemo(
    () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    [],
  );

  useEffect(() => {
    setStep(0);
    setPlaying(false);
  }, [topic]);

  useEffect(() => {
    if (!playing || reducedMotion) return;
    const timer = window.setInterval(() => {
      setStep((s) => {
        if (s >= meta.steps.length - 1) {
          setPlaying(false);
          return s;
        }
        return s + 1;
      });
    }, 1800);
    return () => window.clearInterval(timer);
  }, [playing, meta.steps.length, reducedMotion]);

  const current = meta.steps[step];

  return (
    <Card
      size="small"
      className="bio-anim-card"
      title={
        <Space size={8} wrap>
          <Tag color="purple" variant="filled">动画讲解</Tag>
          <Typography.Text strong>{title || meta.label}</Typography.Text>
        </Space>
      }
      extra={
        <Space size={6} wrap>
          {topic === 'dp' ? (
            <Segmented
              size="small"
              value={dpMode}
              onChange={(v) => setDpMode(v as 'global' | 'local')}
              options={[{ label: '全局 NW', value: 'global' }, { label: '局部 SW', value: 'local' }]}
            />
          ) : null}
          <Tag>{step + 1} / {meta.steps.length}</Tag>
        </Space>
      }
    >
      <Flex vertical gap={10}>
        <div className="bio-anim-stage">
          {topic === 'dp' ? <DpVisual step={step} mode={dpMode} /> : RENDERERS[topic](step)}
        </div>

        <div className="bio-anim-narration" aria-live="polite">
          <Typography.Text strong style={{ fontSize: 13.5 }}>{current.title}</Typography.Text>
          <Typography.Paragraph style={{ margin: '4px 0 0', fontSize: 13, lineHeight: 1.75 }}>
            {current.narration}
          </Typography.Paragraph>
        </div>

        <Flex align="center" justify="space-between" wrap gap={8}>
          <div className="bio-anim-dots">
            {meta.steps.map((s, i) => (
              <button
                key={s.title}
                type="button"
                aria-label={`跳转到步骤 ${i + 1}：${s.title}`}
                className={i === step ? 'is-active' : ''}
                onClick={() => {
                  setStep(i);
                  setPlaying(false);
                }}
              />
            ))}
          </div>
          <Space size={6}>
            <Button
              size="small"
              icon={<StepBackwardOutlined />}
              disabled={step === 0}
              aria-label="上一步"
              onClick={() => { setStep((s) => Math.max(0, s - 1)); setPlaying(false); }}
            />
            <Button
              size="small"
              type="primary"
              icon={playing ? <PauseOutlined /> : <CaretRightOutlined />}
              disabled={reducedMotion}
              title={reducedMotion ? '系统已开启减少动态效果，请手动逐步查看' : undefined}
              onClick={() => {
                if (step >= meta.steps.length - 1) setStep(0);
                setPlaying((p) => !p);
              }}
            >
              {playing ? '暂停' : '播放讲解'}
            </Button>
            <Button
              size="small"
              icon={<StepForwardOutlined />}
              disabled={step >= meta.steps.length - 1}
              aria-label="下一步"
              onClick={() => { setStep((s) => Math.min(meta.steps.length - 1, s + 1)); setPlaying(false); }}
            />
          </Space>
        </Flex>
      </Flex>
    </Card>
  );
}
