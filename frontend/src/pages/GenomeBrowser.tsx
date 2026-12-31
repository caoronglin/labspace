/**
 * 基因组与 SNP-index 浏览器（原生重写融合 SNPindexViewer + JBrowse 2 多轨道线性视图）
 * 严格遵循 MVU + 前后端隔离：所有网络/上传/下载/跨页暂存均通过 genomeBrowserGateway 执行。
 * 支持 9+ 种注释格式（含 .gz）多轨道叠加、按位点（±侧翼窗口）与按坐标范围选择、以及 SVG 鼠标拖拽框选。
 */

import { lazy, Suspense, useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Alert,
  App,
  Button,
  Card,
  Col,
  Descriptions,
  Drawer,
  Empty,
  Flex,
  Input,
  InputNumber,
  Row,
  Segmented,
  Select,
  Space,
  Statistic,
  Switch,
  Table,
  Tag,
  Tooltip,
  Typography,
  Upload,
} from 'antd';
import {
  AimOutlined,
  ArrowDownOutlined,
  ArrowLeftOutlined,
  ArrowRightOutlined,
  ArrowUpOutlined,
  BarChartOutlined,
  ClearOutlined,
  CloseOutlined,
  CodeOutlined,
  CopyOutlined,
  DownloadOutlined,
  ExperimentOutlined,
  EyeInvisibleOutlined,
  EyeOutlined,
  PlusOutlined,
  ReloadOutlined,
  RobotOutlined,
  SearchOutlined,
  StarOutlined,
  SwapOutlined,
  UploadOutlined,
  ZoomInOutlined,
  ZoomOutOutlined,
} from '@ant-design/icons';
import { DatabaseOutlined } from '@ant-design/icons';
import PageShell from '../components/PageShell';
import { GenomeBrowserIcon } from '../components/BrandIcons';
import { GenomeBrowserCoverSvg } from '../components/ThemeIllustrations';
import { useThemeMode } from '../theme/ThemeContext';
import { palette } from '../theme/palette';
import {
  genomeBrowserGateway,
  type CandidateRegion,
  type GenomeFeature,
  type SnpVariant,
} from '../services/genomeBrowserGateway';
import {
  chromMaxLength,
  collectAllChroms,
  genomeBrowserUpdate,
  initialGenomeBrowserModel,
  parseBpExpression,
  parseLocusQuery,
  type LocusBookmark,
  type TrackLayer,
} from '../mvu/genomeBrowserMvu';

const { Text } = Typography;
const PlotStudio = lazy(()=>import('./PlotStudio'));

// Okabe-Ito 色盲友好出版配色（对齐 SNPindexViewer）
const OKABE = palette.chart.okabe;
const CHART_DARK = palette.chart.dark;
const CHART_LIGHT = palette.chart.light;

const TRACK_PALETTE: readonly string[] = [OKABE.blue, OKABE.teal, OKABE.purple, OKABE.orange, OKABE.vermilion, OKABE.sky];

const FASTA_ACCEPT = '.fa,.fasta,.fna,.gz';

const ANNOTATION_ACCEPT =
  '.gff,.gff3,.gtf,.bed,.narrowpeak,.broadpeak,.vcf,.bedgraph,.bdg,.wig,.gb,.gbk,.gbff,.tsv,.csv,.gz';

const FLANK_OPTIONS = [
  { value: 50, label: '±50 kb' },
  { value: 250, label: '±250 kb' },
  { value: 500, label: '±500 kb' },
  { value: 1000, label: '±1 Mb' },
  { value: 2000, label: '±2 Mb' },
];

function fmtBp(bp: number): string {
  if (bp >= 1_000_000) return `${(bp / 1_000_000).toFixed(2)} Mb`;
  if (bp >= 1_000) return `${(bp / 1_000).toFixed(1)} kb`;
  return `${Math.round(bp)} bp`;
}

function truncateLabel(text: string, maxLen = 14): string {
  return text.length > maxLen ? `${text.slice(0, maxLen - 1)}…` : text;
}

interface PackedFeatureItem {
  feature: GenomeFeature;
  gx1: number;
  gx2: number;
  lane: number;
  label: string;
}

interface SignalBandLayout {
  kind: 'signal';
  track: TrackLayer;
  color: string;
  topY: number;
  height: number;
  items: GenomeFeature[];
  minVal: number;
  maxVal: number;
}

interface FeatureBandLayout {
  kind: 'feature';
  track: TrackLayer;
  color: string;
  topY: number;
  height: number;
  packed: PackedFeatureItem[];
}

type TrackBandLayout = SignalBandLayout | FeatureBandLayout;

