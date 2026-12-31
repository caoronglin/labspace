import { useAuth } from '../../app/AuthContext';
import { useEffect, useMemo, useState } from 'react';
import { Alert, App, Button, Card, Flex, InputNumber, Progress, Radio, Space, Tag, Typography } from 'antd';
import { CheckCircleOutlined, ReloadOutlined } from '@ant-design/icons';
import type { ModulePractice } from '../../data/rnaseqPractice';
import CourseLecture,{LectureMechanism} from './CourseLecture';
import type {CourseModule} from '../../services/api';
import PracticeSyncBar, { allowedAnswers, practiceContentKey } from './PracticeSyncBar';

interface PracticeState {
  answers: Record<string, number>;
  submitted: boolean;
  score: number;
}

const EMPTY: PracticeState = { answers: {}, submitted: false, score: 0 };

function loadState(key: string): PracticeState {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return { ...EMPTY };
    const parsed = JSON.parse(raw) as Partial<PracticeState>;
    return {
      answers: parsed.answers && typeof parsed.answers === 'object' ? parsed.answers : {},
      submitted: Boolean(parsed.submitted),
      score: typeof parsed.score === 'number' ? parsed.score : 0,
    };
  } catch {
    return { ...EMPTY };
  }
}

type SingleCellLabType = Extract<ModulePractice['labType'], `sc_${string}`>;

