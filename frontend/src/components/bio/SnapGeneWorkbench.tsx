import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Alert,
  App,
  Button,
  Card,
  Col,
  Dropdown,
  Empty,
  Flex,
  Form,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Row,
  Segmented,
  Select,
  Space,
  Spin,
  Table,
  Tabs,
  Tag,
  Tooltip,
  Typography,
  Upload,
} from 'antd';
import type { MenuProps } from 'antd';
import {
  AimOutlined,
  CloudUploadOutlined,
  CopyOutlined,
  DeleteOutlined,
  DownloadOutlined,
  EditOutlined,
  ExperimentOutlined,
  FolderOpenOutlined,
  PlayCircleOutlined,
  PlusOutlined,
  RedoOutlined,
  ReloadOutlined,
  RobotOutlined,
  ScissorOutlined,
  SearchOutlined,
  ThunderboltOutlined,
  UndoOutlined,
} from '@ant-design/icons';
import { invokeBioTool, triggerTextDownload } from '../../services/biotoolsGateway';
import FileStoragePickerModal from '../FileStoragePickerModal';
import { openGlobalAgentCopilot } from '../../utils/agentPageContext';
import { VirtualGelSvg } from './BioToolsVisualizers';
import type { AIDesignResponse, GJSONFeature, GJSONRecord, VirtualGelData } from './BioToolsVisualizers';
import PlasmidMapViewer, { type SelectionRange } from './PlasmidMapViewer';
import PlasmidSequenceView from './PlasmidSequenceView';
import {
  FEATURE_COLOR_OPTIONS,
  FEATURE_TYPES,
  SAMPLE_GJSON,
  clampRange,
  downloadSvgElement,
  featureColor,
  featureTypeLabel,
  featureTypeValue,
  gcPercent,
  normalizeGjson,
  toFastaRecord,
  toGenBank,
} from './plasmidUtils';

function renderScanResult(simResult: Record<string, unknown> | null, simBusy: boolean, onLoadProduct: (g: GJSONRecord) => void) {
  if (simBusy) {
    return (
      <Flex justify="center" style={{ padding: 32 }}>
        <Spin />
      </Flex>
    );
  }
  if (!simResult) return null;
  const gel = simResult.gel as VirtualGelData | undefined;
  const product = normalizeGjson(simResult.product_gjson);
  const fragments = Array.isArray(simResult.fragments)
    ? (simResult.fragments as { name: string; length_bp: number; gc_pct: number; left_end?: string; right_end?: string }[])
    : [];
  return (
    <Flex vertical gap={12}>
      {typeof simResult.summary === 'string' ? (
        <Alert type="success" showIcon title="模拟完成" description={simResult.summary} />
      ) : null}
      {product ? (
        <Flex gap={8} align="center" wrap>
          <Tag color="purple" variant="filled">{product.name}</Tag>
          <Tag variant="filled">{product.length} bp</Tag>
          <Button size="small" type="primary" onClick={() => onLoadProduct(product)}>
            载入产物图谱
          </Button>
        </Flex>
      ) : null}
      {fragments.length > 0 ? (
        <Table
          size="small"
          rowKey={(r, i) => `${r.name}-${i}`}
          pagination={false}
          scroll={{ x: 420 }}
          dataSource={fragments}
          columns={[
            { title: '片段', dataIndex: 'name', key: 'name' },
            { title: '长度 (bp)', dataIndex: 'length_bp', key: 'length_bp', width: 90 },
            { title: 'GC%', dataIndex: 'gc_pct', key: 'gc_pct', width: 66 },
            { title: '左端', dataIndex: 'left_end', key: 'left_end', width: 96 },
            { title: '右端', dataIndex: 'right_end', key: 'right_end', width: 96 },
          ]}
        />
      ) : null}
      {gel && Array.isArray(gel.lanes) && gel.lanes.length > 0 ? <VirtualGelSvg gel={gel} /> : null}
    </Flex>
  );
}

type FeatureFormValues = {
  name: string;
  type: string;
  strand: number;
  start: number;
  end: number;
  color: string;
};

