/**
 * 《Bioinformatics (3123214)》分章随堂交互演算实验台（第 1–8 章纯前端实时计算）。
 *
 * 让学习者把每章核心数学模型与算法变成“可调参、可即时验证”的课堂微实验：
 * Ch1 Entrez 检索构建 · Ch2 NW/SW 动态规划 · Ch3 BLAST Bit/E-value · Ch4 PSSM 伪计数
 * Ch5 JC69/K2P & 树空间 · Ch6 覆盖度/N50/L50 · Ch7 LD (D/D'/r²) & Bonferroni · Ch8 RPKM vs TPM
 */

import { useMemo, useState } from 'react';
import {
  Alert,
  App,
  Button,
  Card,
  Col,
  Flex,
  Input,
  InputNumber,
  Row,
  Segmented,
  Space,
  Statistic,
  Switch,
  Table,
  Tag,
  Typography,
} from 'antd';
import { CopyOutlined, ExportOutlined } from '@ant-design/icons';

const { Paragraph, Text } = Typography;

interface AlignmentResult {
  score: number;
  alignedA: string;
  alignedB: string;
  midline: string;
  identityPct: number;
  matches: number;
  length: number;
}

function runPairwiseDP(
  rawA: string,
  rawB: string,
  mode: 'global' | 'local',
  matchScore: number,
  mismatchScore: number,
  gapPenalty: number,
): AlignmentResult {
  const a = rawA.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 60);
  const b = rawB.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 60);
  const m = a.length;
  const n = b.length;
  if (m === 0 || n === 0) {
    return { score: 0, alignedA: a, alignedB: b, midline: '', identityPct: 0, matches: 0, length: 0 };
  }

  const dp: number[][] = Array.from({ length: m + 1 }, () => Array<number>(n + 1).fill(0));
  const trace: number[][] = Array.from({ length: m + 1 }, () => Array<number>(n + 1).fill(0)); // 1=diag,2=up,3=left,0=stop

  if (mode === 'global') {
    for (let i = 1; i <= m; i += 1) {
      dp[i][0] = i * gapPenalty;
      trace[i][0] = 2;
    }
    for (let j = 1; j <= n; j += 1) {
      dp[0][j] = j * gapPenalty;
      trace[0][j] = 3;
    }
  }

  let bestScore = mode === 'global' ? -Infinity : 0;
  let bestI = m;
  let bestJ = n;

  for (let i = 1; i <= m; i += 1) {
    for (let j = 1; j <= n; j += 1) {
      const diag = dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? matchScore : mismatchScore);
      const up = dp[i - 1][j] + gapPenalty;
      const left = dp[i][j - 1] + gapPenalty;
      let val = diag;
      let dir = 1;
      if (up > val) {
        val = up;
        dir = 2;
      }
      if (left > val) {
        val = left;
        dir = 3;
      }
      if (mode === 'local' && val < 0) {
        val = 0;
        dir = 0;
      }
      dp[i][j] = val;
      trace[i][j] = dir;
      if (mode === 'local' && val > bestScore) {
        bestScore = val;
        bestI = i;
        bestJ = j;
      }
    }
  }

  if (mode === 'global') {
    bestScore = dp[m][n];
    bestI = m;
    bestJ = n;
  }

  const outA: string[] = [];
  const outB: string[] = [];
  const mid: string[] = [];
  let i = bestI;
  let j = bestJ;

  while (i > 0 || j > 0) {
    const dir = trace[i][j];
    if (mode === 'local' && (dp[i][j] === 0 || dir === 0)) break;
    if (dir === 1 && i > 0 && j > 0) {
      outA.push(a[i - 1]);
      outB.push(b[j - 1]);
      mid.push(a[i - 1] === b[j - 1] ? '|' : '.');
      i -= 1;
      j -= 1;
    } else if (dir === 2 && i > 0) {
      outA.push(a[i - 1]);
      outB.push('-');
      mid.push(' ');
      i -= 1;
    } else if (j > 0) {
      outA.push('-');
      outB.push(b[j - 1]);
      mid.push(' ');
      j -= 1;
    } else {
      break;
    }
  }

  const alignedA = outA.reverse().join('');
  const alignedB = outB.reverse().join('');
  const midline = mid.reverse().join('');
  const length = alignedA.length;
  let matches = 0;
  for (let k = 0; k < length; k += 1) {
    if (alignedA[k] !== '-' && alignedA[k] === alignedB[k]) matches += 1;
  }
  const identityPct = length > 0 ? (matches / length) * 100 : 0;

  return { score: bestScore, alignedA, alignedB, midline, identityPct, matches, length };
}