function SingleCellLab({ type }: { type: SingleCellLabType }) {
  const [cells, setCells] = useState(4000);
  const [genes, setGenes] = useState(2000);
  const [mtPct, setMtPct] = useState(8);
  const [clusters, setClusters] = useState(8);
  const [unspliced, setUnspliced] = useState(55);
  const [spliced, setSpliced] = useState(45);
  const [donors, setDonors] = useState(4);
  const [coexp, setCoexp] = useState(65);
  const [motif, setMotif] = useState(55);
  const [atacCells, setAtacCells] = useState(3000);
  const [peaks, setPeaks] = useState(15000);
  const [spots, setSpots] = useState(4000);
  const [cellsPerSpot, setCellsPerSpot] = useState(8);
  const [markerA, setMarkerA] = useState(65);
  const [markerB, setMarkerB] = useState(58);
  const [tCells, setTCells] = useState(1200);
  const [cloneSize, setCloneSize] = useState(18);

  const num = (value: unknown, fallback: number) => Number(value ?? fallback);

  if (type === 'sc_data') {
    return (
      <Card size="small" title="AnnData / MuData 数据结构自检">
        <Flex vertical gap={10}>
          <Space wrap>
            <Typography.Text>细胞数（obs）</Typography.Text>
            <InputNumber min={10} max={1000000} value={cells} onChange={(v) => setCells(num(v, 4000))} aria-label="细胞数" />
            <Typography.Text>基因数（var）</Typography.Text>
            <InputNumber min={10} max={100000} value={genes} onChange={(v) => setGenes(num(v, 2000))} aria-label="基因数" />
          </Space>
          <Space wrap>
            <Tag color="blue">X：{cells.toLocaleString()} × {genes.toLocaleString()}</Tag>
            <Tag>obs：{cells.toLocaleString()} 个细胞</Tag>
            <Tag>var：{genes.toLocaleString()} 个基因</Tag>
          </Space>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            AnnData 的 X 是细胞 × 基因稀疏矩阵，obs 与 var 通过 obs_names / var_names 对齐；MuData 再把 RNA、ATAC、ADT 等模态装进同一对象。
          </Typography.Text>
        </Flex>
      </Card>
    );
  }
  if (type === 'sc_qc') {
    const detectedGenes = num(genes, 2000);
    const pass = mtPct <= 20 && detectedGenes >= 200 && detectedGenes <= 6000;
    return (
      <Card size="small" title="单细胞 QC 阈值自检">
        <Flex vertical gap={10}>
          <Space wrap>
            <Typography.Text>线粒体比例 %</Typography.Text>
            <InputNumber min={0} max={100} value={mtPct} onChange={(v) => setMtPct(num(v, 8))} aria-label="线粒体比例" />
            <Typography.Text>检出基因数</Typography.Text>
            <InputNumber min={0} max={20000} value={genes} onChange={(v) => setGenes(num(v, 2000))} aria-label="检出基因数" />
          </Space>
          <Space wrap>
            <Tag color={pass ? 'green' : 'orange'}>{pass ? '当前在常见阈值内' : '需要结合分布复核'}</Tag>
            <Tag>mt ≤ 20%</Tag>
            <Tag>200 ≤ 基因数 ≤ 6000</Tag>
          </Space>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            阈值不是越严越好：高代谢细胞线粒体比例天然偏高，低测序深度细胞检出基因少；应结合分布、双细胞检测与环境 RNA 一起判断，避免误删真实细胞群。
          </Typography.Text>
        </Flex>
      </Card>
    );
  }
  if (type === 'sc_cluster') {
    const avg = Math.max(1, Math.round(cells / Math.max(1, clusters)));
    const over = avg < 25;
    return (
      <Card size="small" title="聚类粒度自检">
        <Flex vertical gap={10}>
          <Space wrap>
            <Typography.Text>细胞数</Typography.Text>
            <InputNumber min={100} max={1000000} value={cells} onChange={(v) => setCells(num(v, 4000))} aria-label="细胞数" />
            <Typography.Text>簇数</Typography.Text>
            <InputNumber min={1} max={200} value={clusters} onChange={(v) => setClusters(num(v, 8))} aria-label="聚类簇数" />
          </Space>
          <Space wrap>
            <Tag color="blue">平均每簇约 {avg.toLocaleString()} 个细胞</Tag>
            <Tag color={over ? 'orange' : 'green'}>{over ? '粒度偏细，警惕过度聚类' : '粒度较稳健'}</Tag>
          </Space>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            提高分辨率会增加簇数；应结合标志基因、邻域连通性与生物学背景判断，避免把同一细胞类型过度切分。
          </Typography.Text>
        </Flex>
      </Card>
    );
  }
  if (type === 'sc_velocity') {
    const total = Math.max(1, unspliced + spliced);
    const frac = unspliced / total;
    const direction = frac > 0.6 ? '未剪接比例偏高，提示转录上调/新生' : frac < 0.4 ? '已剪接比例偏高，提示转录下调/成熟' : '接近转录稳态';
    return (
      <Card size="small" title="RNA velocity 比值演算">
        <Flex vertical gap={10}>
          <Space wrap>
            <Typography.Text>未剪接 u</Typography.Text>
            <InputNumber min={0} max={1000} value={unspliced} onChange={(v) => setUnspliced(num(v, 55))} aria-label="未剪接转录本计数" />
            <Typography.Text>已剪接 s</Typography.Text>
            <InputNumber min={0} max={1000} value={spliced} onChange={(v) => setSpliced(num(v, 45))} aria-label="已剪接转录本计数" />
          </Space>
          <Space wrap>
            <Tag color="purple">u / (u + s) = {(frac * 100).toFixed(1)}%</Tag>
            <Tag color="blue">{direction}</Tag>
          </Space>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            真实 velocity 还需结合剪接动力学参数与邻域细胞拟合；这里仅演示未剪接/已剪接比例如何给出方向线索，不能替代完整模型。
          </Typography.Text>
        </Flex>
      </Card>
    );
  }
  if (type === 'sc_de') {
    const effectiveN = Math.max(1, donors);
    const cellsPerDonor = Math.round(cells / effectiveN);
    return (
      <Card size="small" title="伪重复与有效样本量">
        <Flex vertical gap={10}>
          <Space wrap>
            <Typography.Text>生物学供体数</Typography.Text>
            <InputNumber min={1} max={100} value={donors} onChange={(v) => setDonors(num(v, 4))} aria-label="供体数" />
            <Typography.Text>细胞总数</Typography.Text>
            <InputNumber min={10} max={1000000} value={cells} onChange={(v) => setCells(num(v, 4000))} aria-label="细胞总数" />
          </Space>
          <Space wrap>
            <Tag color="blue">独立重复 n = {effectiveN}</Tag>
            <Tag>约 {cellsPerDonor.toLocaleString()} 细胞 / 供体</Tag>
            <Tag color={cellsPerDonor > 200 ? 'orange' : 'green'}>
              {cellsPerDonor > 200 ? '直接按细胞检验会夸大显著性' : '可结合 pseudobulk 检验'}
            </Tag>
          </Space>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            同一供体内的细胞不是独立生物学重复；差异分析通常先按供体聚合为 pseudobulk，再按供体层级估计离散度与检验。
          </Typography.Text>
        </Flex>
      </Card>
    );
  }
  if (type === 'sc_grn') {
    const score = Math.round(coexp * 0.55 + motif * 0.45);
    return (
      <Card size="small" title="调控关系证据打分">
        <Flex vertical gap={10}>
          <Space wrap>
            <Typography.Text>TF-靶基因共表达</Typography.Text>
            <InputNumber min={0} max={100} value={coexp} onChange={(v) => setCoexp(num(v, 65))} aria-label="共表达证据分" />
            <Typography.Text>Motif / 可及性富集</Typography.Text>
            <InputNumber min={0} max={100} value={motif} onChange={(v) => setMotif(num(v, 55))} aria-label="Motif 富集证据分" />
          </Space>
          <Space wrap>
            <Tag color="purple">综合优先级 {score}</Tag>
            <Tag color={coexp >= 60 && motif >= 60 ? 'green' : 'orange'}>
              {coexp >= 60 && motif >= 60 ? '候选优先级较高，仍需扰动验证' : '建议补充证据或降低优先级'}
            </Tag>
          </Space>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            单细胞共表达只能提示关联；结合 Motif/ATAC、扰动实验与空间接触，才能把 GRN 或细胞通讯候选提升为可信机制。
          </Typography.Text>
        </Flex>
      </Card>
    );
  }
  if (type === 'sc_atac') {
    const density = (atacCells * peaks) / 1e9;
    return (
      <Card size="small" title="scATAC 稀疏度与降维提示">
        <Flex vertical gap={10}>
          <Space wrap>
            <Typography.Text>细胞数</Typography.Text>
            <InputNumber min={100} max={1000000} value={atacCells} onChange={(v) => setAtacCells(num(v, 3000))} aria-label="scATAC 细胞数" />
            <Typography.Text>Peak 数</Typography.Text>
            <InputNumber min={100} max={1000000} value={peaks} onChange={(v) => setPeaks(num(v, 15000))} aria-label="Peak 数" />
          </Space>
          <Space wrap>
            <Tag color="blue">矩阵规模 {atacCells.toLocaleString()} × {peaks.toLocaleString()}</Tag>
            <Tag>近似密度 {density.toFixed(2)}（任意单位）</Tag>
            <Tag color="purple">高维稀疏：优先 LSI 而非 PCA</Tag>
          </Space>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            scATAC 的峰矩阵比 scRNA 更稀疏；常用 TF-IDF + LSI 降维，随后聚类并做 Peak/Motif 与调控网络分析。
          </Typography.Text>
        </Flex>
      </Card>
    );
  }
  if (type === 'sc_spatial') {
    const totalCells = spots * cellsPerSpot;
    return (
      <Card size="small" title="空间 spot 与细胞数估算">
        <Flex vertical gap={10}>
          <Space wrap>
            <Typography.Text>spot 数</Typography.Text>
            <InputNumber min={1} max={1000000} value={spots} onChange={(v) => setSpots(num(v, 4000))} aria-label="spot 数" />
            <Typography.Text>每个 spot 细胞数</Typography.Text>
            <InputNumber min={1} max={100} value={cellsPerSpot} onChange={(v) => setCellsPerSpot(num(v, 8))} aria-label="每 spot 细胞数" />
          </Space>
          <Space wrap>
            <Tag color="blue">估计总细胞数约 {totalCells.toLocaleString()}</Tag>
            <Tag color={cellsPerSpot > 1 ? 'orange' : 'green'}>
              {cellsPerSpot > 1 ? '多细胞 spot：需要空间反卷积' : '单细胞分辨率'}
            </Tag>
          </Space>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            Visium 等 spot（约 55 µm）通常含多个细胞；分析时需结合邻域、空间域、SVG 与反卷积，不能把每个 spot 当成单一细胞类型。
          </Typography.Text>
        </Flex>
      </Card>
    );
  }
  if (type === 'sc_cite') {
    const doublet = markerA >= 50 && markerB >= 50;
    return (
      <Card size="small" title="CITE-seq 双标志与双细胞提示">
        <Flex vertical gap={10}>
          <Space wrap>
            <Typography.Text>表面标志 A 阳性率 %</Typography.Text>
            <InputNumber min={0} max={100} value={markerA} onChange={(v) => setMarkerA(num(v, 65))} aria-label="表面标志 A 阳性率" />
            <Typography.Text>表面标志 B 阳性率 %</Typography.Text>
            <InputNumber min={0} max={100} value={markerB} onChange={(v) => setMarkerB(num(v, 58))} aria-label="表面标志 B 阳性率" />
          </Space>
          <Space wrap>
            <Tag color={doublet ? 'orange' : 'green'}>{doublet ? '两类标志同时高表达：排查双细胞/异型混合' : '单标志为主：仍需 ADT 背景校正'}</Tag>
            <Tag>ADT 归一化：CLR / DSB</Tag>
          </Space>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            表面蛋白存在抗体背景与非特异结合，不能照搬 RNA 的 log1p；ADT 可补充 RNA 双细胞检测，但需专门去背景与归一化。
          </Typography.Text>
        </Flex>
      </Card>
    );
  }
  const cloneFrac = (cloneSize / Math.max(1, tCells)) * 100;
  return (
    <Card size="small" title="TCR/BCR 克隆扩增估算">
      <Flex vertical gap={10}>
        <Space wrap>
          <Typography.Text>T 细胞总数</Typography.Text>
          <InputNumber min={10} max={1000000} value={tCells} onChange={(v) => setTCells(num(v, 1200))} aria-label="T 细胞总数" />
          <Typography.Text>最大克隆大小</Typography.Text>
          <InputNumber min={1} max={100000} value={cloneSize} onChange={(v) => setCloneSize(num(v, 18))} aria-label="最大克隆大小" />
        </Space>
        <Space wrap>
          <Tag color="purple">最大克隆占比 {cloneFrac.toFixed(2)}%</Tag>
          <Tag color={cloneFrac >= 2 ? 'orange' : 'green'}>{cloneFrac >= 2 ? '明显克隆扩增候选' : '寡克隆/多克隆背景'}</Tag>
        </Space>
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          克隆型由 TCR/BCR 的 V(D)J 与 CDR3 序列定义；显著扩增的克隆可进一步结合抗原特异性预测与转录组表型分析。
        </Typography.Text>
      </Flex>
    </Card>
  );
}