export default function SnapGeneWorkbench() {
  const { message } = App.useApp();
  const navigate = useNavigate();
  const [gjson, setGjson] = useState<GJSONRecord>(SAMPLE_GJSON);
  const gjsonRef = useRef<GJSONRecord>(SAMPLE_GJSON);
  const [undoStack, setUndoStack] = useState<GJSONRecord[]>([]);
  const [redoStack, setRedoStack] = useState<GJSONRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('map');
  const [storageOpen, setStorageOpen] = useState(false);
  const [selection, setSelection] = useState<SelectionRange>({ start: 1, end: Math.min(40, SAMPLE_GJSON.length) });
  const [selectedFeatureId, setSelectedFeatureId] = useState<string | null>(null);
  const [featureFilter, setFeatureFilter] = useState('');
  const [featureModalOpen, setFeatureModalOpen] = useState(false);
  const [editingFeature, setEditingFeature] = useState<GJSONFeature | null>(null);
  const [featureForm] = Form.useForm<FeatureFormValues>();
  const [enzymeInput, setEnzymeInput] = useState('EcoRI');
  const [simBusy, setSimBusy] = useState(false);
  const [simResult, setSimResult] = useState<Record<string, unknown> | null>(null);
  const [cloneForm] = Form.useForm();
  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [aiTask, setAiTask] = useState('design_sgrna');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiResp, setAiResp] = useState<AIDesignResponse | null>(null);
  const [aiErr, setAiErr] = useState('');
  const [appliedIds, setAppliedIds] = useState<Record<string, boolean>>({});
  const [seqScrollPos, setSeqScrollPos] = useState(1);
  const [seqScrollNonce, setSeqScrollNonce] = useState(0);
  const [enzymeQuery, setEnzymeQuery] = useState('');
  const [enzymeMode, setEnzymeMode] = useState<'all' | 'single'>('all');
  const mapSvgRef = useRef<SVGSVGElement | null>(null);

  const len = Math.max(1, gjson.length || gjson.sequence.length || 1);
  const selectionBp = Math.max(0, selection.end - selection.start + 1);
  const features = gjson.features ?? [];
  const selectedFeature = features.find((f) => f.id === selectedFeatureId) ?? null;

  const resetMeta = useCallback((next: GJSONRecord) => {
    gjsonRef.current = next;
    setGjson(next);
    setUndoStack([]);
    setRedoStack([]);
    const nextLen = Math.max(1, next.length || next.sequence.length || 1);
    setSelection({ start: 1, end: Math.min(40, nextLen) });
    setSelectedFeatureId(null);
    setSeqScrollPos(1);
    setSeqScrollNonce((n) => n + 1);
    setSimResult(null);
    setError('');
  }, []);

  const mutateGjson = useCallback((updater: (prev: GJSONRecord) => GJSONRecord) => {
    const prev = gjsonRef.current;
    const next = updater(prev);
    if (next === prev) return;
    setUndoStack((stack) => [...stack.slice(-29), prev]);
    setRedoStack([]);
    gjsonRef.current = next;
    setGjson(next);
  }, []);

  const loadSample = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await invokeBioTool({
        path: '/api/biotools/cloning/parse-gjson',
        method: 'POST',
        body: { format: 'gjson', topology: 'circular', content: JSON.stringify(SAMPLE_GJSON) },
      });
      const parsed = res.kind === 'json' ? normalizeGjson(res.data) : null;
      resetMeta(parsed ?? { ...SAMPLE_GJSON, gc_pct: gcPercent(SAMPLE_GJSON.sequence) });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      resetMeta({ ...SAMPLE_GJSON, gc_pct: gcPercent(SAMPLE_GJSON.sequence) });
    } finally {
      setLoading(false);
    }
  }, [resetMeta]);

  useEffect(() => {
    void loadSample();
  }, [loadSample]);

  useEffect(() => {
    if (selectedFeatureId && !features.some((f) => f.id === selectedFeatureId)) {
      setSelectedFeatureId(null);
    }
  }, [features, selectedFeatureId]);

  useEffect(() => {
    setSelection((prev) => {
      const clamped = clampRange(prev.start, prev.end, len);
      return clamped.start === prev.start && clamped.end === prev.end ? prev : clamped;
    });
  }, [len]);

  const setSelectionSafe = useCallback((start: number, end: number, featureId: string | null = null) => {
    const currentLen = Math.max(1, gjsonRef.current.length || gjsonRef.current.sequence.length || 1);
    setSelection(clampRange(start, end, currentLen));
    setSelectedFeatureId(featureId);
  }, []);

  const uploadSequence = async (file: File) => {
    setUploading(true);
    setError('');
    try {
      const res = await invokeBioTool({
        path: '/api/biotools/cloning/snapgene-upload',
        method: 'POST',
        uploadField: 'file',
        file,
        body: { name: '', topology: '' },
      });
      const parsed = res.kind === 'json' ? normalizeGjson(res.data) : null;
      if (!parsed) throw new Error('未解析出有效序列');
      resetMeta(parsed);
      setTab('map');
      message.success(`已载入 ${parsed.name}（${parsed.length} bp）`);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setError(msg);
      message.error(`解析失败：${msg}`);
    } finally {
      setUploading(false);
    }
  };

  const runAIDesign = async (params: { sequence: string; start: number; end: number; task: string }) => {
    const res = await invokeBioTool({
      path: '/api/biotools/cloning/ai-design',
      method: 'POST',
      body: params,
    });
    if (res.kind !== 'json') throw new Error('AI 设计返回格式异常');
    return res.data as AIDesignResponse;
  };

  const runDigest = async (enzymes = enzymeInput) => {
    if (!enzymes.trim()) {
      message.warning('请填写至少一个内切酶');
      return;
    }
    setSimBusy(true);
    setSimResult(null);
    try {
      const res = await invokeBioTool({
        path: '/api/biotools/cloning/simulate',
        method: 'POST',
        body: {
          operation: 'digest',
          enzymes,
          topology: gjson.topology,
          agarose_pct: 1.2,
          template: `>${gjson.name}\n${gjson.sequence}`,
        },
      });
      if (res.kind === 'json') {
        setSimResult(res.data as Record<string, unknown>);
        message.success('酶切模拟完成');
      }
    } catch (e) {
      message.error(e instanceof Error ? e.message : '酶切模拟失败');
    } finally {
      setSimBusy(false);
    }
  };

  const runClone = async (values: Record<string, unknown>) => {
    setSimBusy(true);
    setSimResult(null);
    try {
      const res = await invokeBioTool({
        path: '/api/biotools/cloning/simulate',
        method: 'POST',
        body: {
          ...values,
          topology: gjson.topology,
          agarose_pct: Number(values.agarose_pct ?? 1.2),
        },
      });
      if (res.kind === 'json') {
        setSimResult(res.data as Record<string, unknown>);
        message.success('克隆模拟完成');
      }
    } catch (e) {
      message.error(e instanceof Error ? e.message : '克隆模拟失败');
    } finally {
      setSimBusy(false);
    }
  };

  const loadProduct = (product: GJSONRecord) => {
    mutateGjson(() => product);
    setSelection({ start: 1, end: Math.min(40, Math.max(1, product.length)) });
    setSelectedFeatureId(null);
    setTab('map');
    message.success('已将重组产物载入图谱');
  };

  const singleCutters = useMemo(
    () => (gjson.enzymes ?? []).filter((e) => e.single_cutter),
    [gjson.enzymes],
  );

  useEffect(() => {
    if (!singleCutters.length) return;
    setEnzymeInput((current) =>
      singleCutters.some((enzyme) => enzyme.name === current) ? current : singleCutters[0].name,
    );
  }, [singleCutters]);

  const filteredEnzymes = useMemo(() => {
    const q = enzymeQuery.trim().toLowerCase();
    return (gjson.enzymes ?? []).filter((e) => {
      if (enzymeMode === 'single' && !e.single_cutter) return false;
      if (!q) return true;
      return e.name.toLowerCase().includes(q) || (e.site ?? '').toLowerCase().includes(q);
    });
  }, [gjson.enzymes, enzymeQuery, enzymeMode]);

  const filteredFeatures = useMemo(() => {
    const q = featureFilter.trim().toLowerCase();
    if (!q) return features;
    return features.filter(
      (f) =>
        f.name.toLowerCase().includes(q) ||
        featureTypeLabel(f.type).toLowerCase().includes(q) ||
        f.type.toLowerCase().includes(q),
    );
  }, [features, featureFilter]);

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard?.writeText(text);
      message.success(label);
    } catch {
      message.error('复制失败，请手动选择文本复制');
    }
  };

  const copySelection = () => {
    const start = Math.min(selection.start, selection.end);
    const end = Math.max(selection.start, selection.end);
    void copyText(gjson.sequence.slice(start - 1, end), `已复制选区序列（${selectionBp} bp）`);
  };

  const goSequence = (pos: number) => {
    setSeqScrollPos(pos);
    setSeqScrollNonce((n) => n + 1);
    setTab('sequence');
  };

  const handleMapRange = (start: number, end: number, extend: boolean) => {
    const current = selection;
    if (extend) {
      const anchor = current.start;
      setSelectionSafe(Math.min(anchor, start), Math.max(anchor, start));
    } else {
      setSelectionSafe(start, end);
    }
  };

  const handleSelectFeature = (feature: GJSONFeature) => {
    setSelectedFeatureId(feature.id);
    setSelectionSafe(feature.start, feature.end, feature.id);
  };

  const handleSequenceRange = (start: number, end: number) => {
    setSelectionSafe(start, end);
  };

  const openAiModal = (task?: string) => {
    if (task) setAiTask(task);
    setAiErr('');
    setAiModalOpen(true);
  };

  const handleRunAI = async () => {
    const start = Math.min(selection.start, selection.end);
    const end = Math.max(selection.start, selection.end);
    if (end < start) {
      message.warning('请先选择有效区间');
      return;
    }
    setAiBusy(true);
    setAiErr('');
    try {
      const resp = await runAIDesign({
        sequence: gjson.sequence,
        start,
        end,
        task: aiTask,
      });
      setAiResp(resp);
    } catch (e) {
      setAiErr(e instanceof Error ? e.message : String(e));
    } finally {
      setAiBusy(false);
    }
  };

  const applyAiFeature = (feat: GJSONFeature) => {
    const current = gjsonRef.current;
    const exists = current.features.some((f) => f.id === feat.id);
    const nextFeature: GJSONFeature = {
      ...feat,
      id: feat.id || `f_ai_${Date.now().toString(36)}`,
      color: feat.color || featureColor(feat),
      strand: feat.strand < 0 ? -1 : 1,
    };
    mutateGjson((prev) => ({
      ...prev,
      features: exists
        ? prev.features.map((f) => (f.id === nextFeature.id ? nextFeature : f))
        : [...prev.features, nextFeature],
    }));
    setAppliedIds((prev) => ({ ...prev, [nextFeature.id]: true }));
    setSelectedFeatureId(nextFeature.id);
    setSelectionSafe(nextFeature.start, nextFeature.end, nextFeature.id);
    message.success(`已写入图谱：${nextFeature.name}`);
  };

  const openFeatureModal = (feature?: GJSONFeature) => {
    setEditingFeature(feature ?? null);
    setFeatureModalOpen(true);
  };

  useEffect(() => {
    if (!featureModalOpen) return;
    const base = editingFeature;
    featureForm.setFieldsValue({
      name: base?.name ?? '',
      type: featureTypeValue(base?.type ?? 'CDS'),
      strand: (base?.strand ?? 1) < 0 ? -1 : 1,
      start: base?.start ?? selection.start,
      end: base?.end ?? Math.min(len, selection.end),
      color: base ? featureColor(base) : featureColor({ type: 'CDS' }),
    });
  }, [featureModalOpen, editingFeature, featureForm, selection.start, selection.end, len]);

  const saveFeature = (values: FeatureFormValues) => {
    const name = values.name?.trim();
    if (!name) {
      message.warning('请填写 Feature 名称');
      return;
    }
    const start = Math.max(1, Math.min(len, Math.round(Number(values.start) || 1)));
    const end = Math.max(1, Math.min(len, Math.round(Number(values.end) || start)));
    if (start > end) {
      message.warning('Feature 起点不能大于终点');
      return;
    }
    const type = featureTypeValue(values.type);
    const feat: GJSONFeature = {
      id: editingFeature?.id ?? `f_${Date.now().toString(36)}`,
      name,
      type,
      start,
      end,
      strand: Number(values.strand) < 0 ? -1 : 1,
      color: values.color || featureColor({ type }),
    };
    mutateGjson((prev) => ({
      ...prev,
      features: editingFeature
        ? prev.features.map((f) => (f.id === feat.id ? feat : f))
        : [...prev.features, feat],
    }));
    setSelectedFeatureId(feat.id);
    setSelectionSafe(feat.start, feat.end, feat.id);
    setFeatureModalOpen(false);
    setEditingFeature(null);
    message.success(editingFeature ? `已更新 Feature「${feat.name}」` : `已新增 Feature「${feat.name}」`);
  };

  const removeFeature = (feature: GJSONFeature) => {
    mutateGjson((prev) => ({
      ...prev,
      features: prev.features.filter((f) => f.id !== feature.id),
    }));
    if (selectedFeatureId === feature.id) {
      setSelectedFeatureId(null);
      setSelectionSafe(1, Math.min(len, 40));
    }
    message.success(`已删除 Feature「${feature.name}」`);
  };

  const undo = () => {
    setUndoStack((stack) => {
      if (!stack.length) return stack;
      const previous = stack[stack.length - 1];
      setRedoStack((redo) => [...redo.slice(-29), gjsonRef.current]);
      gjsonRef.current = previous;
      setGjson(previous);
      return stack.slice(0, -1);
    });
  };

  const redo = () => {
    setRedoStack((stack) => {
      if (!stack.length) return stack;
      const next = stack[stack.length - 1];
      setUndoStack((undoStackPrev) => [...undoStackPrev.slice(-29), gjsonRef.current]);
      gjsonRef.current = next;
      setGjson(next);
      return stack.slice(0, -1);
    });
  };

  const exportMenu: MenuProps = {
    items: [
      { key: 'svg', label: '导出图谱 SVG' },
      { key: 'gjson', label: '导出 GJSON' },
      { key: 'genbank', label: '导出 GenBank (.gb)' },
      { key: 'fasta', label: '导出 FASTA' },
      { key: 'selection-fasta', label: '导出选区 FASTA' },
    ],
    onClick: ({ key }) => {
      const safeName = (gjson.name || 'plasmid').replace(/[^A-Za-z0-9_.-]+/g, '_');
      if (key === 'svg') downloadSvgElement(mapSvgRef.current, `${safeName}.svg`);
      if (key === 'gjson') {
        triggerTextDownload(`${safeName}.gjson.json`, JSON.stringify(gjson, null, 2), 'application/json;charset=utf-8');
      }
      if (key === 'genbank') {
        triggerTextDownload(`${safeName}.gb`, toGenBank(gjson), 'text/plain;charset=utf-8');
      }
      if (key === 'fasta') {
        triggerTextDownload(`${safeName}.fasta`, toFastaRecord(gjson.name, gjson.sequence), 'text/plain;charset=utf-8');
      }
      if (key === 'selection-fasta') {
        const seq = gjson.sequence.slice(selection.start - 1, selection.end);
        triggerTextDownload(
          `${safeName}_${selection.start}-${selection.end}.fasta`,
          toFastaRecord(`${gjson.name}_${selection.start}-${selection.end}`, seq),
          'text/plain;charset=utf-8',
        );
      }
    },
  };

  return (
    <Flex vertical gap={12} className="bio-wb">
      <div className="bio-wb-toolbar">
        <Flex align="center" justify="space-between" wrap gap={10}>
          <Flex align="center" gap={8} wrap>
            <Typography.Text strong style={{ fontSize: 16 }}>
              {gjson.name}
            </Typography.Text>
            <Tag color="purple" variant="filled">{gjson.topology === 'linear' ? '线性' : '环形'}</Tag>
            <Tag color="cyan" variant="filled">{gjson.length} bp</Tag>
            <Tag variant="filled">GC {gjson.gc_pct}%</Tag>
            <Tag variant="filled">{features.length} 个特征</Tag>
            <Tag variant="filled">{singleCutters.length} 单切酶</Tag>
          </Flex>
          <Space wrap size={8}>
            <Tooltip title="撤销上一步">
              <Button icon={<UndoOutlined />} aria-label="撤销" disabled={!undoStack.length} onClick={undo} />
            </Tooltip>
            <Tooltip title="重做">
              <Button icon={<RedoOutlined />} aria-label="重做" disabled={!redoStack.length} onClick={redo} />
            </Tooltip>
            <Upload
              accept=".dna,.gb,.gbk,.fa,.fasta,.json"
              showUploadList={false}
              beforeUpload={(f) => {
                void uploadSequence(f as File);
                return false;
              }}
            >
              <Button icon={<CloudUploadOutlined />} loading={uploading}>
                打开 .dna / .gb / FASTA
              </Button>
            </Upload>
            <Button icon={<FolderOpenOutlined />} onClick={() => setStorageOpen(true)}>
              文件空间选择
            </Button>
            <Button icon={<ReloadOutlined />} loading={loading} onClick={() => void loadSample()}>
              示例质粒
            </Button>
            <Dropdown menu={exportMenu} trigger={['click']}>
              <Button icon={<DownloadOutlined />}>导出</Button>
            </Dropdown>
          </Space>
        </Flex>
      </div>

      {error ? <Alert type="error" showIcon title="解析或运行失败" description={error} /> : null}

      <Card size="small" className="bio-wb-selection-bar">
        <Flex align="center" justify="space-between" wrap gap={8}>
          <Space wrap size={8} align="center">
            <Tag color="purple" variant="filled">选区</Tag>
            <InputNumber
              size="small"
              min={1}
              max={len}
              value={selection.start}
              aria-label="选区起点"
              onChange={(v) => setSelectionSafe(Number(v ?? 1), Math.max(Number(v ?? 1), selection.end))}
              style={{ width: 92 }}
            />
            <span aria-hidden>–</span>
            <InputNumber
              size="small"
              min={1}
              max={len}
              value={selection.end}
              aria-label="选区终点"
              onChange={(v) => setSelectionSafe(Math.min(selection.start, Number(v ?? len)), Number(v ?? len))}
              style={{ width: 92 }}
            />
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {selectionBp} bp
            </Typography.Text>
          </Space>
          <Space wrap size={6}>
            <Button size="small" icon={<CopyOutlined />} onClick={copySelection}>
              复制选区
            </Button>
            <Button size="small" icon={<AimOutlined />} onClick={() => goSequence(selection.start)}>
              查看序列
            </Button>
            <Button size="small" type="primary" ghost icon={<RobotOutlined />} onClick={() => openAiModal()}>
              AI 设计选区
            </Button>
            <Button
              size="small"
              onClick={() => setSelectionSafe(1, Math.min(len, Math.max(1, 40)))}
            >
              重置选区
            </Button>
          </Space>
        </Flex>
      </Card>

      <div className="bio-wb-grid">
        <Card size="small" className="bio-wb-main" styles={{ body: { padding: 0 } }}>
          <Tabs
            className="bio-wb-tabs"
            activeKey={tab}
            onChange={setTab}
            items={[
              {
                key: 'map',
                label: '图谱',
                children: (
                  <div className="bio-wb-pane">
                    <PlasmidMapViewer
                      gjson={gjson}
                      selection={selection}
                      selectedFeatureId={selectedFeatureId}
                      onSelectRange={handleMapRange}
                      onSelectFeature={handleSelectFeature}
                      svgRef={mapSvgRef}
                    />
                  </div>
                ),
              },
              {
                key: 'sequence',
                label: '序列',
                children: (
                  <div className="bio-wb-pane">
                    <PlasmidSequenceView
                      gjson={gjson}
                      selection={selection}
                      onSelectRange={handleSequenceRange}
                      scrollPos={seqScrollPos}
                      scrollNonce={seqScrollNonce}
                    />
                  </div>
                ),
              },
              {
                key: 'enzymes',
                label: '酶切与凝胶',
                children: (
                  <div className="bio-wb-pane">
                    <Row gutter={[16, 16]}>
                      <Col xs={24} xl={12}>
                        <Flex gap={8} align="center" wrap style={{ marginBottom: 10 }}>
                          <Input
                            value={enzymeInput}
                            onChange={(e) => setEnzymeInput(e.target.value)}
                            placeholder="EcoRI, BamHI"
                            aria-label="内切酶组合"
                            style={{ width: 180, maxWidth: '100%' }}
                          />
                          <Button
                            type="primary"
                            icon={<ScissorOutlined />}
                            loading={simBusy}
                            onClick={() => void runDigest()}
                          >
                            模拟酶切
                          </Button>
                          {singleCutters.length > 0 ? (
                            <Select
                              size="small"
                              placeholder="快速选择单切酶"
                              aria-label="选择单切酶"
                              style={{ width: 170 }}
                              options={singleCutters.map((e) => ({
                                value: e.name,
                                label: `${e.name} · ${e.positions[0] ?? ''} bp`,
                              }))}
                              onChange={(v) => setEnzymeInput(String(v))}
                            />
                          ) : null}
                        </Flex>
                        <Flex gap={8} align="center" wrap style={{ marginBottom: 8 }}>
                          <Input
                            size="small"
                            allowClear
                            prefix={<SearchOutlined />}
                            placeholder="筛选酶名或识别序列"
                            value={enzymeQuery}
                            onChange={(e) => setEnzymeQuery(e.target.value)}
                            style={{ width: 200, maxWidth: '100%' }}
                          />
                          <Segmented
                            size="small"
                            value={enzymeMode}
                            onChange={(v) => setEnzymeMode(v as 'all' | 'single')}
                            options={[
                              { label: `全部 ${(gjson.enzymes ?? []).length}`, value: 'all' },
                              { label: `仅单切酶 ${singleCutters.length}`, value: 'single' },
                            ]}
                          />
                        </Flex>
                        <Typography.Text type="secondary" style={{ display: 'block', fontSize: 12, marginBottom: 6 }}>
                          点击酶行可把该酶填入上方内切酶组合；表格支持按单切酶筛选。
                        </Typography.Text>
                        <Table
                          size="small"
                          rowKey="name"
                          pagination={{ pageSize: 8, hideOnSinglePage: true }}
                          scroll={{ x: 380 }}
                          dataSource={filteredEnzymes}
                          onRow={(record) => ({
                            onClick: () => setEnzymeInput(record.name),
                            style: { cursor: 'pointer' },
                          })}
                          rowClassName={(record) =>
                            enzymeInput
                              .split(/[,\s]+/)
                              .map((s) => s.trim().toUpperCase())
                              .filter(Boolean)
                              .includes(record.name.toUpperCase())
                              ? 'bio-wb-row-selected'
                              : ''
                          }
                          locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="没有匹配的酶切位点" /> }}
                          columns={[
                            { title: '内切酶', dataIndex: 'name', key: 'name' },
                            { title: '识别序列', dataIndex: 'site', key: 'site', width: 96 },
                            {
                              title: '切点',
                              dataIndex: 'positions',
                              key: 'positions',
                              render: (pos: number[]) => (pos ?? []).slice(0, 4).join(', ') || '—',
                            },
                            {
                              title: '次数',
                              dataIndex: 'cut_count',
                              key: 'cut_count',
                              width: 64,
                              render: (n: number) => (
                                <Tag color={n === 1 ? 'green' : 'default'} variant="filled">
                                  {n === 1 ? '单切' : n}
                                </Tag>
                              ),
                            },
                          ]}
                        />
                      </Col>
                      <Col xs={24} xl={12}>
                        {simResult ? renderScanResult(simResult, simBusy, loadProduct) : (
                          <Empty
                            image={Empty.PRESENTED_IMAGE_SIMPLE}
                            description="选择酶切组合后点击「模拟酶切」，右侧显示片段与凝胶图"
                          />
                        )}
                      </Col>
                    </Row>
                  </div>
                ),
              },
              {
                key: 'cloning',
                label: '克隆模拟',
                children: (
                  <div className="bio-wb-pane">
                    <Row gutter={[16, 16]}>
                      <Col xs={24} xl={10}>
                        <Form
                          form={cloneForm}
                          layout="vertical"
                          size="small"
                          initialValues={{
                            operation: 'gibson',
                            enzymes: 'BsaI',
                            agarose_pct: 1.2,
                            fragments: '',
                            forward_primer: '',
                            reverse_primer: '',
                          }}
                          onFinish={(values) => void runClone(values)}
                        >
                          <Alert
                            type="info"
                            showIcon
                            style={{ marginBottom: 10 }}
                            title="填写反应参数后运行模拟"
                            description="酶切/Gibson/Golden Gate 依赖内切酶与片段；PCR 使用引物参数。结果可一键载入图谱。"
                          />
                          <Row gutter={8}>
                            <Col span={12}>
                              <Form.Item name="operation" label="反应类型">
                                <Select
                                  aria-label="反应类型"
                                  options={[
                                    { value: 'digest', label: '酶切' },
                                    { value: 'pcr', label: 'PCR' },
                                    { value: 'gibson', label: 'Gibson' },
                                    { value: 'golden_gate', label: 'Golden Gate' },
                                  ]}
                                />
                              </Form.Item>
                            </Col>
                            <Col span={12}>
                              <Form.Item name="agarose_pct" label="琼脂糖 (%)">
                                <InputNumber min={0.5} max={3} step={0.1} style={{ width: '100%' }} aria-label="琼脂糖浓度" />
                              </Form.Item>
                            </Col>
                          </Row>
                          <Form.Item name="enzymes" label="内切酶">
                            <Input placeholder="BsaI / EcoRI, BamHI" aria-label="内切酶" />
                          </Form.Item>
                          <Form.Item name="fragments" label="片段 FASTA">
                            <Input.TextArea rows={4} placeholder=">Part1\nATGC...\n>Part2\nGGCC..." aria-label="片段 FASTA" />
                          </Form.Item>
                          <Row gutter={8}>
                            <Col span={12}>
                              <Form.Item name="forward_primer" label="Forward">
                                <Input placeholder="GAATTCATGGCT..." aria-label="正向引物" />
                              </Form.Item>
                            </Col>
                            <Col span={12}>
                              <Form.Item name="reverse_primer" label="Reverse">
                                <Input placeholder="GGATCCGATCGA..." aria-label="反向引物" />
                              </Form.Item>
                            </Col>
                          </Row>
                          <Flex gap={8} align="center" wrap>
                            <Button type="primary" htmlType="submit" icon={<PlayCircleOutlined />} loading={simBusy}>
                              运行模拟
                            </Button>
                            <Tooltip title="把当前图谱完整序列填入片段输入框">
                              <Button
                                icon={<ExperimentOutlined />}
                                onClick={() =>
                                  cloneForm.setFieldValue('fragments', `>${gjson.name}\n${gjson.sequence}`)
                                }
                              >
                                填入当前序列
                              </Button>
                            </Tooltip>
                            <Tooltip title="把当前选区序列填入片段输入框">
                              <Button
                                onClick={() =>
                                  cloneForm.setFieldValue(
                                    'fragments',
                                    `>${gjson.name}_${selection.start}-${selection.end}\n${gjson.sequence.slice(selection.start - 1, selection.end)}`,
                                  )
                                }
                              >
                                填入选区
                              </Button>
                            </Tooltip>
                          </Flex>
                        </Form>
                      </Col>
                      <Col xs={24} xl={14}>
                        {simResult ? renderScanResult(simResult, simBusy, loadProduct) : (
                          <Empty
                            image={Empty.PRESENTED_IMAGE_SIMPLE}
                            description="填写反应参数后运行，右侧显示片段、产物图谱与凝胶"
                          />
                        )}
                      </Col>
                    </Row>
                  </div>
                ),
              },
            ]}
          />
        </Card>

        <div className="bio-wb-side">
          <Card size="small" title="序列信息" styles={{ body: { padding: 14 } }}>
            <div className="bio-wb-stat-grid">
              <div className="bio-wb-stat">
                <span>长度</span>
                <strong>{gjson.length} bp</strong>
              </div>
              <div className="bio-wb-stat">
                <span>GC 含量</span>
                <strong>{gjson.gc_pct}%</strong>
              </div>
              <div className="bio-wb-stat">
                <span>拓扑</span>
                <strong>{gjson.topology === 'linear' ? '线性' : '环形'}</strong>
              </div>
              <div className="bio-wb-stat">
                <span>特征</span>
                <strong>{features.length}</strong>
              </div>
            </div>
          </Card>

          <Card
            size="small"
            title={`特征（${features.length}）`}
            extra={
              <Button size="small" type="primary" icon={<PlusOutlined />} onClick={() => openFeatureModal()}>
                新增
              </Button>
            }
            styles={{ body: { padding: 12 } }}
          >
            <Input
              size="small"
              allowClear
              prefix={<SearchOutlined />}
              placeholder="筛选名称或类型"
              value={featureFilter}
              onChange={(e) => setFeatureFilter(e.target.value)}
              aria-label="筛选 Feature"
              style={{ marginBottom: 8 }}
            />
            {selectedFeature ? (
              <div className="bio-wb-feature-selected">
                <Flex align="center" justify="space-between" gap={6} wrap>
                  <Typography.Text strong>{selectedFeature.name}</Typography.Text>
                  <Tag variant="filled" style={{ marginInlineEnd: 0 }}>{featureTypeLabel(selectedFeature.type)}</Tag>
                </Flex>
                <Typography.Text type="secondary" style={{ display: 'block', fontSize: 11.5, margin: '4px 0 8px' }}>
                  {selectedFeature.start}–{selectedFeature.end} · {selectedFeature.strand < 0 ? '反向链 (−)' : '正向链 (+)'}
                </Typography.Text>
                <Space wrap size={4}>
                  <Button size="small" icon={<EditOutlined />} onClick={() => openFeatureModal(selectedFeature)}>
                    编辑
                  </Button>
                  <Button size="small" icon={<AimOutlined />} onClick={() => goSequence(selectedFeature.start)}>
                    在序列中查看
                  </Button>
                  <Popconfirm
                    title={`删除 Feature「${selectedFeature.name}」？`}
                    okText="删除"
                    cancelText="取消"
                    onConfirm={() => removeFeature(selectedFeature)}
                  >
                    <Button size="small" danger icon={<DeleteOutlined />}>
                      删除
                    </Button>
                  </Popconfirm>
                </Space>
              </div>
            ) : null}
            <Flex vertical gap={4} className="bio-wb-feature-list">
              {filteredFeatures.length === 0 ? (
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  {features.length ? '没有匹配的 Feature' : '暂无 Feature 注释'}
                </Typography.Text>
              ) : (
                filteredFeatures.map((f) => {
                  const selected = f.id === selectedFeatureId;
                  return (
                    <div
                      key={f.id}
                      role="button"
                      tabIndex={0}
                      className={`bio-wb-feature-row${selected ? ' is-selected' : ''}`}
                      onClick={() => handleSelectFeature(f)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          handleSelectFeature(f);
                        }
                      }}
                    >
                      <span className="bio-wb-dot" style={{ background: featureColor(f) }} />
                      <Flex vertical style={{ minWidth: 0, flex: 1 }}>
                        <Typography.Text ellipsis style={{ fontSize: 12.5 }}>
                          {f.name}
                        </Typography.Text>
                        <Typography.Text type="secondary" ellipsis style={{ fontSize: 11 }}>
                          {featureTypeLabel(f.type)} · {f.strand < 0 ? '−' : '+'} {f.start}–{f.end}
                        </Typography.Text>
                      </Flex>
                      <span className="bio-wb-feature-actions">
                        <Button
                          size="small"
                          type="text"
                          icon={<EditOutlined />}
                          aria-label={`编辑 ${f.name}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            openFeatureModal(f);
                          }}
                        />
                        <Popconfirm
                          title={`删除 Feature「${f.name}」？`}
                          okText="删除"
                          cancelText="取消"
                          onConfirm={() => removeFeature(f)}
                        >
                          <Button
                            size="small"
                            type="text"
                            danger
                            icon={<DeleteOutlined />}
                            aria-label={`删除 ${f.name}`}
                            onClick={(e) => e.stopPropagation()}
                          />
                        </Popconfirm>
                      </span>
                    </div>
                  );
                })
              )}
            </Flex>
          </Card>

          <Card size="small" title="快捷操作" styles={{ body: { padding: 10 } }}>
            <div className="bio-wb-quick-grid">
              <Button size="small" icon={<CopyOutlined />} onClick={copySelection}>复制选区</Button>
              <Button size="small" icon={<DownloadOutlined />} onClick={() => {
                triggerTextDownload(`${gjson.name || 'sequence'}.fasta`, toFastaRecord(gjson.name, gjson.sequence), 'text/plain;charset=utf-8');
              }}>下载 FASTA</Button>
              <Button size="small" icon={<DownloadOutlined />} onClick={() => {
                const safeName = (gjson.name || 'plasmid').replace(/[^A-Za-z0-9_.-]+/g, '_');
                triggerTextDownload(`${safeName}.gb`, toGenBank(gjson), 'text/plain;charset=utf-8');
              }}>导出 GenBank</Button>
              <Button size="small" icon={<ScissorOutlined />} onClick={() => {
                if (singleCutters[0]) setEnzymeInput(singleCutters[0].name);
                setTab('enzymes');
              }}>酶切分析</Button>
              <Button size="small" icon={<ExperimentOutlined />} onClick={() => setTab('cloning')}>克隆模拟</Button>
              <Button size="small" icon={<AimOutlined />} onClick={() => navigate('/primer')}>引物设计</Button>
            </div>
          </Card>
        </div>
      </div>

      <FileStoragePickerModal
        open={storageOpen}
        onClose={() => setStorageOpen(false)}
        accept=".dna,.gb,.gbk,.fa,.fasta,.json"
        title="从文件空间选择序列文件"
        onSelect={(pickedFile) => void uploadSequence(pickedFile)}
      />

      <Modal
        open={featureModalOpen}
        title={editingFeature ? `编辑 Feature：${editingFeature.name}` : '新增 Feature'}
        okText="保存"
        cancelText="取消"
        onCancel={() => {
          setFeatureModalOpen(false);
          setEditingFeature(null);
        }}
        onOk={() => featureForm.submit()}
        destroyOnHidden
        forceRender
        width={620}
      >
        <Form form={featureForm} layout="vertical" onFinish={saveFeature}>
          <Form.Item
            name="name"
            label="Feature 名称"
            rules={[{ required: true, message: '请填写 Feature 名称' }]}
          >
            <Input maxLength={60} placeholder="例如 ZmRA3_CDS" />
          </Form.Item>
          <Row gutter={12}>
            <Col xs={24} sm={12}>
              <Form.Item name="type" label="类型">
                <Select
                  aria-label="Feature 类型"
                  options={FEATURE_TYPES.map((t) => ({ value: t.value, label: t.label }))}
                />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12}>
              <Form.Item name="strand" label="链方向">
                <Segmented
                  block
                  options={[
                    { label: '正向 (+)', value: 1 },
                    { label: '反向 (−)', value: -1 },
                  ]}
                />
              </Form.Item>
            </Col>
          </Row>
          <Row gutter={12}>
            <Col xs={24} sm={8}>
              <Form.Item name="start" label="起点 (bp)" rules={[{ required: true, message: '请填写起点' }]}>
                <InputNumber min={1} max={len} style={{ width: '100%' }} aria-label="Feature 起点" />
              </Form.Item>
            </Col>
            <Col xs={24} sm={8}>
              <Form.Item name="end" label="终点 (bp)" rules={[{ required: true, message: '请填写终点' }]}>
                <InputNumber min={1} max={len} style={{ width: '100%' }} aria-label="Feature 终点" />
              </Form.Item>
            </Col>
            <Col xs={24} sm={8}>
              <Form.Item name="color" label="颜色">
                <Select
                  aria-label="Feature 颜色"
                  options={FEATURE_COLOR_OPTIONS.map((c) => ({
                    value: c.value,
                    label: (
                      <Flex align="center" gap={6}>
                        <span className="bio-wb-dot" style={{ background: c.value }} />
                        {c.label}
                      </Flex>
                    ),
                  }))}
                />
              </Form.Item>
            </Col>
          </Row>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            坐标采用 1-based 闭区间（同 GenBank）；环状跨原点 Feature 建议拆分为两段。
          </Typography.Text>
        </Form>
      </Modal>

      <Modal
        open={aiModalOpen}
        onCancel={() => setAiModalOpen(false)}
        footer={null}
        title="AI 读写图谱闭环（选区 Tool Calling）"
        width={720}
        destroyOnHidden
      >
        <Flex vertical gap={10}>
          <Card
            size="small"
            title={
              <Flex gap={6} align="center">
                <RobotOutlined style={{ color: '#7c3aed' }} />
                <span>AI 读写图谱闭环（选区 Tool Calling）</span>
              </Flex>
            }
            styles={{ body: { padding: 10 } }}
          >
            <Flex vertical gap={8}>
              <Flex gap={8} align="center" wrap>
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>选区坐标：</Typography.Text>
                <InputNumber
                  size="small"
                  min={1}
                  max={len}
                  value={selection.start}
                  onChange={(v) => setSelectionSafe(Number(v ?? 1), Math.max(Number(v ?? 1), selection.end))}
                  style={{ width: 84 }}
                  aria-label="AI 选区起点"
                />
                <span aria-hidden>–</span>
                <InputNumber
                  size="small"
                  min={1}
                  max={len}
                  value={selection.end}
                  onChange={(v) => setSelectionSafe(Math.min(selection.start, Number(v ?? len)), Number(v ?? len))}
                  style={{ width: 84 }}
                  aria-label="AI 选区终点"
                />
                <Typography.Text type="secondary" style={{ fontSize: 11 }}>
                  （{selectionBp} bp）
                </Typography.Text>
              </Flex>
              <Flex gap={8} wrap>
                <Select
                  size="small"
                  value={aiTask}
                  onChange={setAiTask}
                  aria-label="AI 选区任务"
                  style={{ flex: 1, minWidth: 160 }}
                  options={[
                    { label: '设计 SpCas9 sgRNA (NGG)', value: 'design_sgrna' },
                    { label: '预测开放阅读框 (ORF)', value: 'predict_orf' },
                    { label: '设计扩增引物对 (PCR)', value: 'design_primers' },
                  ]}
                />
                <Button
                  size="small"
                  type="primary"
                  icon={<ThunderboltOutlined />}
                  loading={aiBusy}
                  onClick={() => void handleRunAI()}
                >
                  运行 AI 设计
                </Button>
                <Button
                  size="small"
                  icon={<RobotOutlined />}
                  onClick={() =>
                    openGlobalAgentCopilot({
                      prompt: `我正在编辑质粒「${gjson.name}」（${len} bp, ${gjson.topology}），当前选中区间 [${selection.start}..${selection.end}]，序列片段为 ${gjson.sequence.slice(selection.start - 1, Math.min(selection.end, selection.start + 119))}。请结合现有 ${features.length} 个 Feature 帮我评估克隆与编辑策略。`,
                    })
                  }
                >
                  问 AI 助手
                </Button>
              </Flex>
              {aiErr ? <Alert type="error" showIcon title={aiErr} /> : null}
              {aiResp ? (
                <Flex vertical gap={6}>
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    {aiResp.summary}
                  </Typography.Text>
                  {(aiResp.candidates ?? []).slice(0, 5).map((cand) => {
                    const applied = Boolean(appliedIds[cand.feature_to_apply.id]);
                    return (
                      <Card key={cand.feature_to_apply.id} size="small" styles={{ body: { padding: '6px 10px' } }}>
                        <Flex align="center" justify="space-between" gap={8} wrap>
                          <Flex vertical gap={2} style={{ minWidth: 0, flex: 1 }}>
                            <Flex gap={6} align="center" wrap>
                              <Typography.Text strong style={{ fontSize: 12 }}>
                                #{cand.rank} {cand.label}
                              </Typography.Text>
                              <Tag color="purple" variant="filled" style={{ marginInlineEnd: 0, fontSize: 11 }}>
                                评分 {cand.score}
                              </Tag>
                            </Flex>
                            <Typography.Text code style={{ fontSize: 11 }} ellipsis>
                              {cand.sequence}
                            </Typography.Text>
                            <Typography.Text type="secondary" style={{ fontSize: 11 }}>
                              {cand.detail}
                            </Typography.Text>
                          </Flex>
                          <Button
                            size="small"
                            type={applied ? 'default' : 'primary'}
                            disabled={applied}
                            icon={<PlusOutlined />}
                            onClick={() => applyAiFeature(cand.feature_to_apply)}
                          >
                            {applied ? '已写入图谱' : '应用到图谱'}
                          </Button>
                        </Flex>
                      </Card>
                    );
                  })}
                </Flex>
              ) : (
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  点击图谱 Feature 或选区碱基可自动填充坐标，也可直接输入 [start, end] 调用 Go 引擎生成 sgRNA / ORF / 引物并一键写入质粒图谱。
                </Typography.Text>
              )}
            </Flex>
          </Card>
        </Flex>
      </Modal>
    </Flex>
  );
}