function doubleFactorial(k: number): bigint {
  let res = 1n;
  for (let i = k; i > 1; i -= 2) {
    res *= BigInt(i);
  }
  return res;
}

function formatBigIntScientific(n: bigint): string {
  const s = n.toString();
  if (s.length <= 12) return Number(s).toLocaleString('en-US');
  return `${s[0]}.${s.slice(1, 4)} × 10^${s.length - 1}`;
}

export default function BioinfoInteractiveLab({ chapterNumber }: { chapterNumber: number }) {
  const { message } = App.useApp();

  // Ch1: Entrez
  const [organism, setOrganism] = useState('Homo sapiens');
  const [geneTitle, setGeneTitle] = useState('myoglobin');
  const [titleField, setTitleField] = useState<'title' | 'gene'>('title');
  const [refseqOnly, setRefseqOnly] = useState(true);
  const [excludeTerm, setExcludeTerm] = useState('');

  // Ch2: PSA DP
  const [seqA, setSeqA] = useState('GAATTCAGTTA');
  const [seqB, setSeqB] = useState('GGATCGA');
  const [dpMode, setDpMode] = useState<'global' | 'local'>('global');
  const [matchVal, setMatchVal] = useState(5);
  const [mismatchVal, setMismatchVal] = useState(-3);
  const [gapVal, setGapVal] = useState(-4);

  // Ch3: BLAST E-value
  const [rawScore, setRawScore] = useState(85);
  const [lambdaVal, setLambdaVal] = useState(0.267);
  const [kVal, setKVal] = useState(0.041);
  const [queryLen, setQueryLen] = useState(150);
  const [dbLenMillions, setDbLenMillions] = useState(500);

  // Ch4: PSSM Pseudocount
  const [obsCount, setObsCount] = useState(0);
  const [totalSeqs, setTotalSeqs] = useState(10);
  const [bgFreq, setBgFreq] = useState(0.05);
  const [pseudoWeight, setPseudoWeight] = useState(1);

  // Ch5: Evolutionary distance & tree space
  const [pTi, setPTi] = useState(0.18);
  const [pTv, setPTv] = useState(0.07);
  const [taxaN, setTaxaN] = useState(10);

  // Ch6: Lander-Waterman + N50
  const [depthC, setDepthC] = useState(5);
  const [contigsRaw, setContigsRaw] = useState('100, 70, 60, 50, 40, 35, 25, 20');

  // Ch7: LD & Bonferroni
  const [pA, setPA] = useState(0.6);
  const [pB, setPB] = useState(0.5);
  const [pAB, setPAB] = useState(0.45);
  const [numSnps, setNumSnps] = useState(1000000);

  // Ch8: RNA-seq RPKM vs TPM
  const [s1Counts, setS1Counts] = useState<[number, number, number]>([100, 200, 50]);
  const [s2Counts, setS2Counts] = useState<[number, number, number]>([100, 200, 500]);

  const entrezQuery = useMemo(() => {
    const parts: string[] = [];
    if (organism.trim()) parts.push(`"${organism.trim()}"[Organism]`);
    if (geneTitle.trim()) parts.push(`${geneTitle.trim()}[${titleField}]`);
    if (refseqOnly) parts.push('refseq[filter]');
    let q = parts.join(' AND ');
    if (excludeTerm.trim()) {
      q = q ? `${q} NOT ${excludeTerm.trim()}[title]` : `NOT ${excludeTerm.trim()}[title]`;
    }
    return q || 'refseq[filter]';
  }, [organism, geneTitle, titleField, refseqOnly, excludeTerm]);

  const dpResult = useMemo(
    () => runPairwiseDP(seqA, seqB, dpMode, matchVal, mismatchVal, gapVal),
    [seqA, seqB, dpMode, matchVal, mismatchVal, gapVal],
  );

  const blastCalc = useMemo(() => {
    const bitScore = (lambdaVal * rawScore - Math.log(Math.max(kVal, 1e-9))) / Math.LN2;
    const dbLen = dbLenMillions * 1e6;
    const eValue = queryLen * dbLen * Math.pow(2, -bitScore);
    return { bitScore, eValue };
  }, [rawScore, lambdaVal, kVal, queryLen, dbLenMillions]);

  const pssmCalc = useMemo(() => {
    const rawP = totalSeqs > 0 ? obsCount / totalSeqs : 0;
    const smoothP = (obsCount + pseudoWeight * bgFreq) / (totalSeqs + pseudoWeight);
    const lod = Math.log2(Math.max(smoothP, 1e-9) / Math.max(bgFreq, 1e-9));
    return { rawP, smoothP, lod };
  }, [obsCount, totalSeqs, bgFreq, pseudoWeight]);

  const phyloCalc = useMemo(() => {
    const p = pTi + pTv;
    const jcArg = 1 - (4 / 3) * p;
    const jc = jcArg > 0 ? -0.75 * Math.log(jcArg) : null;
    const k1 = 1 - 2 * pTi - pTv;
    const k2 = 1 - 2 * pTv;
    const k2p = k1 > 0 && k2 > 0 ? -0.5 * Math.log(k1) - 0.25 * Math.log(k2) : null;
    const clampedN = Math.max(3, Math.min(30, Math.round(taxaN)));
    const unrooted = doubleFactorial(2 * clampedN - 5);
    const rooted = doubleFactorial(2 * clampedN - 3);
    return { p, jc, k2p, unrooted, rooted, clampedN };
  }, [pTi, pTv, taxaN]);

  const genomeCalc = useMemo(() => {
    const uncoveredPct = Math.exp(-depthC) * 100;
    const coveragePct = (1 - Math.exp(-depthC)) * 100;
    const lengths = contigsRaw
      .split(/[\s,，;]+/)
      .map((x) => Number(x.trim()))
      .filter((x) => Number.isFinite(x) && x > 0)
      .sort((x, y) => y - x);
    const total = lengths.reduce((acc, v) => acc + v, 0);
    const half = total / 2;
    let run = 0;
    let n50 = 0;
    let l50 = 0;
    for (let idx = 0; idx < lengths.length; idx += 1) {
      run += lengths[idx];
      if (run >= half) {
        n50 = lengths[idx];
        l50 = idx + 1;
        break;
      }
    }
    return { uncoveredPct, coveragePct, count: lengths.length, total, n50, l50 };
  }, [depthC, contigsRaw]);

  const gwasCalc = useMemo(() => {
    const pa = 1 - pA;
    const pb = 1 - pB;
    const minPab = Math.max(0, pA + pB - 1);
    const maxPab = Math.min(pA, pB);
    const clampedPab = Math.max(minPab, Math.min(maxPab, pAB));
    const D = clampedPab - pA * pB;
    const dMax = D >= 0 ? Math.min(pA * pb, pa * pB) : Math.min(pA * pB, pa * pb);
    const dPrime = dMax > 0 ? D / dMax : 0;
    const denom = pA * pa * pB * pb;
    const r2 = denom > 0 ? (D * D) / denom : 0;
    const bonfP = 0.05 / Math.max(1, numSnps);
    const negLogP = -Math.log10(bonfP);
    return { clampedPab, minPab, maxPab, D, dPrime, r2, bonfP, negLogP };
  }, [pA, pB, pAB, numSnps]);

  const rnaCalc = useMemo(() => {
    const genes = [
      { key: 'G1', name: 'Gene A (2 kb)', lenKb: 2, c1: s1Counts[0], c2: s2Counts[0] },
      { key: 'G2', name: 'Gene B (4 kb)', lenKb: 4, c1: s1Counts[1], c2: s2Counts[1] },
      { key: 'G3', name: 'Gene C (1 kb · 高变)', lenKb: 1, c1: s1Counts[2], c2: s2Counts[2] },
    ];
    const sum1 = Math.max(1, genes.reduce((acc, g) => acc + g.c1, 0));
    const sum2 = Math.max(1, genes.reduce((acc, g) => acc + g.c2, 0));
    const rpkSum1 = Math.max(1e-9, genes.reduce((acc, g) => acc + g.c1 / g.lenKb, 0));
    const rpkSum2 = Math.max(1e-9, genes.reduce((acc, g) => acc + g.c2 / g.lenKb, 0));
    const rows = genes.map((g) => {
      const rpkm1 = (g.c1 / (g.lenKb * (sum1 / 1e6)));
      const rpkm2 = (g.c2 / (g.lenKb * (sum2 / 1e6)));
      const tpm1 = ((g.c1 / g.lenKb) / rpkSum1) * 1e6;
      const tpm2 = ((g.c2 / g.lenKb) / rpkSum2) * 1e6;
      return {
        ...g,
        rpkm1: Math.round(rpkm1),
        rpkm2: Math.round(rpkm2),
        tpm1: Math.round(tpm1),
        tpm2: Math.round(tpm2),
      };
    });
    return {
      rows,
      rpkmTotal1: rows.reduce((a, r) => a + r.rpkm1, 0),
      rpkmTotal2: rows.reduce((a, r) => a + r.rpkm2, 0),
      tpmTotal1: rows.reduce((a, r) => a + r.tpm1, 0),
      tpmTotal2: rows.reduce((a, r) => a + r.tpm2, 0),
    };
  }, [s1Counts, s2Counts]);

  if (chapterNumber === 1) {
    return (
      <Card title="随堂微实验 · NCBI Entrez 布尔检索式生成器" size="small">
        <Row gutter={[12, 12]}>
          <Col xs={24} sm={12}>
            <Text type="secondary">物种学名 [Organism]</Text>
            <Input value={organism} onChange={(e) => setOrganism(e.target.value)} placeholder="如 Homo sapiens / Zea mays" style={{ marginTop: 4 }} />
          </Col>
          <Col xs={24} sm={12}>
            <Text type="secondary">基因或关键词</Text>
            <Flex gap={8} style={{ marginTop: 4 }}>
              <Input value={geneTitle} onChange={(e) => setGeneTitle(e.target.value)} placeholder="如 myoglobin / EPAS1" />
              <Segmented
                options={[
                  { label: '[title]', value: 'title' },
                  { label: '[gene]', value: 'gene' },
                ]}
                value={titleField}
                onChange={(v) => setTitleField(v as 'title' | 'gene')}
              />
            </Flex>
          </Col>
          <Col xs={24} sm={12}>
            <Text type="secondary">排除词（NOT [title]，可选）</Text>
            <Input value={excludeTerm} onChange={(e) => setExcludeTerm(e.target.value)} placeholder="如 partial / pseudogene" style={{ marginTop: 4 }} />
          </Col>
          <Col xs={24} sm={12}>
            <Flex align="center" gap={10} style={{ height: '100%', paddingTop: 18 }}>
              <Switch checked={refseqOnly} onChange={setRefseqOnly} />
              <Text>仅限非冗余审编库 <Tag color="blue">refseq[filter]</Tag></Text>
            </Flex>
          </Col>
        </Row>
        <Alert
          type="info"
          showIcon
          style={{ marginTop: 14 }}
          title="实时生成的 Entrez 检索式"
          description={
            <Flex vertical gap={8}>
              <Text code copyable>{entrezQuery}</Text>
              <Space wrap>
                <Button
                  size="small"
                  icon={<CopyOutlined />}
                  onClick={() => {
                    void navigator.clipboard?.writeText(entrezQuery);
                    message.success('已复制 Entrez 检索式');
                  }}
                >
                  复制检索式
                </Button>
                <Button
                  size="small"
                  type="primary"
                  icon={<ExportOutlined />}
                  href={`https://www.ncbi.nlm.nih.gov/nuccore/?term=${encodeURIComponent(entrezQuery)}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  在 NCBI Nucleotide 中执行
                </Button>
              </Space>
            </Flex>
          }
        />
      </Card>
    );
  }

  if (chapterNumber === 2) {
    return (
      <Card title="随堂微实验 · Needleman–Wunsch / Smith–Waterman 实时动态规划引擎" size="small">
        <Paragraph type="secondary" style={{ marginBottom: 12 }}>
          已预载第 2 章课件手算原题（<code>GAATTCAGTTA</code> vs <code>GGATCGA</code>，+5 / −3 / −4），切换全局与局部比对即可实时核验最优分（11 vs 14）与最优回溯路径。
        </Paragraph>
        <Row gutter={[12, 12]}>
          <Col xs={24} sm={12}>
            <Text type="secondary">序列 A（最多 60 字符）</Text>
            <Input value={seqA} onChange={(e) => setSeqA(e.target.value)} style={{ marginTop: 4, fontFamily: 'monospace' }} />
          </Col>
          <Col xs={24} sm={12}>
            <Text type="secondary">序列 B（最多 60 字符）</Text>
            <Input value={seqB} onChange={(e) => setSeqB(e.target.value)} style={{ marginTop: 4, fontFamily: 'monospace' }} />
          </Col>
          <Col xs={24} md={10}>
            <Text type="secondary">比对模式</Text>
            <div style={{ marginTop: 4 }}>
              <Segmented
                block
                value={dpMode}
                onChange={(v) => setDpMode(v as 'global' | 'local')}
                options={[
                  { label: 'Needleman–Wunsch (全局)', value: 'global' },
                  { label: 'Smith–Waterman (局部)', value: 'local' },
                ]}
              />
            </div>
          </Col>
          <Col xs={8} md={4}>
            <Text type="secondary">匹配 Match</Text>
            <InputNumber value={matchVal} onChange={(v) => setMatchVal(v ?? 5)} style={{ width: '100%', marginTop: 4 }} />
          </Col>
          <Col xs={8} md={5}>
            <Text type="secondary">错配 Mismatch</Text>
            <InputNumber value={mismatchVal} onChange={(v) => setMismatchVal(v ?? -3)} style={{ width: '100%', marginTop: 4 }} />
          </Col>
          <Col xs={8} md={5}>
            <Text type="secondary">线性空位 Gap</Text>
            <InputNumber value={gapVal} onChange={(v) => setGapVal(v ?? -4)} style={{ width: '100%', marginTop: 4 }} />
          </Col>
        </Row>
        <Row gutter={[12, 12]} style={{ marginTop: 14 }}>
          <Col xs={8}>
            <Statistic title="最优动态规划得分" value={dpResult.score} />
          </Col>
          <Col xs={8}>
            <Statistic title="比对一致性 Identity" value={dpResult.identityPct.toFixed(1)} suffix="%" />
          </Col>
          <Col xs={8}>
            <Statistic title="匹配 / 比对总长" value={`${dpResult.matches} / ${dpResult.length}`} />
          </Col>
        </Row>
        <pre
          style={{
            marginTop: 12,
            marginBottom: 0,
            padding: '12px 14px',
            borderRadius: 10,
            background: 'var(--d509-surface-subtle)',
            border: '1px solid var(--d509-border-soft)',
            overflowX: 'auto',
            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
            fontSize: 13,
            lineHeight: 1.6,
          }}
        >
          {`Seq A: ${dpResult.alignedA}\n       ${dpResult.midline}\nSeq B: ${dpResult.alignedB}`}
        </pre>
      </Card>
    );
  }

  if (chapterNumber === 3) {
    return (
      <Card title="随堂微实验 · BLAST Bit Score (S′) 与期望值 (E-value) 交互推演" size="small">
        <Row gutter={[12, 12]}>
          <Col xs={12} sm={8} md={5}>
            <Text type="secondary">原始得分 S</Text>
            <InputNumber value={rawScore} min={1} max={10000} onChange={(v) => setRawScore(v ?? 85)} style={{ width: '100%', marginTop: 4 }} />
          </Col>
          <Col xs={12} sm={8} md={4}>
            <Text type="secondary">矩阵参数 λ</Text>
            <InputNumber value={lambdaVal} step={0.01} min={0.01} max={2} onChange={(v) => setLambdaVal(v ?? 0.267)} style={{ width: '100%', marginTop: 4 }} />
          </Col>
          <Col xs={12} sm={8} md={4}>
            <Text type="secondary">矩阵参数 K</Text>
            <InputNumber value={kVal} step={0.01} min={0.001} max={1} onChange={(v) => setKVal(v ?? 0.041)} style={{ width: '100%', marginTop: 4 }} />
          </Col>
          <Col xs={12} sm={12} md={5}>
            <Text type="secondary">查询长度 m (aa/bp)</Text>
            <InputNumber value={queryLen} min={5} max={100000} onChange={(v) => setQueryLen(v ?? 150)} style={{ width: '100%', marginTop: 4 }} />
          </Col>
          <Col xs={24} sm={12} md={6}>
            <Text type="secondary">数据库规模 n (百万残基)</Text>
            <InputNumber value={dbLenMillions} min={1} max={100000} onChange={(v) => setDbLenMillions(v ?? 500)} style={{ width: '100%', marginTop: 4 }} />
          </Col>
        </Row>
        <Row gutter={[12, 12]} style={{ marginTop: 14 }}>
          <Col xs={12} sm={8}>
            <Statistic title="标准化 Bit Score (S′)" value={blastCalc.bitScore.toFixed(2)} suffix="bits" />
          </Col>
          <Col xs={12} sm={8}>
            <Statistic
              title="期望值 E-value"
              value={blastCalc.eValue < 1e-3 || blastCalc.eValue > 1e4 ? blastCalc.eValue.toExponential(2) : blastCalc.eValue.toFixed(4)}
            />
          </Col>
          <Col xs={24} sm={8}>
            <Statistic
              title="同源显著性参考"
              value={blastCalc.eValue <= 1e-5 ? '高度显著 (强候选)' : blastCalc.eValue <= 0.01 ? '中等显著 (需复核覆盖度)' : '随机噪音风险高'}
            />
          </Col>
        </Row>
      </Card>
    );
  }

  if (chapterNumber === 4) {
    return (
      <Card title="随堂微实验 · PSSM / Profile HMM 伪计数（Pseudocount）防零概率演示" size="small">
        <Row gutter={[12, 12]}>
          <Col xs={12} sm={6}>
            <Text type="secondary">该位点观测次数 n</Text>
            <InputNumber value={obsCount} min={0} max={500} onChange={(v) => setObsCount(v ?? 0)} style={{ width: '100%', marginTop: 4 }} />
          </Col>
          <Col xs={12} sm={6}>
            <Text type="secondary">MSA 序列总数 N</Text>
            <InputNumber value={totalSeqs} min={1} max={1000} onChange={(v) => setTotalSeqs(v ?? 10)} style={{ width: '100%', marginTop: 4 }} />
          </Col>
          <Col xs={12} sm={6}>
            <Text type="secondary">背景频率 f_a（默认 1/20）</Text>
            <InputNumber value={bgFreq} step={0.01} min={0.005} max={0.5} onChange={(v) => setBgFreq(v ?? 0.05)} style={{ width: '100%', marginTop: 4 }} />
          </Col>
          <Col xs={12} sm={6}>
            <Text type="secondary">伪计数权重 b</Text>
            <InputNumber value={pseudoWeight} step={0.5} min={0.1} max={20} onChange={(v) => setPseudoWeight(v ?? 1)} style={{ width: '100%', marginTop: 4 }} />
          </Col>
        </Row>
        <Row gutter={[12, 12]} style={{ marginTop: 14 }}>
          <Col xs={8}>
            <Statistic title="原始频率 n/N" value={pssmCalc.rawP.toFixed(4)} />
          </Col>
          <Col xs={8}>
            <Statistic title="平滑后概率 p_ui" value={pssmCalc.smoothP.toFixed(4)} />
          </Col>
          <Col xs={8}>
            <Statistic title="Log-Odds 得分 (bits)" value={pssmCalc.lod.toFixed(2)} />
          </Col>
        </Row>
      </Card>
    );
  }

  if (chapterNumber === 5) {
    return (
      <Card title="随堂微实验 · JC69 / K2P 进化距离校正与树空间爆炸计算器" size="small">
        <Row gutter={[12, 12]}>
          <Col xs={8}>
            <Text type="secondary">转换比例 p_ti</Text>
            <InputNumber value={pTi} step={0.02} min={0} max={0.45} onChange={(v) => setPTi(v ?? 0.18)} style={{ width: '100%', marginTop: 4 }} />
          </Col>
          <Col xs={8}>
            <Text type="secondary">颠换比例 p_tv</Text>
            <InputNumber value={pTv} step={0.02} min={0} max={0.45} onChange={(v) => setPTv(v ?? 0.07)} style={{ width: '100%', marginTop: 4 }} />
          </Col>
          <Col xs={8}>
            <Text type="secondary">物种数 n (3–30)</Text>
            <InputNumber value={taxaN} min={3} max={30} onChange={(v) => setTaxaN(v ?? 10)} style={{ width: '100%', marginTop: 4 }} />
          </Col>
        </Row>
        <Row gutter={[12, 12]} style={{ marginTop: 14 }}>
          <Col xs={12} sm={6}>
            <Statistic title="原始差异 p" value={phyloCalc.p.toFixed(3)} />
          </Col>
          <Col xs={12} sm={6}>
            <Statistic title="JC69 校正距离" value={phyloCalc.jc !== null ? phyloCalc.jc.toFixed(3) : '饱和 (>0.75)'} />
          </Col>
          <Col xs={12} sm={6}>
            <Statistic title="K2P 校正距离" value={phyloCalc.k2p !== null ? phyloCalc.k2p.toFixed(3) : '饱和'} />
          </Col>
          <Col xs={12} sm={6}>
            <Statistic
              title={`n=${phyloCalc.clampedN} 有根树总数`}
              value={formatBigIntScientific(phyloCalc.rooted)}
            />
          </Col>
        </Row>
        <Text type="secondary" style={{ display: 'block', marginTop: 8 }}>
          对应无根二叉树总数 (2n−5)!! = <strong>{formatBigIntScientific(phyloCalc.unrooted)}</strong>
        </Text>
      </Card>
    );
  }

  if (chapterNumber === 6) {
    return (
      <Card title="随堂微实验 · Lander–Waterman 覆盖度与基因组组装 N50 / L50 计算器" size="small">
        <Row gutter={[12, 12]}>
          <Col xs={24} sm={8}>
            <Text type="secondary">测序平均深度 c (×)</Text>
            <InputNumber value={depthC} min={0.1} max={200} step={1} onChange={(v) => setDepthC(v ?? 5)} style={{ width: '100%', marginTop: 4 }} />
          </Col>
          <Col xs={24} sm={16}>
            <Text type="secondary">Contig 长度列表（逗号/空格分隔，已预载课件例题）</Text>
            <Input value={contigsRaw} onChange={(e) => setContigsRaw(e.target.value)} style={{ marginTop: 4, fontFamily: 'monospace' }} />
          </Col>
        </Row>
        <Row gutter={[12, 12]} style={{ marginTop: 14 }}>
          <Col xs={12} sm={6}>
            <Statistic title="预期基因组覆盖度 (1−e^−c)" value={genomeCalc.coveragePct.toFixed(3)} suffix="%" />
          </Col>
          <Col xs={12} sm={6}>
            <Statistic title="预期盲区比例 (e^−c)" value={genomeCalc.uncoveredPct.toFixed(3)} suffix="%" />
          </Col>
          <Col xs={12} sm={6}>
            <Statistic title="组装 N50" value={genomeCalc.n50} />
          </Col>
          <Col xs={12} sm={6}>
            <Statistic title="组装 L50 / 总长" value={`${genomeCalc.l50} / ${genomeCalc.total}`} />
          </Col>
        </Row>
      </Card>
    );
  }

  if (chapterNumber === 7) {
    return (
      <Card title="随堂微实验 · GWAS 连锁不平衡（D / D′ / r²）与 Bonferroni 阈值计算器" size="small">
        <Row gutter={[12, 12]}>
          <Col xs={12} sm={6}>
            <Text type="secondary">等位基因频率 p_A</Text>
            <InputNumber value={pA} min={0.05} max={0.95} step={0.05} onChange={(v) => setPA(v ?? 0.6)} style={{ width: '100%', marginTop: 4 }} />
          </Col>
          <Col xs={12} sm={6}>
            <Text type="secondary">等位基因频率 p_B</Text>
            <InputNumber value={pB} min={0.05} max={0.95} step={0.05} onChange={(v) => setPB(v ?? 0.5)} style={{ width: '100%', marginTop: 4 }} />
          </Col>
          <Col xs={12} sm={6}>
            <Text type="secondary">单倍型频率 p_AB ({gwasCalc.minPab.toFixed(2)}–{gwasCalc.maxPab.toFixed(2)})</Text>
            <InputNumber value={pAB} min={0} max={1} step={0.05} onChange={(v) => setPAB(v ?? 0.45)} style={{ width: '100%', marginTop: 4 }} />
          </Col>
          <Col xs={12} sm={6}>
            <Text type="secondary">检验 SNP 总数 m</Text>
            <InputNumber value={numSnps} min={1} max={100000000} step={100000} onChange={(v) => setNumSnps(v ?? 1000000)} style={{ width: '100%', marginTop: 4 }} />
          </Col>
        </Row>
        <Row gutter={[12, 12]} style={{ marginTop: 14 }}>
          <Col xs={12} sm={6}>
            <Statistic title="LD 指标 D" value={gwasCalc.D.toFixed(3)} />
          </Col>
          <Col xs={12} sm={6}>
            <Statistic title="Lewontin D′" value={gwasCalc.dPrime.toFixed(3)} />
          </Col>
          <Col xs={12} sm={6}>
            <Statistic title="Hill–Robertson r²" value={gwasCalc.r2.toFixed(3)} />
          </Col>
          <Col xs={12} sm={6}>
            <Statistic title="Bonferroni −log₁₀(P)" value={gwasCalc.negLogP.toFixed(2)} suffix={`(${gwasCalc.bonfP.toExponential(1)})`} />
          </Col>
        </Row>
      </Card>
    );
  }

  return (
    <Card title="随堂微实验 · RNA-Seq 标准化直观对比（为什么 TPM 总和恒等于 10⁶ 而 RPKM 不同？）" size="small">
      <Paragraph type="secondary" style={{ marginBottom: 10 }}>
        修改 Sample 2 中高变基因 Gene C 的原始计数，观察同表达量的 Gene A/B 在 RPKM 与 TPM 下的数值变化及两样本列总和差异。
      </Paragraph>
      <Row gutter={[12, 12]} style={{ marginBottom: 12 }}>
        <Col xs={24} sm={12}>
          <Text type="secondary">Sample 1 原始计数（Gene A / B / C）</Text>
          <Flex gap={8} style={{ marginTop: 4 }}>
            {[0, 1, 2].map((idx) => (
              <InputNumber
                key={idx}
                min={0}
                max={100000}
                value={s1Counts[idx]}
                onChange={(v) => {
                  const next: [number, number, number] = [...s1Counts];
                  next[idx] = v ?? 0;
                  setS1Counts(next);
                }}
                style={{ width: '100%' }}
              />
            ))}
          </Flex>
        </Col>
        <Col xs={24} sm={12}>
          <Text type="secondary">Sample 2 原始计数（Gene A / B / C）</Text>
          <Flex gap={8} style={{ marginTop: 4 }}>
            {[0, 1, 2].map((idx) => (
              <InputNumber
                key={idx}
                min={0}
                max={100000}
                value={s2Counts[idx]}
                onChange={(v) => {
                  const next: [number, number, number] = [...s2Counts];
                  next[idx] = v ?? 0;
                  setS2Counts(next);
                }}
                style={{ width: '100%' }}
              />
            ))}
          </Flex>
        </Col>
      </Row>
      <Table
        size="small"
        pagination={false}
        scroll={{ x: 'max-content' }}
        dataSource={rnaCalc.rows}
        columns={[
          { title: '基因', dataIndex: 'name', key: 'name' },
          { title: 'S1 Count', dataIndex: 'c1', key: 'c1' },
          { title: 'S2 Count', dataIndex: 'c2', key: 'c2' },
          { title: 'S1 RPKM', dataIndex: 'rpkm1', key: 'rpkm1' },
          { title: 'S2 RPKM', dataIndex: 'rpkm2', key: 'rpkm2' },
          { title: 'S1 TPM', dataIndex: 'tpm1', key: 'tpm1' },
          { title: 'S2 TPM', dataIndex: 'tpm2', key: 'tpm2' },
        ]}
        summary={() => (
          <Table.Summary.Row>
            <Table.Summary.Cell index={0}><strong>样本总和</strong></Table.Summary.Cell>
            <Table.Summary.Cell index={1}>—</Table.Summary.Cell>
            <Table.Summary.Cell index={2}>—</Table.Summary.Cell>
            <Table.Summary.Cell index={3}><Tag color="orange">{rnaCalc.rpkmTotal1.toLocaleString()}</Tag></Table.Summary.Cell>
            <Table.Summary.Cell index={4}><Tag color="orange">{rnaCalc.rpkmTotal2.toLocaleString()}</Tag></Table.Summary.Cell>
            <Table.Summary.Cell index={5}><Tag color="green">{rnaCalc.tpmTotal1.toLocaleString()}</Tag></Table.Summary.Cell>
            <Table.Summary.Cell index={6}><Tag color="green">{rnaCalc.tpmTotal2.toLocaleString()}</Tag></Table.Summary.Cell>
          </Table.Summary.Row>
        )}
      />
    </Card>
  );
}