function MiniLab({ type }: { type: ModulePractice['labType'] }) {
  if (type.startsWith('sc_')) return <SingleCellLab type={type as SingleCellLabType} />;
  const [q, setQ] = useState(30);
  const [start, setStart] = useState(1000);
  const [end, setEnd] = useState(2000);
  const [fc, setFc] = useState(2);
  const [p, setP] = useState(0.01);

  const errorRate = Math.pow(10, -q / 10);
  const interval = Math.max(0, end - start + 1);
  const negLogP = -Math.log10(Math.max(1e-300, p));

  if (type === 'phred') {
    return (
      <Card size="small" title="Phred 质量值 ↔ 错误率换算">
        <Flex vertical gap={10}>
          <Space wrap>
            <Typography.Text>质量值 Q</Typography.Text>
            <InputNumber min={0} max={60} value={q} onChange={(v) => setQ(Number(v ?? 0))} aria-label="Phred 质量值 Q" />
            <Tag color="blue">错误率 {(errorRate * 100).toPrecision(3)}%</Tag>
            <Tag>准确度 {((1 - errorRate) * 100).toPrecision(5)}%</Tag>
          </Space>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            公式：Q = −10·log₁₀(p) ⇒ p = 10^(−Q/10)。把 Q 从 20 调到 30，错误率降低 10 倍。
          </Typography.Text>
        </Flex>
      </Card>
    );
  }
  if (type === 'fai') {
    return (
      <Card size="small" title="1-based 闭区间长度自检">
        <Space wrap>
          <Typography.Text>start</Typography.Text>
          <InputNumber min={1} value={start} onChange={(v) => setStart(Number(v ?? 1))} aria-label="区间起点" />
          <Typography.Text>end</Typography.Text>
          <InputNumber min={1} value={end} onChange={(v) => setEnd(Number(v ?? 1))} aria-label="区间终点" />
          <Tag color="blue">{interval} bp</Tag>
        </Space>
        <Typography.Text type="secondary" style={{ display: 'block', marginTop: 8, fontSize: 12 }}>
          长度 = end − start + 1；samtools faidx 抽取结果应与该值一致。
        </Typography.Text>
      </Card>
    );
  }
  if (type === 'fastp') {
    return (
      <Card size="small" title="fastp 过滤强度对比">
        <TableMini rows={[
          ['-q 20 -u 40', '通用双端质控，兼顾保留率与质量'],
          ['-q 30 -u 20', '更严格，末端低质量与低质 read 丢弃更多'],
          ['-q 15 -u 60', '宽松，可能保留接头/污染片段'],
          ['--dedup', '去重需显式开启；默认仅统计重复率'],
        ]} />
      </Card>
    );
  }
  if (type === 'cigar') {
    return (
      <Card size="small" title="CIGAR 与 FLAG 速查">
        <TableMini rows={[
          ['50M2000N50M', 'read 跨越 2000 bp 内含子，剪接比对'],
          ['S / H', '软剪切 / 硬剪切（接头或未比对末端）'],
          ['-F 4', '仅保留已比对记录'],
          ['-F 260', '排除未比对(4) + 次级(256)，只看主比对'],
        ]} />
      </Card>
    );
  }
  if (type === 'deseq2') {
    return (
      <Card size="small" title="差异表达阈值演算">
        <Flex vertical gap={8}>
          <Space wrap>
            <Typography.Text>|log2FC| ≥</Typography.Text>
            <InputNumber min={0} max={10} step={0.5} value={fc} onChange={(v) => setFc(Number(v ?? 1))} aria-label="log2FC 阈值" />
            <Tag>表达倍数 ≥ {Math.pow(2, fc).toFixed(2)}×</Tag>
          </Space>
          <Space wrap>
            <Typography.Text>padj ≤</Typography.Text>
            <InputNumber min={0.0001} max={1} step={0.01} value={p} onChange={(v) => setP(Number(v ?? 0.05))} aria-label="padj 阈值" />
            <Tag>−log₁₀(padj) ≥ {negLogP.toFixed(2)}</Tag>
          </Space>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            显著基因通常同时满足 padj &lt; 0.05 与 |log2FC| &gt; 1；记得先过滤低表达基因并说明阈值。
          </Typography.Text>
        </Flex>
      </Card>
    );
  }
  return (
    <Card size="small" title="富集分析方法选择">
      <TableMini rows={[
        ['ORA（超几何）', '输入差异基因列表 + 背景集；依赖阈值'],
        ['GSEA', '输入全基因排序列表；捕捉协同微调'],
        ['背景集', '应为实际检出的全部基因，而非全基因组'],
        ['冗余处理', '多通路高度重叠时需合并/去冗余并做 FDR 校正'],
      ]} />
    </Card>
  );
}