export default function GenomeBrowser({embedded=false,onOpenReference,active=true}: {embedded?:boolean;onOpenReference?:()=>void;active?:boolean} = {}) {
  const { message } = App.useApp();
  const { resolved, primary } = useThemeMode();
  const isDark = resolved === 'dark';
  const navigate = useNavigate();
  const [model, dispatch] = useReducer(genomeBrowserUpdate, undefined, initialGenomeBrowserModel);
  const [dataDrawer,setDataDrawer]=useState(false);
  const [plotHandoff,setPlotHandoff]=useState<import('../services/biotoolsGateway').PlotHandoffPayload|null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [dragBrush, setDragBrush] = useState<{ startX: number; currentX: number } | null>(null);

  const runAnalysis = useCallback(
    async (
      snpText: string,
      trackText: string,
      opts: {
        windowKb: number;
        stepKb: number;
        minDepth: number;
        maxDepth: number;
        includeIndels: boolean;
        preferredChrom?: string;
      },
    ) => {
      if (!snpText.trim()) return;
      dispatch({ type: 'ANALYZE_START' });
      try {
        const [analysis, parsedTrack] = await Promise.all([
          genomeBrowserGateway.analyzeSnpIndex({
            text: snpText,
            window_kb: opts.windowKb,
            step_kb: opts.stepKb,
            min_depth: opts.minDepth,
            max_depth: opts.maxDepth,
            include_indels: opts.includeIndels,
          }),
          trackText.trim()
            ? genomeBrowserGateway.parseTrack({ text: trackText, format: 'auto' })
            : Promise.resolve(null),
        ]);
        const defaultTrack: TrackLayer | null = parsedTrack
          ? {
              id: 'demo-default-gff3',
              name: '内置基因注释 (GFF3)',
              format: parsedTrack.format,
              trackKind: parsedTrack.trackKind || 'feature',
              visible: true,
              result: parsedTrack,
            }
          : null;
        dispatch({
          type: 'ANALYZE_SUCCESS',
          analysis,
          defaultTrack,
          preferredChrom: opts.preferredChrom,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        dispatch({ type: 'REQUEST_FAILED', error: msg });
        message.error(msg);
      }
    },
    [message],
  );

  const loadDemo = useCallback(
    async (demoId: string) => {
      dispatch({ type: 'LOAD_DEMO_START', demoId });
      try {
        const demo = await genomeBrowserGateway.getDemo(demoId);
        dispatch({
          type: 'DEMO_APPLIED',
          demoId,
          snpIndexText: demo.snpIndexText,
          trackText: demo.gff3Text,
          defaultChrom: demo.defaultChrom,
        });
        await runAnalysis(demo.snpIndexText, demo.gff3Text, {
          windowKb: model.windowKb,
          stepKb: model.stepKb,
          minDepth: model.minDepth,
          maxDepth: model.maxDepth,
          includeIndels: model.includeIndels,
          preferredChrom: demo.defaultChrom,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        dispatch({ type: 'REQUEST_FAILED', error: msg });
        message.error(msg);
      }
    },
    [message, model.includeIndels, model.maxDepth, model.minDepth, model.stepKb, model.windowKb, runAnalysis],
  );

  // 初始化拉取演示清单并自动加载默认水稻 QTL-seq 基准数据集
  useEffect(() => {
    let active = true;
    genomeBrowserGateway
      .listDemos()
      .then((demos) => {
        if (!active) return;
        dispatch({ type: 'DEMOS_LOADED', demos });
        if (demos.length > 0) {
          void loadDemo(demos[0].id);
        }
      })
      .catch((err) => {
        if (!active) return;
        dispatch({ type: 'REQUEST_FAILED', error: err instanceof Error ? err.message : String(err) });
      });
    return () => {
      active = false;
    };
    // 仅首屏初始化执行一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 恢复本地持久化的收藏位点书签
  useEffect(() => {
    const saved = genomeBrowserGateway.loadBookmarks<LocusBookmark>();
    if (saved.length > 0) {
      dispatch({ type: 'HYDRATE_BOOKMARKS', bookmarks: saved });
    }
  }, []);

  useEffect(() => {
    genomeBrowserGateway.saveBookmarks(model.bookmarks);
  }, [model.bookmarks]);

  // 键盘快捷导航：+/- 缩放，←/→ 平移，Esc 清除选区（输入框聚焦时自动忽略）
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!active || dataDrawer || plotHandoff || model.selectedFeature || model.extractedSeq || document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || (e.target as HTMLElement | null)?.isContentEditable) {
        return;
      }
      if (e.key === '+' || e.key === '=') {
        dispatch({ type: 'ZOOM', factor: 0.5 });
      } else if (e.key === '-') {
        dispatch({ type: 'ZOOM', factor: 2 });
      } else if (e.key === 'ArrowLeft') {
        dispatch({ type: 'PAN', direction: -1 });
      } else if (e.key === 'ArrowRight') {
        dispatch({ type: 'PAN', direction: 1 });
      } else if (e.key === 'Escape') {
        dispatch({ type: 'CLEAR_PIN_AND_SELECTION' });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [active,dataDrawer,plotHandoff,model.selectedFeature,model.extractedSeq]);

  const handleUploadSnp = async (file: File) => {
    const text = await file.text();
    dispatch({ type: 'SET_SNP_TEXT', text });
    await runAnalysis(text, model.trackText, {
      windowKb: model.windowKb,
      stepKb: model.stepKb,
      minDepth: model.minDepth,
      maxDepth: model.maxDepth,
      includeIndels: model.includeIndels,
    });
    message.success(`已解析 SNP-index 文件：${file.name}`);
    return false;
  };

  const handleUploadTrack = async (file: File) => {
    try {
      const result = await genomeBrowserGateway.uploadTrackFile(file, 'auto');
      const layer: TrackLayer = {
        id: `track-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: file.name,
        format: result.format,
        trackKind: result.trackKind || 'feature',
        visible: true,
        result,
      };
      dispatch({ type: 'ADD_TRACK', track: layer });
      const kindLabel = layer.trackKind === 'signal' ? '信号轨道' : '注释轨道';
      message.success(`已叠加 ${result.format.toUpperCase()} ${kindLabel}「${file.name}」(${result.totalParsed} 条)`);
    } catch (err) {
      message.error(err instanceof Error ? err.message : '注释轨道上传解析失败');
    }
    return false;
  };

  const handleUploadFasta = async (file: File) => {
    try {
      const ref = await genomeBrowserGateway.uploadReferenceFasta(file);
      dispatch({ type: 'SET_REFERENCE_FASTA', ref });
      message.success(`已索引参考 FASTA「${ref.filename}」：${ref.contigs.length} 条序列，共 ${fmtBp(ref.totalBases)}`);
    } catch (err) {
      message.error(err instanceof Error ? err.message : '参考 FASTA 索引失败');
    }
    return false;
  };

  const handleExtractSequence = async (chrom: string, start: number, end: number, reverseComplement = false) => {
    if (!model.referenceFasta) {
      message.info('请先点击右上角“参考 FASTA”上传基因组序列文件（支持 .fa/.fasta/.fna/.gz）');
      return;
    }
    try {
      const seq = await genomeBrowserGateway.extractSequence({
        ref_id: model.referenceFasta.refId,
        chrom,
        start: Math.max(1, Math.round(start)),
        end: Math.max(1, Math.round(end)),
        reverse_complement: reverseComplement,
      });
      dispatch({ type: 'SET_EXTRACTED_SEQUENCE', seq });
    } catch (err) {
      message.error(err instanceof Error ? err.message : '提取序列失败');
    }
  };

  const handleSendSeqToBioTools = (toolId: string) => {
    if (!model.extractedSeq) return;
    genomeBrowserGateway.handoffToBioTools({
      fasta: model.extractedSeq.fastaText,
      sequence: model.extractedSeq.sequence,
      label: `${model.extractedSeq.chrom}:${model.extractedSeq.start}-${model.extractedSeq.end}(${model.extractedSeq.strand})`,
      toolId,
    });
    navigate('/bio-tools');
  };

  const allChroms = useMemo(() => collectAllChroms(model), [model]);

  const handleLocusJump = () => {
    const parsed = parseLocusQuery(model.locusInput, model.selectedChrom || allChroms[0] || '');
    if (!parsed) {
      message.warning('请输入坐标范围（如 Chr06:9.2Mb-11.5Mb）或单位点（如 Chr06:10.38Mb）');
      return;
    }
    if (parsed.kind === 'range') {
      dispatch({
        type: 'JUMP_TO_LOCUS',
        chrom: parsed.chrom,
        start: parsed.start,
        end: parsed.end,
        selectRange: true,
      });
    } else {
      dispatch({
        type: 'JUMP_TO_SITE',
        chrom: parsed.chrom,
        pos: parsed.pos,
        flankKb: model.flankKb,
      });
    }
  };

  const handleApplyRangeSelection = () => {
    const start = parseBpExpression(model.rangeStartInput);
    const end = parseBpExpression(model.rangeEndInput);
    if (start === null || end === null) {
      message.warning('请输入有效起止坐标（支持 bp / kb / Mb，例如 9.2Mb 到 11.5Mb）');
      return;
    }
    const lo = Math.min(start, end);
    const hi = Math.max(start, end);
    if (hi - lo < 100) {
      message.warning('区间跨度需至少 100 bp');
      return;
    }
    dispatch({
      type: 'JUMP_TO_LOCUS',
      chrom: model.selectedChrom || allChroms[0] || '',
      start: lo,
      end: hi,
      selectRange: true,
    });
  };

  const handleApplySiteSelection = () => {
    const pos = parseBpExpression(model.siteInput);
    if (pos === null) {
      message.warning('请输入有效位点坐标（支持 bp / kb / Mb，例如 10.38Mb 或 10380000）');
      return;
    }
    dispatch({
      type: 'JUMP_TO_SITE',
      chrom: model.selectedChrom || allChroms[0] || '',
      pos,
      flankKb: model.flankKb,
      label: `位点 ${fmtBp(pos)}`,
    });
  };

  // 跨轨道基因/特征快速索引（用于下拉直达定位）
  const quickFeatureOptions = useMemo(() => {
    const opts: Array<{ value: string; label: string; feature: GenomeFeature; trackName: string }> = [];
    for (const track of model.tracks) {
      if (track.trackKind === 'signal') continue;
      for (const f of track.result.features) {
        if (opts.length >= 400) break;
        const val = `${track.id}::${f.id}::${f.chrom}:${f.start}-${f.end}`;
        opts.push({
          value: val,
          label: `${f.name} · ${f.chrom}:${fmtBp(f.start)}-${fmtBp(f.end)} [${track.format.toUpperCase()}]`,
          feature: f,
          trackName: track.name,
        });
      }
    }
    return opts;
  }, [model.tracks]);

  const handleQuickFeatureSelect = (val: string) => {
    const hit = quickFeatureOptions.find((o) => o.value === val);
    if (!hit) return;
    const f = hit.feature;
    const mid = Math.round((f.start + f.end) / 2);
    dispatch({
      type: 'JUMP_TO_SITE',
      chrom: f.chrom,
      pos: mid,
      flankKb: Math.max(50, Math.round((f.end - f.start) / 1000) * 4, model.flankKb),
      label: f.name,
    });
    dispatch({ type: 'SELECT_FEATURE', feature: f });
  };

  // 当前染色体视口内的数据切片
  const chromWindows = useMemo(() => {
    if (!model.analysis || !model.selectedChrom) return [];
    return model.analysis.windows.filter(
      (w) => w.chrom === model.selectedChrom && w.end >= model.viewStart && w.start <= model.viewEnd,
    );
  }, [model.analysis, model.selectedChrom, model.viewStart, model.viewEnd]);

  const chromVariants = useMemo(() => {
    if (!model.analysis || !model.selectedChrom) return [];
    return model.analysis.variants.filter(
      (v) => v.chrom === model.selectedChrom && v.pos >= model.viewStart && v.pos <= model.viewEnd,
    );
  }, [model.analysis, model.selectedChrom, model.viewStart, model.viewEnd]);

  const totalAnnotationFeatures = useMemo(
    () => model.tracks.reduce((acc, t) => acc + t.result.totalMatched, 0),
    [model.tracks],
  );

  // 选区内的变异与跨轨道注释特征统计
  const selectedRangeSummary = useMemo(() => {
    if (!model.selectedRange) return null;
    const { chrom, start, end } = model.selectedRange;
    const variants = (model.analysis?.variants || []).filter(
      (v) => v.chrom === chrom && v.pos >= start && v.pos <= end,
    );
    const features: Array<{ track: TrackLayer; feature: GenomeFeature }> = [];
    for (const track of model.tracks) {
      if (!track.visible) continue;
      for (const f of track.result.features) {
        if (f.chrom === chrom && f.end >= start && f.start <= end) {
          features.push({ track, feature: f });
        }
      }
    }
    return {
      chrom,
      start,
      end,
      span: Math.max(0, end - start),
      variants,
      features,
    };
  }, [model.selectedRange, model.analysis, model.tracks]);

  const filteredTableVariants = useMemo(() => {
    const base = model.analysis?.variants || [];
    const q = model.variantSearch.trim().toLowerCase();
    return base.filter((v) => {
      if (model.selectedRange) {
        if (
          v.chrom !== model.selectedRange.chrom ||
          v.pos < model.selectedRange.start ||
          v.pos > model.selectedRange.end
        ) {
          return false;
        }
      }
      if (model.impactFilter !== 'ALL' && v.impact !== model.impactFilter) return false;
      if (q) {
        const hay = `${v.chrom} ${v.pos} ${v.gene} ${v.effect} ${v.hgvs}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [model.analysis, model.impactFilter, model.variantSearch, model.selectedRange]);

  // SVG 坐标系参数
  const svgW = 960;
  const padL = 112;
  const padR = 24;
  const plotW = svgW - padL - padR;
  const hasAnalysis = Boolean(model.analysis);
  const snpH = hasAnalysis ? 228 : 24;
  const rulerY = snpH + 30;

  const twoSided = Boolean(model.analysis?.twoSided);
  const yMin = twoSided ? -1 : 0;
  const yMax = 1;
  const span = Math.max(1, model.viewEnd - model.viewStart);
  const xOf = useCallback(
    (pos: number) => padL + ((pos - model.viewStart) / span) * plotW,
    [model.viewStart, span, plotW],
  );
  const bpOf = useCallback(
    (x: number) => {
      const clamped = Math.max(padL, Math.min(padL + plotW, x));
      return Math.round(model.viewStart + ((clamped - padL) / plotW) * span);
    },
    [model.viewStart, span, plotW],
  );
  const yOf = useCallback(
    (val: number) => 28 + ((yMax - val) / (yMax - yMin)) * (snpH - 38),
    [yMax, yMin, snpH],
  );

  // 多轨道动态垂直排布（信号轨道 + 像素感知零重叠特征泳道）
  const { trackBands, svgH } = useMemo(() => {
    const visibleTracks = model.tracks.filter((t) => t.visible);
    const bands: TrackBandLayout[] = [];
    let cursorY = rulerY + 14;

    visibleTracks.forEach((track, idx) => {
      const color = track.color || (idx === 0 ? primary : TRACK_PALETTE[idx % TRACK_PALETTE.length]);
      const inView = track.result.features.filter(
        (f) => f.chrom === model.selectedChrom && f.end >= model.viewStart && f.start <= model.viewEnd,
      );

      if (track.trackKind === 'signal') {
        let minVal = track.result.signalStats?.min ?? 0;
        let maxVal = track.result.signalStats?.max ?? 1;
        for (const f of inView) {
          const s = typeof f.score === 'number' ? f.score : 0;
          if (s < minVal) minVal = s;
          if (s > maxVal) maxVal = s;
        }
        if (maxVal === minVal) maxVal = minVal + 1;
        const height = 74;
        bands.push({
          kind: 'signal',
          track,
          color,
          topY: cursorY,
          height,
          items: inView,
          minVal,
          maxVal,
        });
        cursorY += height + 10;
      } else {
        const laneRightPx: number[] = [];
        const sorted = [...inView].sort((a, b) => a.start - b.start);
        const packed: PackedFeatureItem[] = sorted.map((f) => {
          const gx1 = Math.max(padL, xOf(f.start));
          const gx2 = Math.min(padL + plotW, xOf(f.end));
          const strandSuffix = f.strand && f.strand !== '.' ? ` (${f.strand})` : '';
          const label = `${f.name}${strandSuffix}`;
          const estLabelW = label.length * 6.4 + 14;
          const rightEdge = Math.max(gx2 + 8, gx1 + estLabelW);
          let lane = laneRightPx.findIndex((r) => gx1 > r + 8);
          if (lane === -1) {
            lane = laneRightPx.length;
            laneRightPx.push(rightEdge);
          } else {
            laneRightPx[lane] = rightEdge;
          }
          return { feature: f, gx1, gx2, lane, label };
        });
        const laneCount = Math.max(1, packed.reduce((m, item) => Math.max(m, item.lane + 1), 1));
        const height = Math.max(52, laneCount * 30 + 20);
        bands.push({
          kind: 'feature',
          track,
          color,
          topY: cursorY,
          height,
          packed,
        });
        cursorY += height + 10;
      }
    });

    if (bands.length === 0) {
      cursorY += 56;
    }

    return { trackBands: bands, svgH: cursorY + 14 };
  }, [model.tracks, model.selectedChrom, model.viewStart, model.viewEnd, primary, rulerY, xOf, plotW]);

  const windowPath = useMemo(() => {
    if (!chromWindows.length) return '';
    return chromWindows
      .map((w, i) => `${i === 0 ? 'M' : 'L'} ${xOf(w.mid).toFixed(1)} ${yOf(w.meanIndex).toFixed(1)}`)
      .join(' ');
  }, [chromWindows, xOf, yOf]);

  const p95UpperPath = useMemo(() => {
    if (!chromWindows.length) return '';
    return chromWindows
      .map((w, i) => `${i === 0 ? 'M' : 'L'} ${xOf(w.mid).toFixed(1)} ${yOf(w.p95).toFixed(1)}`)
      .join(' ');
  }, [chromWindows, xOf, yOf]);

  const p99UpperPath = useMemo(() => {
    if (!chromWindows.length) return '';
    return chromWindows
      .map((w, i) => `${i === 0 ? 'M' : 'L'} ${xOf(w.mid).toFixed(1)} ${yOf(w.p99).toFixed(1)}`)
      .join(' ');
  }, [chromWindows, xOf, yOf]);

  // SVG 鼠标拖拽框选坐标范围
  const clientXToSvgX = (clientX: number): number | null => {
    const svg = svgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    if (!rect.width) return null;
    return ((clientX - rect.left) / rect.width) * svgW;
  };

  const handleSvgMouseDown = (e: React.MouseEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    // 点击具体特征元素时不触发框选
    const target = e.target as Element;
    if (target.closest('[data-feature-hit="true"]')) return;
    const sx = clientXToSvgX(e.clientX);
    if (sx === null || sx < padL || sx > padL + plotW) return;
    setDragBrush({ startX: sx, currentX: sx });
  };

  const handleSvgMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!dragBrush) return;
    const sx = clientXToSvgX(e.clientX);
    if (sx === null) return;
    const clamped = Math.max(padL, Math.min(padL + plotW, sx));
    setDragBrush((prev) => (prev ? { ...prev, currentX: clamped } : null));
  };

  const finalizeDragBrush = () => {
    if (!dragBrush) return;
    const dx = Math.abs(dragBrush.currentX - dragBrush.startX);
    if (dx >= 6 && model.selectedChrom) {
      const a = bpOf(Math.min(dragBrush.startX, dragBrush.currentX));
      const b = bpOf(Math.max(dragBrush.startX, dragBrush.currentX));
      if (b > a) {
        dispatch({
          type: 'SET_SELECTED_RANGE',
          range: { chrom: model.selectedChrom, start: a, end: b },
        });
      }
    }
    setDragBrush(null);
  };

  const handleExportSvg = () => {
    if (!svgRef.current) return;
    const xml = new XMLSerializer().serializeToString(svgRef.current);
    genomeBrowserGateway.downloadTextFile(
      `${model.selectedChrom || 'genome'}_snpindex.svg`,
      xml,
      'image/svg+xml;charset=utf-8',
    );
    message.success('已导出出版级矢量 SVG 图形');
  };

  const handleExportCsv = () => {
    const header = 'CHROM,POS,VARIANT,DEPTH,INDEX,P95,P99,IMPACT,GENE,EFFECT,HGVS';
    const rows = filteredTableVariants.map((v) =>
      [
        v.chrom,
        v.pos,
        v.variant,
        v.depth,
        twoSided ? v.delta : v.snpIndex,
        v.p95,
        v.p99,
        v.impact,
        `"${(v.gene || '').replace(/"/g, '""')}"`,
        `"${(v.effect || '').replace(/"/g, '""')}"`,
        `"${(v.hgvs || '').replace(/"/g, '""')}"`,
      ].join(','),
    );
    const suffix = model.selectedRange
      ? `${model.selectedRange.chrom}_${model.selectedRange.start}_${model.selectedRange.end}`
      : model.selectedChrom || 'variants';
    genomeBrowserGateway.downloadTextFile(
      `${suffix}_variants.csv`,
      [header, ...rows].join('\n'),
      'text/csv;charset=utf-8',
    );
  };

  const handleExportSelectedBed = () => {
    if (!selectedRangeSummary) return;
    const lines = [
      `track name="LabSpace_${selectedRangeSummary.chrom}_${selectedRangeSummary.start}_${selectedRangeSummary.end}"`,
      ...selectedRangeSummary.features.map(({ feature: f }) =>
        [f.chrom, Math.max(0, f.start - 1), f.end, f.name, f.score ?? 0, f.strand || '.'].join('\t'),
      ),
    ];
    genomeBrowserGateway.downloadTextFile(
      `${selectedRangeSummary.chrom}_${selectedRangeSummary.start}_${selectedRangeSummary.end}.bed`,
      lines.join('\n'),
      'text/tab-separated-values;charset=utf-8',
    );
    message.success(`已导出选区 BED6（${selectedRangeSummary.features.length} 条特征）`);
  };

  const handleAddBookmark = () => {
    if (!selectedRangeSummary) return;
    const label =
      model.pinnedSite?.label ||
      selectedRangeSummary.features[0]?.feature.name ||
      `${selectedRangeSummary.chrom}:${fmtBp(selectedRangeSummary.start)}-${fmtBp(selectedRangeSummary.end)}`;
    dispatch({
      type: 'ADD_BOOKMARK',
      bookmark: {
        id: `bm-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        label,
        chrom: selectedRangeSummary.chrom,
        start: selectedRangeSummary.start,
        end: selectedRangeSummary.end,
        pos: model.pinnedSite?.pos,
      },
    });
    message.success(`已收藏位点书签：${label}`);
  };

  const handleExportBookmarksBed = () => {
    if (!model.bookmarks.length) return;
    const lines = [
      'track name="LabSpace_Bookmarks" description="Bookmarked genomic loci"',
      ...model.bookmarks.map((b) => [b.chrom, Math.max(0, b.start - 1), b.end, b.label, 1000, '.'].join('\t')),
    ];
    genomeBrowserGateway.downloadTextFile(
      `labspace_bookmarks_${model.bookmarks.length}.bed`,
      lines.join('\n'),
      'text/tab-separated-values;charset=utf-8',
    );
    message.success(`已导出 ${model.bookmarks.length} 个收藏位点 BED`);
  };

  const activeChromLen = useMemo(
    () => (model.selectedChrom ? chromMaxLength(model, model.selectedChrom) : 1_000_000),
    [model],
  );

  const handleExportIgv = async () => {
    if (!model.analysis) return;
    try {
      await genomeBrowserGateway.downloadIgv(
        `${model.analysis.tool}_${model.selectedChrom || 'all'}`,
        model.analysis.tool,
        model.analysis.windows,
      );
      message.success('已导出 IGV / JBrowse 兼容 .igv 滑窗轨道');
    } catch (err) {
      message.error(err instanceof Error ? err.message : '导出失败');
    }
  };

  const handleSendToPlot = () => {
    if (!chromWindows.length) return;
    setPlotHandoff(genomeBrowserGateway.plotPayload(
      `${model.selectedChrom} ${twoSided ? 'Δ(SNP-index)' : 'SNP-index'} 滑窗曲线`,
      chromWindows.map((w) => ({
        position_mb: Number((w.mid / 1_000_000).toFixed(3)),
        mean_index: w.meanIndex,
        p95: w.p95,
        p99: w.p99,
      })),
    ));
  };

  const handleAskAgent = (forSelection = false) => {
    if (forSelection && selectedRangeSummary) {
      const featureNames = Array.from(new Set(selectedRangeSummary.features.map((x) => x.feature.name))).slice(0, 12);
      const highVars = selectedRangeSummary.variants
        .filter((v) => v.impact === 'HIGH' || v.impact === 'MODERATE')
        .slice(0, 8)
        .map((v) => `${v.gene}@${v.pos}(${v.impact}:${v.effect})`)
        .join('、');
      genomeBrowserGateway.handoffToAgent(
        `请帮我深度解读基因组选区 ${selectedRangeSummary.chrom}:${selectedRangeSummary.start.toLocaleString()}-${selectedRangeSummary.end.toLocaleString()}（跨度 ${fmtBp(selectedRangeSummary.span)}）：区内包含 ${selectedRangeSummary.variants.length} 个变异（高/中影响：${highVars || '无'}），以及注释特征 ${featureNames.join('、') || '无'}。请给出候选因果基因排序与湿实验验证策略。`,
      );
      return;
    }
    const cands = (model.analysis?.candidates || [])
      .slice(0, 5)
      .map(
        (c) =>
          `${c.id} (${c.chrom}:${fmtBp(c.start)}-${fmtBp(c.end)}, 峰值=${c.peakValue}, 显著性=${c.sigLevel}, 候选基因=${c.candidateGenes.join('/') || '无'})`,
      )
      .join('；');
    genomeBrowserGateway.handoffToAgent(
      `请帮我解读这份 ${model.analysis?.tool || 'QTL-seq'} 定位结果并给出候选基因功能验证方案：检测到候选区间 ${cands || '暂无显著峰'}。`,
    );
  };

  const rulerTicks = useMemo(() => {
    const count = 6;
    return Array.from({ length: count + 1 }, (_, i) => {
      const bp = Math.round(model.viewStart + (span * i) / count);
      return { bp, x: xOf(bp) };
    });
  }, [model.viewStart, span, xOf]);

  return (
    <PageShell
      embedded={embedded}
      title={
        <Space size={10} align="center">
          <GenomeBrowserIcon size={28} />
          <span>基因组与 SNP-index 浏览器</span>
        </Space>
      }
      extra={
        <Space wrap>
          {!embedded && <Button icon={<DatabaseOutlined />} onClick={() => onOpenReference ? onOpenReference() : navigate('/genome-browser?tab=reference')}>参考基因组</Button>}
          <Button type="primary" icon={<UploadOutlined/>} onClick={()=>setDataDrawer(true)}>载入数据 / 注释</Button>
          <Button icon={<BarChartOutlined />} onClick={handleSendToPlot} disabled={!chromWindows.length}>
            绘制滑窗曲线
          </Button>
          <Button icon={<RobotOutlined />} onClick={() => handleAskAgent(false)} disabled={!model.analysis}>
            AI 解读候选基因
          </Button>
        </Space>
      }
    >
      {model.error && <Alert type="error" showIcon title={model.error} style={{ marginBottom: 16 }} />}

      {/* 顶部统计 */}
      <Row gutter={[12, 12]} style={{ marginBottom: 16 }}>
        <Col xs={12} sm={6}>
          <Card size="small">
            <Statistic
              title="自动识别流程"
              value={(model.analysis?.tool || '-').toUpperCase()}
              prefix={<ExperimentOutlined />}
            />
          </Card>
        </Col>
        <Col xs={12} sm={6}>
          <Card size="small">
            <Statistic
              title="过滤后变异数"
              value={model.analysis?.filteredVariants ?? 0}
              suffix={`/ ${model.analysis?.totalRawVariants ?? 0}`}
            />
          </Card>
        </Col>
        <Col xs={12} sm={6}>
          <Card size="small">
            <Statistic
              title="显著候选 QTL 区间"
              value={model.analysis?.candidates.length ?? 0}
              styles={{ content: { color: (model.analysis?.candidates.length || 0) > 0 ? OKABE.vermilion : undefined } }}
            />
          </Card>
        </Col>
        <Col xs={12} sm={6}>
          <Card size="small">
            <Statistic
              title="已叠加注释轨道"
              value={model.tracks.length}
              suffix={`轨 / ${totalAnnotationFeatures} 特征`}
            />
          </Card>
        </Col>
      </Row>

      {/* 滑窗参数与导出栏 */}
      <Card size="small" style={{ marginBottom: 16 }}>
        <Flex wrap gap={16} align="center" justify="space-between">
          <Space wrap size={12}>
            <Space size={6}>
              <Text type="secondary">窗口(kb)</Text>
              <InputNumber
                size="small"
                min={50}
                max={20000}
                step={250}
                value={model.windowKb}
                onChange={(v) => dispatch({ type: 'SET_PARAM', key: 'windowKb', value: Number(v || 2000) })}
              />
            </Space>
            <Space size={6}>
              <Text type="secondary">步长(kb)</Text>
              <InputNumber
                size="small"
                min={10}
                max={5000}
                step={50}
                value={model.stepKb}
                onChange={(v) => dispatch({ type: 'SET_PARAM', key: 'stepKb', value: Number(v || 200) })}
              />
            </Space>
            <Space size={6}>
              <Text type="secondary">深度</Text>
              <InputNumber
                size="small"
                style={{ width: 68 }}
                min={0}
                max={1000}
                value={model.minDepth}
                onChange={(v) => dispatch({ type: 'SET_PARAM', key: 'minDepth', value: Number(v ?? 5) })}
              />
              <Text type="secondary">-</Text>
              <InputNumber
                size="small"
                style={{ width: 76 }}
                min={1}
                max={10000}
                value={model.maxDepth}
                onChange={(v) => dispatch({ type: 'SET_PARAM', key: 'maxDepth', value: Number(v ?? 500) })}
              />
            </Space>
            <Space size={6}>
              <Text type="secondary">含 INDEL</Text>
              <Switch
                size="small"
                aria-label="包含 INDEL"
                checked={model.includeIndels}
                onChange={(v) => dispatch({ type: 'SET_PARAM', key: 'includeIndels', value: v })}
              />
            </Space>
            <Button
              size="small"
              type="primary"
              icon={<ReloadOutlined />}
              loading={model.loading}
              onClick={() =>
                void runAnalysis(model.snpIndexText, model.trackText, {
                  windowKb: model.windowKb,
                  stepKb: model.stepKb,
                  minDepth: model.minDepth,
                  maxDepth: model.maxDepth,
                  includeIndels: model.includeIndels,
                })
              }
            >
              实时重算滑窗
            </Button>
          </Space>

          <Space wrap size={8}>
            <Button size="small" icon={<DownloadOutlined />} onClick={handleExportSvg}>
              矢量 SVG
            </Button>
            <Button size="small" icon={<DownloadOutlined />} onClick={handleExportCsv}>
              变异 CSV
            </Button>
            <Button size="small" icon={<DownloadOutlined />} onClick={() => void handleExportIgv()}>
              IGV 轨道
            </Button>
          </Space>
        </Flex>
      </Card>

      {/* 核心联动视口：染色体切换 + 位点/范围精准选择器 + 多轨道图层管理 + SVG 画布 */}
      <Card
        size="small"
        className="gb-card"
        style={{ marginBottom: 16 }}
        title={
          <Flex wrap gap={10} align="center">
            <Text strong>线性基因组多轨道视口</Text>
            {allChroms.length > 0 && (
              <Segmented
                size="small"
                value={model.selectedChrom}
                options={allChroms.map((c) => {
                  const st = model.analysis?.chromStats.find((x) => x.chrom === c);
                  return {
                    value: c,
                    label: st?.hasSig99 ? `${c} ★` : c,
                  };
                })}
                onChange={(c) => dispatch({ type: 'SELECT_CHROM', chrom: String(c) })}
              />
            )}
          </Flex>
        }
        extra={
          <Space wrap size={6}>
            <Input
              size="small"
              style={{ width: 210 }}
              value={model.locusInput}
              onChange={(e) => dispatch({ type: 'SET_LOCUS_INPUT', value: e.target.value })}
              onPressEnter={handleLocusJump}
              placeholder="Chr06:9.2Mb-11.5Mb 或 10.38Mb"
            />
            <Button size="small" onClick={handleLocusJump}>
              跳转
            </Button>
            <Tooltip title="向左平移">
              <Button size="small" aria-label="向左平移" icon={<ArrowLeftOutlined />} onClick={() => dispatch({ type: 'PAN', direction: -1 })} />
            </Tooltip>
            <Tooltip title="放大 2×">
              <Button size="small" aria-label="放大 2 倍" icon={<ZoomInOutlined />} onClick={() => dispatch({ type: 'ZOOM', factor: 0.5 })} />
            </Tooltip>
            <Tooltip title="缩小 2×">
              <Button size="small" aria-label="缩小 2 倍" icon={<ZoomOutOutlined />} onClick={() => dispatch({ type: 'ZOOM', factor: 2 })} />
            </Tooltip>
            <Tooltip title="向右平移">
              <Button size="small" aria-label="向右平移" icon={<ArrowRightOutlined />} onClick={() => dispatch({ type: 'PAN', direction: 1 })} />
            </Tooltip>
            <Button size="small" onClick={() => dispatch({ type: 'RESET_VIEWPORT' })}>
              全染色体
            </Button>
          </Space>
        }
      >
        {/* 按位点 / 按范围选择条 + 跨轨道特征直达 */}
        <Flex
          wrap
          gap={10}
          align="center"
          justify="space-between"
          style={{
            padding: '8px 12px',
            marginBottom: 10,
            borderRadius: 8,
            background: isDark ? 'rgba(255,255,255,0.03)' : 'rgba(15,23,42,0.025)',
            border: `1px solid ${isDark ? CHART_DARK.border : OKABE.grid}`,
          }}
        >
          <Space wrap size={8}>
            <Segmented
              size="small"
              value={model.selectionMode}
              options={[
                { value: 'range', label: '按范围选择' },
                { value: 'site', label: '按位点选择' },
              ]}
              onChange={(v) => dispatch({ type: 'SET_SELECTION_MODE', mode: v as 'range' | 'site' })}
            />
            {model.selectionMode === 'range' ? (
              <Space size={6} wrap>
                <Input
                  size="small"
                  style={{ width: 120 }}
                  value={model.rangeStartInput}
                  onChange={(e) => dispatch({ type: 'SET_RANGE_START_INPUT', value: e.target.value })}
                  onPressEnter={handleApplyRangeSelection}
                  placeholder="起点 (如 9.2Mb)"
                />
                <Text type="secondary">至</Text>
                <Input
                  size="small"
                  style={{ width: 120 }}
                  value={model.rangeEndInput}
                  onChange={(e) => dispatch({ type: 'SET_RANGE_END_INPUT', value: e.target.value })}
                  onPressEnter={handleApplyRangeSelection}
                  placeholder="终点 (如 11.5Mb)"
                />
                <Button size="small" type="primary" ghost icon={<AimOutlined />} onClick={handleApplyRangeSelection}>
                  选中并定位
                </Button>
              </Space>
            ) : (
              <Space size={6} wrap>
                <Input
                  size="small"
                  style={{ width: 140 }}
                  value={model.siteInput}
                  onChange={(e) => dispatch({ type: 'SET_SITE_INPUT', value: e.target.value })}
                  onPressEnter={handleApplySiteSelection}
                  placeholder="位点 (如 10.38Mb)"
                />
                <Select
                  aria-label="定位侧翼窗口"
                  size="small"
                  style={{ width: 100 }}
                  value={model.flankKb}
                  options={FLANK_OPTIONS}
                  onChange={(v) => dispatch({ type: 'SET_FLANK_KB', value: v })}
                />
                <Button size="small" type="primary" ghost icon={<AimOutlined />} onClick={handleApplySiteSelection}>
                  定位位点
                </Button>
              </Space>
            )}
          </Space>

          <Space wrap size={8}>
            <Select
              aria-label="跨轨道检索基因或标记"
              size="small"
              showSearch={{ optionFilterProp: 'label' }}
              allowClear
              style={{ width: 240 }}
              placeholder="跨轨道检索基因 / 峰值 / 标记..."
              options={quickFeatureOptions.map((o) => ({ value: o.value, label: o.label }))}
              onSelect={(v) => handleQuickFeatureSelect(String(v))}
            />
          </Space>
        </Flex>

        {/* 多轨道图层开关条 */}
        <Flex wrap gap={8} align="center" style={{ marginBottom: 10 }}>
          <Text type="secondary" style={{ fontSize: 12 }}>
            注释轨道 ({model.tracks.length})：
          </Text>
          {model.tracks.map((track, idx) => {
            const color = track.color || (idx === 0 ? primary : TRACK_PALETTE[idx % TRACK_PALETTE.length]);
            const cycleColor = () => {
              const curIdx = TRACK_PALETTE.indexOf(color);
              const nextColor = TRACK_PALETTE[(curIdx + 1) % TRACK_PALETTE.length];
              dispatch({ type: 'SET_TRACK_COLOR', id: track.id, color: nextColor });
            };
            return (
              <Tag
                key={track.id}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  padding: '2px 8px',
                  borderColor: track.visible ? color : undefined,
                  opacity: track.visible ? 1 : 0.55,
                  marginInlineEnd: 0,
                }}
              >
                <Tooltip title="点击切换轨道配色">
                  <span
                    role="button"
                    tabIndex={0}
                    aria-label={`切换 ${track.name} 轨道配色`}
                    onClick={cycleColor}
                    onKeyDown={(e) => e.key === 'Enter' && cycleColor()}
                    style={{
                      width: 10,
                      height: 10,
                      borderRadius: '50%',
                      background: color,
                      display: 'inline-block',
                      cursor: 'pointer',
                    }}
                  />
                </Tooltip>
                <span style={{ fontWeight: 500 }}>{truncateLabel(track.name, 22)}</span>
                <Text type="secondary" style={{ fontSize: 11 }}>
                  {track.format.toUpperCase()} · {track.result.totalMatched}
                </Text>
                {model.tracks.length > 1 && (
                  <>
                    <Tooltip title="上移轨道">
                      <Button
                        type="text"
                        size="small"
                        disabled={idx === 0}
                        style={{ width: 16, height: 18, padding: 0 }}
                        icon={<ArrowUpOutlined style={{ fontSize: 10 }} />}
                        onClick={() => dispatch({ type: 'MOVE_TRACK', id: track.id, direction: -1 })}
                      />
                    </Tooltip>
                    <Tooltip title="下移轨道">
                      <Button
                        type="text"
                        size="small"
                        disabled={idx === model.tracks.length - 1}
                        style={{ width: 16, height: 18, padding: 0 }}
                        icon={<ArrowDownOutlined style={{ fontSize: 10 }} />}
                        onClick={() => dispatch({ type: 'MOVE_TRACK', id: track.id, direction: 1 })}
                      />
                    </Tooltip>
                  </>
                )}
                <Tooltip title={track.visible ? '隐藏该轨道' : '显示该轨道'}>
                  <Button
                    type="text"
                    size="small"
                    aria-label={track.visible ? `隐藏 ${track.name} 轨道` : `显示 ${track.name} 轨道`}
                    style={{ width: 18, height: 18, padding: 0 }}
                    icon={track.visible ? <EyeOutlined /> : <EyeInvisibleOutlined />}
                    onClick={() => dispatch({ type: 'TOGGLE_TRACK', id: track.id })}
                  />
                </Tooltip>
                <Tooltip title="移除该轨道">
                  <Button
                    type="text"
                    size="small"
                    aria-label={`移除 ${track.name} 轨道`}
                    style={{ width: 18, height: 18, padding: 0 }}
                    icon={<CloseOutlined />}
                    onClick={() => dispatch({ type: 'REMOVE_TRACK', id: track.id })}
                  />
                </Tooltip>
              </Tag>
            );
          })}
          <Upload accept={ANNOTATION_ACCEPT} showUploadList={false} beforeUpload={handleUploadTrack}>
            <Button
              size="small"
              type="dashed"
              icon={<PlusOutlined />}
              title="支持 GFF3 / GTF / BED / Peak / VCF / bedGraph / WIG / GenBank / TSV，可 .gz 压缩；可多次叠加"
            >
              上传注释文件
            </Button>
          </Upload>
        </Flex>

        {/* 选区 / 锚定位点联动工具条 */}
        {(selectedRangeSummary || model.pinnedSite) && (
          <Flex
            wrap
            gap={10}
            align="center"
            justify="space-between"
            style={{
              padding: '6px 12px',
              marginBottom: 10,
              borderRadius: 6,
              background: isDark ? 'rgba(59,130,246,0.12)' : 'rgba(43,92,230,0.06)',
              border: `1px solid ${primary}44`,
            }}
          >
            <Space wrap size={10}>
              {model.pinnedSite && (
                <Tag color="volcano" style={{ marginInlineEnd: 0 }}>
                  锚定位点：{model.pinnedSite.chrom}:{model.pinnedSite.pos.toLocaleString()}
                  {model.pinnedSite.label ? ` (${model.pinnedSite.label})` : ''}
                </Tag>
              )}
              {selectedRangeSummary && (
                <>
                  <Text strong style={{ fontSize: 12 }}>
                    已选区间：{selectedRangeSummary.chrom}:{selectedRangeSummary.start.toLocaleString()}-
                    {selectedRangeSummary.end.toLocaleString()}（{fmtBp(selectedRangeSummary.span)}）
                  </Text>
                  <Tag color="blue" style={{ marginInlineEnd: 0 }}>
                    变异 {selectedRangeSummary.variants.length}
                  </Tag>
                  <Tag color="cyan" style={{ marginInlineEnd: 0 }}>
                    注释特征 {selectedRangeSummary.features.length}
                  </Tag>
                </>
              )}
            </Space>
            <Space wrap size={6}>
              {selectedRangeSummary && (
                <>
                  <Button
                    size="small"
                    icon={<ZoomInOutlined />}
                    onClick={() => dispatch({ type: 'ZOOM_TO_SELECTED_RANGE' })}
                  >
                    缩放至选区
                  </Button>
                  <Button
                    size="small"
                    icon={<CodeOutlined />}
                    onClick={() =>
                      void handleExtractSequence(
                        selectedRangeSummary.chrom,
                        selectedRangeSummary.start,
                        selectedRangeSummary.end,
                        false,
                      )
                    }
                  >
                    提取 DNA
                  </Button>
                  <Button size="small" icon={<StarOutlined />} onClick={handleAddBookmark}>
                    收藏选区
                  </Button>
                  <Button size="small" icon={<DownloadOutlined />} onClick={handleExportSelectedBed}>
                    导出选区 BED
                  </Button>
                  <Button size="small" icon={<DownloadOutlined />} onClick={handleExportCsv}>
                    导出选区变异
                  </Button>
                  <Button size="small" type="primary" icon={<RobotOutlined />} onClick={() => handleAskAgent(true)}>
                    AI 解读选区
                  </Button>
                </>
              )}
              <Button
                size="small"
                icon={<ClearOutlined />}
                onClick={() => dispatch({ type: 'CLEAR_PIN_AND_SELECTION' })}
              >
                清除选区
              </Button>
            </Space>
          </Flex>
        )}

        {/* 收藏位点 / 候选区间书签栏 */}
        {model.bookmarks.length > 0 && (
          <Flex wrap gap={6} align="center" style={{ marginBottom: 10 }}>
            <Text type="secondary" style={{ fontSize: 12 }}>
              <StarOutlined /> 收藏位点 ({model.bookmarks.length})：
            </Text>
            {model.bookmarks.map((bm) => (
              <Tag
                key={bm.id}
                color="geekblue"
                closable
                onClose={(e) => {
                  e.preventDefault();
                  dispatch({ type: 'REMOVE_BOOKMARK', id: bm.id });
                }}
                onClick={() =>
                  bm.pos !== undefined
                    ? dispatch({
                        type: 'JUMP_TO_SITE',
                        chrom: bm.chrom,
                        pos: bm.pos,
                        flankKb: Math.max(50, Math.round((bm.end - bm.start) / 2000)),
                        label: bm.label,
                      })
                    : dispatch({
                        type: 'JUMP_TO_LOCUS',
                        chrom: bm.chrom,
                        start: bm.start,
                        end: bm.end,
                        selectRange: true,
                      })
                }
                style={{ cursor: 'pointer', marginInlineEnd: 0 }}
              >
                {bm.label} ({bm.chrom}:{fmtBp(bm.start)}-{fmtBp(bm.end)})
              </Tag>
            ))}
            <Button size="small" type="link" style={{ padding: '0 4px' }} onClick={handleExportBookmarksBed}>
              导出书签 BED
            </Button>
          </Flex>
        )}

        {!model.analysis && model.tracks.length === 0 ? (
          <Empty
            image={<GenomeBrowserCoverSvg height={140} />}
            styles={{ image: { height: 148 } }}
            description="正在加载基因组数据，或请上传 SNP-index TSV 与任意格式注释轨道文件"
          />
        ) : (
          <div style={{ overflowX: 'auto', userSelect: 'none' }}>
            {/* 染色体全景缩略导航条（Ideogram Overview）：点击任意位置快速居中跳转 */}
            {model.selectedChrom && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  marginBottom: 8,
                  padding: '4px 8px',
                  borderRadius: 6,
                  background: isDark ? 'rgba(255,255,255,0.03)' : 'rgba(15,23,42,0.025)',
                }}
              >
                <Text type="secondary" style={{ fontSize: 11, whiteSpace: 'nowrap' }}>
                  {model.selectedChrom} 全景 ({fmtBp(activeChromLen)})
                </Text>
                <svg
                  viewBox="0 0 800 18"
                  width="100%"
                  height={18}
                  style={{ display: 'block', cursor: 'pointer', flex: 1 }}
                  onClick={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    if (!rect.width) return;
                    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                    dispatch({ type: 'CENTER_VIEWPORT_AT', pos: Math.round(ratio * activeChromLen) });
                  }}
                >
                  <rect x={0} y={5} width={800} height={8} rx={4} fill={isDark ? CHART_DARK.border : CHART_LIGHT.border} />
                  {/* 候选 QTL 标记 */}
                  {(model.analysis?.candidates || [])
                    .filter((c) => c.chrom === model.selectedChrom)
                    .map((c) => {
                      const cx1 = (c.start / activeChromLen) * 800;
                      const cw = Math.max(4, ((c.end - c.start) / activeChromLen) * 800);
                      return (
                        <rect key={c.id} x={cx1} y={4} width={cw} height={10} rx={2} fill={OKABE.vermilion} opacity={0.75} />
                      );
                    })}
                  {/* 收藏书签标记 */}
                  {model.bookmarks
                    .filter((b) => b.chrom === model.selectedChrom)
                    .map((b) => {
                      const bx = ((b.start + b.end) / 2 / activeChromLen) * 800;
                      return <circle key={b.id} cx={bx} cy={9} r={3.5} fill={OKABE.teal} />;
                    })}
                  {/* 当前视口窗口框 */}
                  <rect
                    x={(model.viewStart / activeChromLen) * 800}
                    y={1}
                    width={Math.max(8, ((model.viewEnd - model.viewStart) / activeChromLen) * 800)}
                    height={16}
                    rx={3}
                    fill={primary}
                    fillOpacity={0.22}
                    stroke={primary}
                    strokeWidth={1.6}
                  />
                </svg>
                <Text type="secondary" style={{ fontSize: 11, whiteSpace: 'nowrap' }}>
                  当前视口：{fmtBp(model.viewEnd - model.viewStart)}
                </Text>
              </div>
            )}
            <svg
              ref={svgRef}
              viewBox={`0 0 ${svgW} ${svgH}`}
              width="100%"
              onMouseDown={handleSvgMouseDown}
              onMouseMove={handleSvgMouseMove}
              onMouseUp={finalizeDragBrush}
              onMouseLeave={finalizeDragBrush}
              style={{
                minWidth: 720,
                display: 'block',
                background: isDark ? CHART_DARK.surface : CHART_LIGHT.surface,
                borderRadius: 6,
                cursor: dragBrush ? 'col-resize' : 'crosshair',
              }}
            >
              {/* 已选区间高亮带（贯穿 SNP-index 与所有多轨道） */}
              {model.selectedRange && model.selectedRange.chrom === model.selectedChrom && (() => {
                const sx1 = Math.max(padL, xOf(model.selectedRange.start));
                const sx2 = Math.min(padL + plotW, xOf(model.selectedRange.end));
                if (sx2 <= sx1) return null;
                return (
                  <g>
                    <rect
                      x={sx1}
                      y={16}
                      width={sx2 - sx1}
                      height={svgH - 26}
                      fill={primary}
                      opacity={isDark ? 0.16 : 0.1}
                    />
                    <line x1={sx1} x2={sx1} y1={16} y2={svgH - 10} stroke={primary} strokeWidth={1.2} strokeDasharray="4 3" />
                    <line x1={sx2} x2={sx2} y1={16} y2={svgH - 10} stroke={primary} strokeWidth={1.2} strokeDasharray="4 3" />
                  </g>
                );
              })()}

              {/* 实时鼠标拖拽框选预览带 */}
              {dragBrush && (() => {
                const bx1 = Math.min(dragBrush.startX, dragBrush.currentX);
                const bw = Math.abs(dragBrush.currentX - dragBrush.startX);
                return (
                  <rect
                    x={bx1}
                    y={16}
                    width={Math.max(1, bw)}
                    height={svgH - 26}
                    fill={primary}
                    opacity={0.22}
                    stroke={primary}
                    strokeWidth={1.2}
                  />
                );
              })()}

              {/* SNP-index 主轨道（仅在加载了 SNP-index 数据时渲染） */}
              {model.analysis && (
                <g>
                  {/* 候选 QTL 高亮背景带 */}
                  {model.analysis.candidates
                    .filter((c) => c.chrom === model.selectedChrom && c.end >= model.viewStart && c.start <= model.viewEnd)
                    .map((c) => {
                      const x1 = Math.max(padL, xOf(c.start));
                      const x2 = Math.min(padL + plotW, xOf(c.end));
                      return (
                        <rect
                          key={c.id}
                          x={x1}
                          y={16}
                          width={Math.max(2, x2 - x1)}
                          height={snpH - 20}
                          fill={OKABE.vermilion}
                          opacity={0.09}
                        />
                      );
                    })}

                  {/* 水平网格与 Y 轴刻度 */}
                  {(twoSided ? [-1, -0.5, 0, 0.5, 1] : [0, 0.25, 0.5, 0.75, 1]).map((tick) => {
                    const y = yOf(tick);
                    return (
                      <g key={tick}>
                        <line
                          x1={padL}
                          x2={padL + plotW}
                          y1={y}
                          y2={y}
                          stroke={tick === 0 ? (isDark ? CHART_DARK.tick : CHART_LIGHT.tick) : isDark ? CHART_DARK.border : OKABE.grid}
                          strokeDasharray={tick === 0 ? undefined : '3 3'}
                        />
                        <text x={padL - 8} y={y + 4} textAnchor="end" fontSize={11} fill={isDark ? CHART_DARK.muted : OKABE.muted}>
                          {tick.toFixed(twoSided ? 1 : 2)}
                        </text>
                      </g>
                    );
                  })}

                  {/* Y 轴标题 */}
                  <text
                    x={18}
                    y={snpH / 2}
                    textAnchor="middle"
                    fontSize={11}
                    fill={isDark ? CHART_DARK.text : OKABE.ink}
                    transform={`rotate(-90 18 ${snpH / 2})`}
                  >
                    {twoSided ? 'Δ(SNP-index)' : 'SNP-index'}
                  </text>

                  {/* 变异散点 */}
                  {chromVariants.map((v, idx) => {
                    const cx = xOf(v.pos);
                    const cy = yOf(twoSided ? v.delta : v.snpIndex);
                    if (v.impact === 'HIGH') {
                      return (
                        <g key={`h-${idx}`}>
                          <line x1={cx - 4} y1={cy - 4} x2={cx + 4} y2={cy + 4} stroke={OKABE.vermilion} strokeWidth={2} />
                          <line x1={cx + 4} y1={cy - 4} x2={cx - 4} y2={cy + 4} stroke={OKABE.vermilion} strokeWidth={2} />
                          <title>{`${v.gene} ${v.effect} (${v.hgvs}) @ ${v.chrom}:${v.pos}`}</title>
                        </g>
                      );
                    }
                    if (v.impact === 'MODERATE') {
                      return (
                        <g key={`m-${idx}`}>
                          <line x1={cx - 3.5} y1={cy} x2={cx + 3.5} y2={cy} stroke={OKABE.orange} strokeWidth={1.8} />
                          <line x1={cx} y1={cy - 3.5} x2={cx} y2={cy + 3.5} stroke={OKABE.orange} strokeWidth={1.8} />
                          <title>{`${v.gene} ${v.effect} (${v.hgvs}) @ ${v.chrom}:${v.pos}`}</title>
                        </g>
                      );
                    }
                    return (
                      <circle
                        key={`s-${idx}`}
                        cx={cx}
                        cy={cy}
                        r={2.2}
                        fill={OKABE.sky}
                        opacity={0.55}
                      />
                    );
                  })}

                  {/* p95 / p99 置信阈值线 */}
                  {p95UpperPath && (
                    <path d={p95UpperPath} fill="none" stroke={OKABE.orange} strokeWidth={1.4} strokeDasharray="5 3" />
                  )}
                  {p99UpperPath && (
                    <path d={p99UpperPath} fill="none" stroke={OKABE.vermilion} strokeWidth={1.4} strokeDasharray="3 3" />
                  )}

                  {/* O(N+W) 滑窗平滑曲线 */}
                  {windowPath && <path d={windowPath} fill="none" stroke={primary} strokeWidth={2.4} />}

                  {/* 右上角图例 */}
                  <g fontSize={10} fill={isDark ? CHART_DARK.muted : OKABE.muted}>
                    <line x1={svgW - 355} x2={svgW - 337} y1={13} y2={13} stroke={primary} strokeWidth={2.4} />
                    <text x={svgW - 332} y={16}>滑窗均值</text>
                    <line x1={svgW - 275} x2={svgW - 257} y1={13} y2={13} stroke={OKABE.orange} strokeWidth={1.5} strokeDasharray="4 2" />
                    <text x={svgW - 252} y={16}>p95</text>
                    <line x1={svgW - 220} x2={svgW - 202} y1={13} y2={13} stroke={OKABE.vermilion} strokeWidth={1.5} strokeDasharray="3 2" />
                    <text x={svgW - 197} y={16}>p99</text>
                    <text x={svgW - 165} y={16} fill={OKABE.vermilion} fontWeight={700}>× HIGH</text>
                    <text x={svgW - 108} y={16} fill={OKABE.orange} fontWeight={700}>+ MODERATE</text>
                  </g>
                </g>
              )}

              {/* JBrowse 风格像素对齐坐标标尺 */}
              <line x1={padL} x2={padL + plotW} y1={rulerY} y2={rulerY} stroke={isDark ? CHART_DARK.muted : OKABE.ink} strokeWidth={1.2} />
              {rulerTicks.map((t, idx) => (
                <g key={idx}>
                  <line x1={t.x} x2={t.x} y1={rulerY - 4} y2={rulerY + 5} stroke={isDark ? CHART_DARK.muted : OKABE.ink} />
                  <text x={t.x} y={rulerY - 8} textAnchor="middle" fontSize={10} fill={isDark ? CHART_DARK.muted : OKABE.muted}>
                    {fmtBp(t.bp)}
                  </text>
                </g>
              ))}

              {/* 多注释轨道叠层渲染（信号轨道 + 特征泳道轨道） */}
              {trackBands.length === 0 ? (
                <text x={padL + 12} y={rulerY + 34} fontSize={11} fill={isDark ? CHART_DARK.muted : OKABE.muted}>
                  当前无可见注释轨道，点击上方“叠加注释轨道”可上传 GFF3 / GTF / BED / narrowPeak / VCF / bedGraph / WIG / GenBank / TSV(.gz)
                </text>
              ) : (
                trackBands.map((band, bIdx) => (
                  <g key={band.track.id}>
                    {bIdx > 0 && (
                      <line
                        x1={padL}
                        x2={padL + plotW}
                        y1={band.topY - 5}
                        y2={band.topY - 5}
                        stroke={isDark ? CHART_DARK.border : OKABE.grid}
                        strokeDasharray="2 3"
                      />
                    )}
                    <text
                      x={padL - 8}
                      y={band.topY + 14}
                      textAnchor="end"
                      fontSize={10.5}
                      fontWeight={600}
                      fill={isDark ? CHART_DARK.text : OKABE.ink}
                    >
                      {truncateLabel(band.track.name, 10)}
                    </text>
                    <text
                      x={padL - 8}
                      y={band.topY + 26}
                      textAnchor="end"
                      fontSize={9.5}
                      fill={isDark ? CHART_DARK.muted : OKABE.muted}
                    >
                      {band.track.format.toUpperCase()}
                    </text>

                    {band.kind === 'signal' ? (
                      <g>
                        {/* 信号基线与最大/最小刻度 */}
                        <line
                          x1={padL}
                          x2={padL + plotW}
                          y1={band.topY + band.height - 12}
                          y2={band.topY + band.height - 12}
                          stroke={isDark ? CHART_DARK.borderStrong : CHART_LIGHT.borderStrong}
                        />
                        <text x={padL - 8} y={band.topY + 40} textAnchor="end" fontSize={9} fill={isDark ? CHART_DARK.muted : OKABE.muted}>
                          {band.maxVal.toFixed(1)}
                        </text>
                        <text x={padL - 8} y={band.topY + band.height - 10} textAnchor="end" fontSize={9} fill={isDark ? CHART_DARK.muted : OKABE.muted}>
                          {band.minVal.toFixed(1)}
                        </text>
                        {band.items.length === 0 ? (
                          <text x={padL + 12} y={band.topY + 34} fontSize={11} fill={isDark ? CHART_DARK.muted : OKABE.muted}>
                            当前视口区间无信号数据点
                          </text>
                        ) : (
                          band.items.map((item) => {
                            const x1 = Math.max(padL, xOf(item.start));
                            const x2 = Math.min(padL + plotW, xOf(item.end));
                            const val = typeof item.score === 'number' ? item.score : 0;
                            const norm = (val - band.minVal) / Math.max(1e-9, band.maxVal - band.minVal);
                            const barH = Math.max(2, norm * (band.height - 20));
                            const barY = band.topY + band.height - 12 - barH;
                            return (
                              <rect
                                key={item.id}
                                data-feature-hit="true"
                                x={x1}
                                y={barY}
                                width={Math.max(2, x2 - x1)}
                                height={barH}
                                fill={band.color}
                                opacity={0.78}
                                style={{ cursor: 'pointer' }}
                                onClick={() => dispatch({ type: 'SELECT_FEATURE', feature: item })}
                              >
                                <title>{`${band.track.name} ${item.chrom}:${item.start}-${item.end} 信号值=${val}`}</title>
                              </rect>
                            );
                          })
                        )}
                      </g>
                    ) : band.packed.length === 0 ? (
                      <text x={padL + 12} y={band.topY + 22} fontSize={11} fill={isDark ? CHART_DARK.muted : OKABE.muted}>
                        当前视口区间无该轨道注释特征
                      </text>
                    ) : (
                      band.packed.map(({ feature: f, gx1, gx2, lane, label }) => {
                        const yBase = band.topY + 4 + lane * 30;
                        const color = f.strand === '-' ? OKABE.teal : band.color;
                        const blocks = f.cds.length ? f.cds : f.exons.length ? f.exons : [[f.start, f.end]];
                        return (
                          <g
                            key={`${band.track.id}-${f.id}`}
                            data-feature-hit="true"
                            style={{ cursor: 'pointer' }}
                            onClick={() => dispatch({ type: 'SELECT_FEATURE', feature: f })}
                          >
                            <line
                              x1={gx1}
                              x2={Math.max(gx1 + 2, gx2)}
                              y1={yBase + 6}
                              y2={yBase + 6}
                              stroke={color}
                              strokeWidth={1.6}
                            />
                            {blocks.map(([bs, be], bi) => {
                              const bx1 = Math.max(padL, xOf(bs));
                              const bx2 = Math.min(padL + plotW, xOf(be));
                              return (
                                <rect
                                  key={bi}
                                  x={bx1}
                                  y={yBase + 1}
                                  width={Math.max(3, bx2 - bx1)}
                                  height={10}
                                  rx={2}
                                  fill={color}
                                />
                              );
                            })}
                            <text x={gx1} y={yBase + 23} fontSize={10} fill={isDark ? CHART_DARK.text : OKABE.ink}>
                              {label}
                            </text>
                            <title>{`${f.name} [${f.chrom}:${f.start}-${f.end}] ${f.product || ''}`}</title>
                          </g>
                        );
                      })
                    )}
                  </g>
                ))
              )}

              {/* 锚定位点垂直准星线（置顶显示） */}
              {model.pinnedSite &&
                model.pinnedSite.chrom === model.selectedChrom &&
                model.pinnedSite.pos >= model.viewStart &&
                model.pinnedSite.pos <= model.viewEnd && (() => {
                  const px = xOf(model.pinnedSite.pos);
                  return (
                    <g>
                      <line
                        x1={px}
                        x2={px}
                        y1={14}
                        y2={svgH - 8}
                        stroke={OKABE.vermilion}
                        strokeWidth={1.6}
                        strokeDasharray="4 2"
                      />
                      <circle cx={px} cy={rulerY} r={4} fill={OKABE.vermilion} />
                      <text
                        x={Math.min(padL + plotW - 4, px + 6)}
                        y={24}
                        fontSize={10}
                        fontWeight={600}
                        fill={OKABE.vermilion}
                      >
                        {model.pinnedSite.label || fmtBp(model.pinnedSite.pos)}
                      </text>
                    </g>
                  );
                })()}
            </svg>
          </div>
        )}
      </Card>

      {/* 候选 QTL 区间与注释变异联动表 */}
      <Row gutter={[16, 16]}>
        <Col xs={24} lg={10}>
          <Card size="small" title="候选 QTL / 因果区间（点击直达并选中范围）">
            <Table<CandidateRegion>
              size="small"
              rowKey="id"
              scroll={{ x: 520 }}
              pagination={{ pageSize: 5 }}
              dataSource={model.analysis?.candidates || []}
              columns={[
                {
                  title: '区间',
                  key: 'locus',
                  render: (_, r) => (
                    <Button
                      type="link"
                      size="small"
                      style={{ padding: 0 }}
                      onClick={() =>
                        dispatch({
                          type: 'JUMP_TO_LOCUS',
                          chrom: r.chrom,
                          start: Math.max(0, r.start - 500_000),
                          end: r.end + 500_000,
                          selectRange: true,
                        })
                      }
                    >
                      {r.chrom}:{fmtBp(r.start)}-{fmtBp(r.end)}
                    </Button>
                  ),
                },
                {
                  title: '峰值',
                  dataIndex: 'peakValue',
                  width: 78,
                  render: (v: number, r) => (
                    <Tag color={r.sigLevel === 'p99' ? 'red' : 'orange'}>{v.toFixed(3)}</Tag>
                  ),
                },
                {
                  title: '高影响/候选基因',
                  key: 'genes',
                  render: (_, r) =>
                    r.candidateGenes.length ? (
                      <Space wrap size={4}>
                        {r.candidateGenes.slice(0, 3).map((g) => (
                          <Tag key={g} color="blue">
                            {g}
                          </Tag>
                        ))}
                      </Space>
                    ) : (
                      <Text type="secondary">—</Text>
                    ),
                },
              ]}
            />
          </Card>
        </Col>

        <Col xs={24} lg={14}>
          <Card
            size="small"
            className="gb-card"
            title={
              <Space size={8}>
                <span>注释变异位点表</span>
                {model.selectedRange && (
                  <Tag color="blue" style={{ marginInlineEnd: 0 }}>
                    已按选区过滤
                  </Tag>
                )}
              </Space>
            }
            extra={
              <Space size={8} wrap>
                <Segmented
                  size="small"
                  value={model.impactFilter}
                  options={[
                    { value: 'ALL', label: '全部' },
                    { value: 'HIGH', label: 'HIGH' },
                    { value: 'MODERATE', label: 'MODERATE' },
                  ]}
                  onChange={(v) =>
                    dispatch({ type: 'SET_IMPACT_FILTER', value: v as 'ALL' | 'HIGH' | 'MODERATE' })
                  }
                />
                <Input
                  size="small"
                  allowClear
                  style={{ width: 180 }}
                  prefix={<SearchOutlined />}
                  placeholder="搜索基因 / HGVS / 效应"
                  value={model.variantSearch}
                  onChange={(e) => dispatch({ type: 'SET_VARIANT_SEARCH', value: e.target.value })}
                />
              </Space>
            }
          >
            <Table<SnpVariant>
              size="small"
              rowKey={(r) => `${r.chrom}:${r.pos}:${r.gene}`}
              scroll={{ x: 560 }}
              pagination={{ pageSize: 6 }}
              dataSource={filteredTableVariants}
              columns={[
                {
                  title: '位点（点击锚定）',
                  key: 'pos',
                  render: (_, r) => (
                    <Button
                      type="link"
                      size="small"
                      style={{ padding: 0 }}
                      onClick={() =>
                        dispatch({
                          type: 'JUMP_TO_SITE',
                          chrom: r.chrom,
                          pos: r.pos,
                          flankKb: model.flankKb,
                          label: r.gene || fmtBp(r.pos),
                        })
                      }
                    >
                      {r.chrom}:{fmtBp(r.pos)}
                    </Button>
                  ),
                },
                {
                  title: '影响',
                  dataIndex: 'impact',
                  width: 96,
                  render: (v: string) => (
                    <Tag color={v === 'HIGH' ? 'red' : v === 'MODERATE' ? 'orange' : 'default'}>{v}</Tag>
                  ),
                },
                { title: '基因', dataIndex: 'gene', ellipsis: true },
                {
                  title: '效应 / HGVS',
                  key: 'eff',
                  render: (_, r) => `${r.effect || '-'}${r.hgvs && r.hgvs !== '.' ? ` (${r.hgvs})` : ''}`,
                },
                {
                  title: twoSided ? 'ΔIndex' : 'Index',
                  width: 82,
                  render: (_, r) => (twoSided ? r.delta : r.snpIndex).toFixed(3),
                },
              ]}
            />
          </Card>
        </Col>
      </Row>

      <Drawer title="分析数据与注释" open={dataDrawer} onClose={()=>setDataDrawer(false)} size={480}
         styles={{wrapper:{maxWidth:'100vw'}}}>
        <Flex vertical gap={16}>
          <Typography.Text type="secondary">先加载 SNP-index / 演示数据，按需叠加注释轨道和参考序列。关闭面板后继续分析。</Typography.Text>
          <Select
            aria-label="选择内置水稻演示数据"
            style={{ width: '100%' }}
            value={model.activeDemoId}
            options={model.demos.map((d) => ({ value: d.id, label: d.name }))}
            onChange={(id) => {void loadDemo(id);}}
            placeholder="选择内置水稻演示数据"
          />
          <Upload accept=".tsv,.csv,.txt" showUploadList={false} beforeUpload={handleUploadSnp}>
            <Button icon={<UploadOutlined />}>上传 SNP-index</Button>
          </Upload>
          <Tooltip title="支持 GFF3 / GTF / BED / narrowPeak / broadPeak / VCF / bedGraph / WIG / GenBank(.gb/.gbk) / 自定义 TSV·CSV 及 .gz 压缩文件，可多次叠加">
            <Upload accept={ANNOTATION_ACCEPT} showUploadList={false} beforeUpload={handleUploadTrack}>
              <Button icon={<PlusOutlined />}>叠加注释轨道</Button>
            </Upload>
          </Tooltip>
          <Tooltip title="上传参考基因组 FASTA（支持 .fa/.fasta/.fna/.gz），用于 O(1) 精准提取任意选区或基因的 DNA 序列">
            <Upload accept={FASTA_ACCEPT} showUploadList={false} beforeUpload={handleUploadFasta}>
              <Button icon={<CodeOutlined />}>
                {model.referenceFasta ? `参考 FASTA (${model.referenceFasta.contigs.length}条)` : '参考 FASTA'}
              </Button>
            </Upload>
          </Tooltip>
          <Button block onClick={()=>setDataDrawer(false)}>返回分析视图</Button>
        </Flex>
      </Drawer>
      <Drawer title="滑窗曲线 · 绘图工作台" open={!!plotHandoff} size={1080} styles={{wrapper:{maxWidth:'100vw'}}}
        onClose={()=>setPlotHandoff(null)} destroyOnHidden>
        {plotHandoff&&<Suspense fallback={<Typography.Text>正在加载绘图工作台…</Typography.Text>}><PlotStudio embedded handoff={plotHandoff}/></Suspense>}
      </Drawer>

      {/* JBrowse 风格基因/峰值/变异特征详情抽屉 */}
      <Drawer
        title={model.selectedFeature ? `${model.selectedFeature.name} · 特征详情` : '特征详情'}
        open={Boolean(model.selectedFeature)}
        onClose={() => dispatch({ type: 'SELECT_FEATURE', feature: null })}
        size="default"
        extra={
          model.selectedFeature && (
            <Space size={6} wrap>
              <Button
                size="small"
                icon={<CodeOutlined />}
                onClick={() => {
                  if (!model.selectedFeature) return;
                  void handleExtractSequence(
                    model.selectedFeature.chrom,
                    model.selectedFeature.start,
                    model.selectedFeature.end,
                    model.selectedFeature.strand === '-',
                  );
                }}
              >
                提取 DNA
              </Button>
              <Button
                size="small"
                type="primary"
                icon={<AimOutlined />}
                onClick={() => {
                  if (!model.selectedFeature) return;
                  dispatch({
                    type: 'JUMP_TO_LOCUS',
                    chrom: model.selectedFeature.chrom,
                    start: Math.max(0, model.selectedFeature.start - 50_000),
                    end: model.selectedFeature.end + 50_000,
                    selectRange: true,
                  });
                  dispatch({ type: 'SELECT_FEATURE', feature: null });
                }}
              >
                选中此特征区间
              </Button>
            </Space>
          )
        }
      >
        {model.selectedFeature && (
          <Descriptions column={1} bordered size="small">
            <Descriptions.Item label="特征 ID">{model.selectedFeature.id}</Descriptions.Item>
            <Descriptions.Item label="名称">{model.selectedFeature.name}</Descriptions.Item>
            <Descriptions.Item label="类型 / 来源">
              {model.selectedFeature.type}
              {model.selectedFeature.source ? ` · ${model.selectedFeature.source}` : ''}
            </Descriptions.Item>
            <Descriptions.Item label="坐标">
              {model.selectedFeature.chrom}:{model.selectedFeature.start.toLocaleString()}-
              {model.selectedFeature.end.toLocaleString()} ({fmtBp(model.selectedFeature.end - model.selectedFeature.start)})
            </Descriptions.Item>
            <Descriptions.Item label="链方向">{model.selectedFeature.strand}</Descriptions.Item>
            {typeof model.selectedFeature.score === 'number' && (
              <Descriptions.Item label="分值 / 信号值">{model.selectedFeature.score}</Descriptions.Item>
            )}
            {model.selectedFeature.impact && (
              <Descriptions.Item label="预测影响">
                <Tag color={model.selectedFeature.impact === 'HIGH' ? 'red' : 'orange'}>
                  {model.selectedFeature.impact}
                </Tag>
              </Descriptions.Item>
            )}
            <Descriptions.Item label="外显子 / CDS 数量">
              {model.selectedFeature.exons.length} Exon / {model.selectedFeature.cds.length} CDS
            </Descriptions.Item>
            <Descriptions.Item label="功能注释">{model.selectedFeature.product || '无'}</Descriptions.Item>
          </Descriptions>
        )}
      </Drawer>

      {/* O(1) 参考序列提取与生信工具直连抽屉 */}
      <Drawer
        title={
          model.extractedSeq
            ? `DNA 序列提取 · ${model.extractedSeq.chrom}:${model.extractedSeq.start.toLocaleString()}-${model.extractedSeq.end.toLocaleString()} (${model.extractedSeq.strand})`
            : 'DNA 序列提取'
        }
        open={Boolean(model.extractedSeq)}
        onClose={() => dispatch({ type: 'SET_EXTRACTED_SEQUENCE', seq: null })}
        size="default"
        extra={
          model.extractedSeq && (
            <Button
              size="small"
              icon={<SwapOutlined />}
              onClick={() => {
                if (!model.extractedSeq) return;
                void handleExtractSequence(
                  model.extractedSeq.chrom,
                  model.extractedSeq.start,
                  model.extractedSeq.end,
                  model.extractedSeq.strand !== '-',
                );
              }}
            >
              反向互补
            </Button>
          )
        }
      >
        {model.extractedSeq && (
          <Flex vertical gap={12}>
            <Row gutter={[8, 8]}>
              <Col span={8}>
                <Card size="small">
                  <Statistic title="序列长度" value={model.extractedSeq.length} suffix="bp" />
                </Card>
              </Col>
              <Col span={8}>
                <Card size="small">
                  <Statistic title="GC 含量" value={model.extractedSeq.gcPercent} suffix="%" />
                </Card>
              </Col>
              <Col span={8}>
                <Card size="small">
                  <Statistic title="N 碱基" value={model.extractedSeq.nCount} />
                </Card>
              </Col>
            </Row>

            <Space wrap>
              <Button
                size="small"
                icon={<CopyOutlined />}
                onClick={() => {
                  if (!model.extractedSeq) return;
                  void genomeBrowserGateway.copyText(model.extractedSeq.fastaText).then((ok) => {
                    if (ok) message.success('已复制 FASTA 序列');
                    else message.warning('浏览器未授权剪贴板，请直接下载 FASTA');
                  });
                }}
              >
                复制 FASTA
              </Button>
              <Button
                size="small"
                icon={<DownloadOutlined />}
                onClick={() => {
                  if (!model.extractedSeq) return;
                  genomeBrowserGateway.downloadTextFile(
                    `${model.extractedSeq.chrom}_${model.extractedSeq.start}_${model.extractedSeq.end}.fasta`,
                    model.extractedSeq.fastaText,
                  );
                }}
              >
                下载 .fasta
              </Button>
              <Button size="small" type="primary" onClick={() => handleSendSeqToBioTools('sequence_analyze')}>
                送到生信工具 (序列/翻译)
              </Button>
              <Button size="small" onClick={() => handleSendSeqToBioTools('orf')}>
                ORF 预测
              </Button>
              <Button size="small" onClick={() => handleSendSeqToBioTools('restriction')}>
                酶切位点分析
              </Button>
            </Space>

            <pre
              style={{
                margin: 0,
                padding: 12,
                borderRadius: 8,
                fontSize: 12,
                lineHeight: 1.55,
                maxHeight: 380,
                overflow: 'auto',
                background: isDark ? CHART_DARK.bg : CHART_LIGHT.bg,
                border: `1px solid ${isDark ? CHART_DARK.border : CHART_LIGHT.border}`,
                fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
                wordBreak: 'break-all',
              }}
            >
              {model.extractedSeq.fastaText}
            </pre>
          </Flex>
        )}
      </Drawer>
    </PageShell>
  );
}