function TableMini({ rows }: { rows: string[][] }) {
  return (
    <div className="bio-practice-table">
      {rows.map(([a, b]) => (
        <div key={a} className="bio-practice-table-row">
          <code>{a}</code>
          <span>{b}</span>
        </div>
      ))}
    </div>
  );
}

export default function RnaseqPracticePanel({
  courseId,
  moduleId,
  enrolled,
  modulePosition,
  practice,
  courseCode,
  lessonsView,
  module,
  requestedLessonId,
}: {
  courseId: string;
  moduleId: string;
  enrolled: boolean;
  modulePosition: number;
  practice: ModulePractice;
  courseCode: string;
  lessonsView: React.ReactNode;
  module:CourseModule;
  requestedLessonId?:string|null;
}) {
  const { message } = App.useApp();
  const { user } = useAuth();
  const storageKey = `bio:rnaseq:${user?.id ?? "anonymous"}:${courseId}:${modulePosition}:v2`;
  const [tab, setTab] = useState<'lecture' | 'lessons' | 'quiz' | 'lab' | 'animation'>(requestedLessonId?'lessons':'lecture');
  useEffect(()=>{if(requestedLessonId)setTab('lessons')},[requestedLessonId]);
  const jumpSource=(id?:string)=>{setTab('lessons');if(id)window.requestAnimationFrame(()=>window.requestAnimationFrame(()=>document.getElementById('lesson-'+id)?.scrollIntoView({block:'start'})));};
  const [state, setState] = useState<PracticeState>(() => loadState(storageKey));

  useEffect(() => {
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(state));
    } catch {
      /* 隐私模式降级 */
    }
  }, [storageKey, state]);

  const answered = useMemo(
    () => practice.quizzes.filter((q) => state.answers[q.id] !== undefined).length,
    [practice.quizzes, state.answers],
  );

  const submit = () => {
    const score = practice.quizzes.filter(
      (q) => state.answers[q.id] === q.answerIndex,
    ).length;
    setState((prev) => ({ ...prev, submitted: true, score }));
    message.success(`随堂自测完成：${score} / ${practice.quizzes.length} 题正确`);
  };

  const retryWrong = () => {
    const answers: Record<string, number> = {};
    for (const q of practice.quizzes) {
      if (state.answers[q.id] === q.answerIndex) answers[q.id] = q.answerIndex;
    }
    setState({ answers, submitted: false, score: 0 });
  };

  const reset = () => setState({ ...EMPTY });


  return (
    <div className="bio-rnaseq-practice">
      {tab === 'quiz' && <PracticeSyncBar courseId={courseId} moduleId={moduleId} enabled={enrolled}
        contentKey={practiceContentKey('practice', practice.quizzes)}
        state={{answers: state.answers, submitted: state.submitted, checkedReviews: []}}
        onRestore={(value) => {
          const answers = allowedAnswers(value.answers, practice.quizzes);
          setState({ answers, submitted: value.submitted,
            score: value.submitted ? practice.quizzes.filter((q) => answers[q.id] === q.answerIndex).length : 0 });
        }}/>}
      <div className="bio-rnaseq-tabs" role="tablist">
        {([
          ['lecture', '互动课件'],
          ['lessons', '课时内容'],
          ['quiz', `随堂自测（${practice.quizzes.length} 题）`],
          ['lab', '互动演算'],
          ['animation', '动画讲解'],
        ] as const).filter(([key])=>practice.quizzes.length>0||key==='lecture'||key==='lessons').map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            className={tab === key ? 'is-active' : ''}
            onClick={() => setTab(key)}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="bio-rnaseq-pane">
        {tab === 'lecture' && <CourseLecture code={courseCode} module={module} questions={practice.quizzes} lab={practice.quizzes.length>0&&!(courseCode==='BIO-RNASEQ-101'&&modulePosition===3)?<MiniLab type={practice.labType}/>:undefined} onSource={jumpSource} onQuiz={practice.quizzes.length?()=>setTab('quiz'):undefined}/>}
        {tab === 'lessons' && lessonsView}

        {tab === 'quiz' && (
          <Flex vertical gap={12}>
            <div className="bio-quiz-progress">
              <Flex justify="space-between" align="center">
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  已作答 {answered} / {practice.quizzes.length}
                </Typography.Text>
                {state.submitted ? (
                  <Typography.Text strong style={{ fontSize: 12 }}>
                    得分 {state.score} / {practice.quizzes.length}
                  </Typography.Text>
                ) : null}
              </Flex>
              <Progress
                percent={Math.round((answered / practice.quizzes.length) * 100)}
                showInfo={false}
                size="small"
                strokeColor={{ '0%': '#2563eb', '100%': '#0f9f8f' }}
              />
            </div>

            {practice.quizzes.map((q, index) => {
              const picked = state.answers[q.id];
              const right = state.submitted && picked === q.answerIndex;
              const wrong = state.submitted && picked !== undefined && picked !== q.answerIndex;
              return (
                <div
                  key={q.id}
                  className={`bio-quiz-question${right ? ' is-right' : ''}${wrong ? ' is-wrong' : ''}`}
                >
                  <Typography.Text strong style={{ display: 'block', marginBottom: 8 }}>
                    {index + 1}. {q.question}
                  </Typography.Text>
                  <Radio.Group
                    value={picked}
                    disabled={state.submitted}
                    onChange={(e) =>
                      setState((prev) => ({
                        ...prev,
                        answers: { ...prev.answers, [q.id]: e.target.value as number },
                      }))
                    }
                    style={{ width: '100%' }}
                  >
                    <Flex vertical gap={4} className="bio-quiz-options">
                      {q.options.map((opt, oi) => (
                        <Radio key={oi} value={oi}>
                          {String.fromCharCode(65 + oi)}. {opt}
                        </Radio>
                      ))}
                    </Flex>
                  </Radio.Group>
                  {state.submitted ? (
                    <Alert
                      style={{ marginTop: 10 }}
                      type={right ? 'success' : wrong ? 'error' : 'warning'}
                      showIcon
                      title={right ? '回答正确' : `参考答案：${String.fromCharCode(65 + q.answerIndex)}`}
                      description={q.explanation}
                    />
                  ) : null}
                </div>
              );
            })}

            <Flex justify="flex-end" gap={8} wrap>
              {state.submitted && state.score < practice.quizzes.length ? (
                <Button icon={<CheckCircleOutlined />} onClick={retryWrong}>重做错题</Button>
              ) : null}
              <Button
                icon={<ReloadOutlined />}
                disabled={!state.submitted && answered === 0}
                onClick={reset}
              >
                重做
              </Button>
              <Button
                type="primary"
                disabled={state.submitted || answered === 0}
                onClick={submit}
              >
                {state.submitted ? '已交卷' : `提交评分（${answered}/${practice.quizzes.length}）`}
              </Button>
            </Flex>
          </Flex>
        )}

        {tab === 'lab' && <MiniLab type={practice.labType} />}

        {tab === 'animation' && (
          <LectureMechanism code={courseCode} position={modulePosition}/>
        )}
      </div>
    </div>
  );
}
