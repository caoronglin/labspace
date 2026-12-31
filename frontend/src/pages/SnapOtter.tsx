import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Alert,
  App,
  Button,
  Card,
  Col,
  Collapse,
  Empty,
  Flex,
  Form,
  Input,
  InputNumber,
  Row,
  Segmented,
  Select,
  Space,
  Spin,
  Switch,
  Tag,
  Typography,
  Upload,
} from 'antd';
import type { UploadFile } from 'antd';
import { useQuery } from '@tanstack/react-query';
import {
  CheckCircleOutlined,
  CloudUploadOutlined,
  CustomerServiceOutlined,
  DownloadOutlined,
  FilePdfOutlined,
  FileTextOutlined,
  LoadingOutlined,
  PictureOutlined,
  ReloadOutlined,
  ThunderboltOutlined,
  VideoCameraOutlined,
} from '@ant-design/icons';
import PageShell from '../components/PageShell';
import FileStoragePickerModal from '../components/FileStoragePickerModal';
import { readCookie } from '../services/api';
import { SECTION_META, toolMeta } from './snapotterCatalog';
import { formatSize } from '../utils/format';
import { tokens } from '../theme/tokens';
import { currentHost } from '../utils/host';

interface SoTool {
  section: string;
  id: string;
  name: string;
  description: string;
  icon?: string;
  accept?: string;
  settingsHint?: string;
}

interface SoStatus {
  configured: boolean;
  up: boolean;
  detail: string;
  toolCount: number;
  baseUrl: string;
}

interface RecentRef {
  section: string;
  id: string;
}

interface ToolField {
  name: string;
  type: 'string' | 'number' | 'boolean' | 'select' | 'json';
  required?: boolean;
  options?: string[];
  defaultValue?: string | number | boolean;
  help?: string;
}

const SECTION_ORDER = ['image', 'pdf', 'files', 'video', 'audio'];
/** 常见参数名中文化：SnapOtter 的 settingsHint 来自上游英文文档，直接显示很生硬。 */
const FIELD_LABEL_CN: Record<string, string> = {
  width: '宽度（像素）', height: '高度（像素）', quality: '质量', format: '输出格式',
  fit: '缩放方式', withoutEnlargement: '禁止放大', percentage: '缩放百分比',
  mode: '模式', strip: '清除元数据', title: '标题', artist: '艺术家', album: '专辑',
  factor: '倍速', bitrateKbps: '码率 (kbps)', fadeInS: '淡入时长 (秒)', fadeOutS: '淡出时长 (秒)',
  start: '开始时间', end: '结束时间', duration: '时长', fps: '帧率', crf: 'CRF 质量',
  resolution: '分辨率', rotate: '旋转角度', pages: '页码', dpi: 'DPI', password: '口令',
  grayscale: '灰度化', compress: '压缩', background: '背景色', crop: '裁剪区域',
  watermark: '水印', channels: '声道', sampleRate: '采样率', volume: '音量',
  normalize: '响度标准化', brightness: '亮度', contrast: '对比度', saturation: '饱和度',
  angle: '角度', scale: '缩放比例', maxWidth: '最大宽度', maxHeight: '最大高度',
  size: '尺寸', level: '级别', encoding: '编码', delimiter: '分隔符', sheet: '工作表',
  margin: '边距', border: '边框', opacity: '不透明度', color: '颜色', position: '位置',
  text: '文本', pageSize: '页面尺寸', orientation: '方向', columns: '列数', rows: '行数',
};


const SECTION_ACCEPT: Record<string, string> = {
  image: '.png,.jpg,.jpeg,.webp,.gif,.bmp,.tiff,.svg,.heic,.avif',
  pdf: '.pdf',
  files: '.docx,.doc,.xlsx,.xls,.pptx,.ppt,.csv,.md,.txt,.html,.json,.zip,.epub',
  video: '.mp4,.mov,.mkv,.avi,.webm,.m4v,.gif',
  audio: '.mp3,.wav,.flac,.ogg,.m4a,.aac,.wma',
};
const RECENT_KEY = 'd509.snapotter.recent';

const SECTION_ICON: Record<string, ReactNode> = {
  image: <PictureOutlined />,
  pdf: <FilePdfOutlined />,
  files: <FileTextOutlined />,
  video: <VideoCameraOutlined />,
  audio: <CustomerServiceOutlined />,
};

const QUICK_PICKS = [
  'image/compress',
  'image/remove-background',
  'image/ocr',
  'pdf/merge-pdf',
  'pdf/pdf-to-word',
  'files/word-to-pdf',
  'video/video-to-gif',
  'audio/mp3-to-wav',
];

function sectionMeta(key: string) {
  return SECTION_META[key] ?? { label: key || '通用工具', hint: '', color: tokens.colorPrimary };
}

function readRecent(): RecentRef[] {
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    if (!raw) return [];
    const list = JSON.parse(raw);
    if (!Array.isArray(list)) return [];
    return list.filter((x) => x && typeof x.section === 'string' && typeof x.id === 'string').slice(0, 8);
  } catch {
    return [];
  }
}

/**
 * 把服务端 settingsHint 解析成表单字段。
 *
 * SnapOtter 的目录描述是给机器看的（`- \`factor\` (number 0.25-4, default 1.5) - ...`），
 * 直接丢给用户就是一坨英文 JSON 文档。这里按固定格式拆成「字段名 + 类型 +
 * 可选项 + 默认值」，用户看到的就是和 /pdf 一样的普通表单。
 */
function parseToolFields(hint?: string): ToolField[] {
  if (!hint) return [];
  const out: ToolField[] = [];
  const seen = new Set<string>();
  for (const line of hint.split(/\r?\n/)) {
    const m = line.match(/^\s*[-*]\s*`([^`]+)`\s*\(([^)]*)\)\s*(?:[-–—]\s*(.*))?$/);
    if (!m) continue;
    const name = m[1].trim();
    if (!name || seen.has(name)) continue;
    seen.add(name);
    const meta = m[2].toLowerCase();
    const desc = (m[3] || '').trim();
    const required = /\brequired\b/.test(meta);
    const defRaw = meta.match(/default\s+([^,)]+)/)?.[1]?.trim() ?? desc.match(/default\s+([^,.)]+)/)?.[1]?.trim();
    let field: ToolField;
    const oneOf = desc.match(/One of:\s*(.+)$/i)?.[1];
    if (oneOf) {
      const options = oneOf
        .split(',')
        .map((s) => s.trim().replace(/^["']|["']$/g, ''))
        .filter(Boolean);
      field = { name, type: 'select', options, required, help: desc };
      if (defRaw) field.defaultValue = defRaw.replace(/^["']|["']$/g, '');
    } else if (meta.includes('boolean')) {
      field = { name, type: 'boolean', required, help: desc };
      if (defRaw) field.defaultValue = defRaw === 'true';
    } else if (meta.includes('number') || meta.includes('integer')) {
      field = { name, type: 'number', required, help: desc };
      const num = defRaw ? Number(defRaw) : NaN;
      if (Number.isFinite(num)) field.defaultValue = num;
    } else if (meta.includes('object') || meta.includes('array')) {
      field = { name, type: 'json', required, help: desc };
    } else {
      field = { name, type: 'string', required, help: desc };
      if (defRaw) field.defaultValue = defRaw.replace(/^["']|["']$/g, '');
    }
    out.push(field);
  }
  return out;
}

/** 清理表单值：空字符串/undefined 不提交；数字字段转回 number。 */
function buildSettings(values: Record<string, unknown>, fields: ToolField[], rawJson: string): string {
  if (!fields.length) {
    const raw = rawJson.trim();
    if (!raw) return '{}';
    try {
      return JSON.stringify(JSON.parse(raw));
    } catch {
      return '{}';
    }
  }
  const obj: Record<string, unknown> = {};
  for (const f of fields) {
    const value = values[f.name];
    if (value === undefined || value === null || value === '') continue;
    if (f.type === 'json' && typeof value === 'string') {
      try {
        obj[f.name] = JSON.parse(value);
      } catch {
        obj[f.name] = value;
      }
    } else {
      obj[f.name] = value;
    }
  }
  return JSON.stringify(obj);
}

export default function SnapOtter() {
  const { message } = App.useApp();
  const [params, setParams] = useSearchParams();
  const [section, setSection] = useState<string>(() => params.get('section') || 'image');
  const [activeKey, setActiveKey] = useState<string>(() => {
    const s = params.get('section');
    const t = params.get('tool');
    return s && t ? `${s}/${t}` : '';
  });
  const [file, setFile] = useState<File | null>(null);
  const [fileList, setFileList] = useState<UploadFile[]>([]);
  const [running, setRunning] = useState(false);
  const [storageOpen, setStorageOpen] = useState(false);
  const [result, setResult] = useState<Record<string, unknown> | null>(null);
  const [recent, setRecent] = useState<RecentRef[]>(readRecent);
  const [rawJson, setRawJson] = useState('{}');
  const [form] = Form.useForm();
  const firstSync = useRef(true);

  const { data: status } = useQuery({
    queryKey: ['so-status'],
    queryFn: async () => {
      const r = await fetch('/api/snapotter/status', { credentials: 'include' });
      if (!r.ok) throw new Error('状态不可用');
      return (await r.json()) as SoStatus;
    },
    staleTime: 30_000,
    retry: false,
  });

  const {
    data: toolData,
    isLoading: toolsLoading,
    refetch,
  } = useQuery({
    queryKey: ['so-tools'],
    queryFn: async () => {
      const r = await fetch('/api/snapotter/tools', { credentials: 'include' });
      if (!r.ok) throw new Error('工具目录不可用');
      return (await r.json()) as { tools: SoTool[] };
    },
    staleTime: 300_000,
    retry: false,
  });

  const tools = useMemo(() => toolData?.tools ?? [], [toolData]);
  const toolIndex = useMemo(
    () => new Map(tools.map((t) => [`${t.section}/${t.id}`, t])),
    [tools],
  );
  const counts = useMemo(() => {
    const map: Record<string, number> = {};
    tools.forEach((t) => {
      map[t.section] = (map[t.section] ?? 0) + 1;
    });
    return map;
  }, [tools]);

  const active = activeKey ? toolIndex.get(activeKey) ?? null : null;
  const fields = useMemo(() => parseToolFields(active?.settingsHint), [active?.settingsHint]);

  // 来自统一语料的深链接：/snapotter?section=image&tool=resize
  useEffect(() => {
    const s = params.get('section');
    const t = params.get('tool');
    if (!t || !tools.length) return;
    const hit = tools.find((x) => x.id === t && (!s || x.section === s));
    if (!hit) return;
    setActiveKey(`${hit.section}/${hit.id}`);
    if (firstSync.current) {
      if (s) setSection(s);
      firstSync.current = false;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params, tools]);

  // 切换工具时重置文件、结果与表单
  useEffect(() => {
    setFile(null);
    setFileList([]);
    setResult(null);
    setRawJson('{}');
    const defaults: Record<string, unknown> = {};
    for (const f of fields) {
      if (f.defaultValue !== undefined) defaults[f.name] = f.defaultValue;
    }
    form.resetFields();
    form.setFieldsValue(defaults);
  }, [activeKey, fields, form]);

  const selectTool = (key: string) => {
    const tool = toolIndex.get(key);
    if (!tool) return;
    setActiveKey(key);
    setSection(tool.section);
    const next = new URLSearchParams(params);
    next.set('section', tool.section);
    next.set('tool', tool.id);
    setParams(next, { replace: true });
  };

  const changeSection = (value: string) => {
    setSection(value);
    const first = tools.find((t) => t.section === value);
    if (first) selectTool(`${first.section}/${first.id}`);
    else {
      const next = new URLSearchParams(params);
      next.set('section', value);
      next.delete('tool');
      setParams(next, { replace: true });
    }
  };

  const rememberRecent = (tool: SoTool) => {
    const next = [{ section: tool.section, id: tool.id }, ...recent.filter((x) => !(x.section === tool.section && x.id === tool.id))].slice(0, 8);
    setRecent(next);
    try {
      localStorage.setItem(RECENT_KEY, JSON.stringify(next));
    } catch {
      /* 本地存储不可用时忽略 */
    }
  };

  const toolOptions = useMemo(() => {
    const list = section === 'all' ? tools : tools.filter((t) => t.section === section);
    const groups = new Map<string, SoTool[]>();
    for (const t of list) {
      const arr = groups.get(t.section) ?? [];
      arr.push(t);
      groups.set(t.section, arr);
    }
    return [...groups.entries()].map(([sec, arr]) => ({
      label: `${sectionMeta(sec).label} · ${arr.length}`,
      options: arr.map((t) => {
        const meta = toolMeta(t.section, t.id, t.name, t.description);
        return { value: `${t.section}/${t.id}`, label: meta.name };
      }),
    }));
  }, [tools, section]);

  const uploadProps = {
    accept: active?.accept && /\./.test(active.accept) ? active.accept : undefined,
    maxCount: 1,
    fileList,
    beforeUpload: (f: File) => {
      if (f.size > 200 * 1024 * 1024) {
        message.warning('文件超过 200 MB 上限');
        return Upload.LIST_IGNORE;
      }
      setFile(f);
      setFileList([{ uid: f.name, name: f.name, size: f.size, status: 'done' } as UploadFile]);
      setResult(null);
      return false;
    },
    onRemove: () => {
      setFile(null);
      setFileList([]);
      setResult(null);
    },
  };

  const run = async () => {
    if (!active || !file) {
      message.warning('请先选择工具并上传文件');
      return;
    }
    let values: Record<string, unknown> = {};
    try {
      values = await form.validateFields();
    } catch {
      return;
    }
    setRunning(true);
    setResult(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('settings_json', buildSettings(values, fields, rawJson));
      const csrf = readCookie('labspace_csrf');
      const r = await fetch(
        `/api/snapotter/run?section=${encodeURIComponent(active.section)}&tool_id=${encodeURIComponent(active.id)}`,
        {
          method: 'POST',
          credentials: 'include',
          headers: csrf ? { 'X-CSRF-Token': csrf } : undefined,
          body: fd,
        },
      );
      const body = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(typeof body?.detail === 'string' ? body.detail : `处理失败（${r.status}）`);
      setResult(body);
      rememberRecent(active);
      message.success('处理完成');
    } catch (e) {
      message.error(e instanceof Error ? e.message : '处理失败');
    } finally {
      setRunning(false);
    }
  };

  const activeMeta = active ? toolMeta(active.section, active.id, active.name, active.description) : null;
  const downloadUrl =
    (result?.downloadUrl as string | undefined) ??
    (result?.outputUrl as string | undefined) ??
    (result?.url as string | undefined) ??
    '';
  const jobId = (result?.jobId as string | undefined) ?? (result?.job_id as string | undefined) ?? '';
  const originalSize = result?.originalSize as number | undefined;
  const processedSize = result?.processedSize as number | undefined;

  const renderResult = () => {
    if (running) {
      return (
        <Flex vertical gap={12} align="center" style={{ padding: '48px 0' }}>
          <Spin indicator={<LoadingOutlined spin />} />
          <Typography.Text type="secondary">正在处理，请稍候…</Typography.Text>
        </Flex>
      );
    }
    if (result) {
      return (
        <Flex vertical gap={14}>
          <Alert type="success" showIcon title="处理完成" />
          <Flex gap={10} align="center" wrap>
            <Tag color="green" icon={<CheckCircleOutlined />}>
              {activeMeta?.name ?? '处理结果'}
            </Tag>
            <Button
              type="primary"
              icon={<DownloadOutlined />}
              disabled={!downloadUrl}
              href={downloadUrl ? `/api/snapotter/download?url=${encodeURIComponent(downloadUrl)}` : undefined}
              target="_blank"
              rel="noopener noreferrer"
            >
              下载结果
            </Button>
            <Button
              onClick={() => {
                setFile(null);
                setFileList([]);
                setResult(null);
              }}
            >
              再处理一个
            </Button>
          </Flex>
          <Flex gap={12} wrap>
            {typeof originalSize === 'number' && (
              <Tag variant="filled">原始 {formatSize(originalSize)}</Tag>
            )}
            {typeof processedSize === 'number' && (
              <Tag variant="filled">输出 {formatSize(processedSize)}</Tag>
            )}
            {typeof originalSize === 'number' && typeof processedSize === 'number' && originalSize > 0 && (
              <Tag color={processedSize <= originalSize ? 'green' : 'default'} variant="filled">
                体积 {processedSize >= originalSize ? '+' : ''}
                {(((processedSize - originalSize) / originalSize) * 100).toFixed(1)}%
              </Tag>
            )}
            {jobId && <Typography.Text code copyable style={{ fontSize: 12 }}>{jobId}</Typography.Text>}
          </Flex>
        </Flex>
      );
    }
    return (
      <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无处理结果" />
    );
  };

  const extra = (
    <Space size={8} wrap>
      {status ? (
        <Tag color={status.up ? 'success' : 'error'} icon={status.up ? <CheckCircleOutlined /> : undefined}>
          {status.up ? `服务在线 · ${status.toolCount} 个工具` : `服务离线 · ${status.detail}`}
        </Tag>
      ) : (
        <Tag>检测中</Tag>
      )}
      <Button size="small" icon={<ReloadOutlined />} onClick={() => refetch()}>
        刷新目录
      </Button>
    </Space>
  );

  return (
    <PageShell
      title="文件工坊"
      extra={extra}
    >
      {status && !status.up && (
        <Alert
          type="warning"
          showIcon
          title="文件处理服务当前不可用"
          description={`门户后端连不上 ${status.baseUrl}（${status.detail}）。请在 ${currentHost()} 上检查 lab-snapotter 容器状态。`}
        />
      )}

      <Card size="small" title="选择分类" styles={{ body: { padding: 12 } }}>
        <div className="d509-filter-scroll">
          <Segmented
            value={section}
            onChange={(v) => changeSection(String(v))}
            options={[
              { value: 'all', label: `全部 ${tools.length}` },
              ...SECTION_ORDER.filter((s) => counts[s]).map((s) => ({
                value: s,
                label: (
                  <Space size={4}>
                    {SECTION_ICON[s]}
                    {sectionMeta(s).label} {counts[s]}
                  </Space>
                ),
              })),
            ]}
          />
        </div>
      </Card>

      <Row gutter={[16, 16]}>
        <Col xs={24} lg={9}>
          <Card size="small" title="选择工具" styles={{ body: { padding: 14 } }}>
            {toolsLoading ? (
              <Flex justify="center" style={{ padding: 32 }}>
                <Spin />
              </Flex>
            ) : (
              <Flex vertical gap={12}>
                <Select
                  showSearch={{ optionFilterProp: 'label' }}
                  allowClear
                  value={activeKey || undefined}
                  onChange={(v) => (v ? selectTool(String(v)) : setActiveKey(''))}
                  placeholder="搜索或选择工具（共 243 个）"
                  aria-label="搜索或选择工具"
                  options={toolOptions}
                  style={{ width: '100%' }}
                />
                {active ? (
                  <>
                    <Flex gap={8} align="center" wrap>
                      <Tag color={sectionMeta(active.section).color} style={{ margin: 0 }}>
                        {sectionMeta(active.section).label}
                      </Tag>
                      <Typography.Text strong>{activeMeta?.name}</Typography.Text>
                    </Flex>
                    <Typography.Paragraph type="secondary" style={{ margin: 0, fontSize: 12.5 }}>
                      {activeMeta?.desc || active.description || sectionMeta(active.section).hint}
                    </Typography.Paragraph>
                  </>
                ) : null}

                {active && fields.length > 0 ? (
                  <Form form={form} layout="vertical" requiredMark={false} style={{ marginTop: 2 }}>
                    {fields.map((f) => {
                      let control: ReactNode;
                      if (f.type === 'boolean') control = <Switch />;
                      else if (f.type === 'number') control = <InputNumber style={{ width: '100%' }} />;
                      else if (f.type === 'select') {
                        control = (
                          <Select
                            options={(f.options ?? []).map((o) => ({ value: o, label: o }))}
                            placeholder="选择"
                          />
                        );
                      } else if (f.type === 'json') {
                        control = <Input.TextArea rows={3} style={{ fontFamily: 'ui-monospace, monospace', fontSize: 12 }} placeholder="{ }" />;
                      } else {
                        control = <Input placeholder={f.help ? '' : '输入值'} />;
                      }
                      return (
                        <Form.Item
                          key={f.name}
                          name={f.name}
                          label={FIELD_LABEL_CN[f.name] ?? f.name}
                          valuePropName={f.type === 'boolean' ? 'checked' : 'value'}
                          rules={f.required ? [{ required: true, message: `请填写 ${f.name}` }] : undefined}
                          extra={f.help ? <span style={{ fontSize: 11.5 }}>{f.help}</span> : undefined}
                          style={{ marginBottom: 12 }}
                        >
                          {control}
                        </Form.Item>
                      );
                    })}
                  </Form>
                ) : active ? (
                  <Collapse
                    ghost
                    size="small"
                    items={[
                      {
                        key: 'json',
                        label: (
                          <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
                            该工具使用自定义参数（可选）
                          </Typography.Text>
                        ),
                        children: (
                          <Flex vertical gap={8}>
                            {active.settingsHint ? (
                              <Typography.Text type="secondary" style={{ fontSize: 11.5, whiteSpace: 'pre-wrap' }}>
                                {active.settingsHint}
                              </Typography.Text>
                            ) : (
                              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                                此工具无需额外参数，直接上传文件运行即可。
                              </Typography.Text>
                            )}
                            <Input.TextArea
                              rows={3}
                              value={rawJson}
                              onChange={(e) => setRawJson(e.target.value)}
                              placeholder='{"key": "value"}'
                              style={{ fontFamily: 'ui-monospace, monospace', fontSize: 12 }}
                            />
                          </Flex>
                        ),
                      },
                    ]}
                  />
                ) : null}

                {recent.length > 0 && (
                  <Flex gap={6} wrap align="center">
                    <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                      最近使用
                    </Typography.Text>
                    {recent.map((ref) => {
                      const tool = toolIndex.get(`${ref.section}/${ref.id}`);
                      if (!tool) return null;
                      const meta = toolMeta(tool.section, tool.id, tool.name, tool.description);
                      return (
                        <Tag
                          key={`${ref.section}/${ref.id}`}
                          style={{ cursor: 'pointer', marginInlineEnd: 0 }}
                          onClick={() => selectTool(`${ref.section}/${ref.id}`)}
                        >
                          {meta.name}
                        </Tag>
                      );
                    })}
                  </Flex>
                )}
              </Flex>
            )}
          </Card>

          <Card size="small" title="选择文件" style={{ marginTop: 16 }} styles={{ body: { padding: 14 } }}>
            <Upload.Dragger {...uploadProps} disabled={!active || running}>
              <p className="ant-upload-drag-icon">
                <CloudUploadOutlined style={{ color: tokens.colorPrimary }} />
              </p>
              <p className="ant-upload-text">点击或拖拽文件到此处</p>
              <p className="ant-upload-hint">
                {file
                  ? `已选择：${file.name}（${formatSize(file.size)}）`
                  : `单个文件，最大 200 MB${active?.accept ? `；${active.accept}` : ''}`}
              </p>
            </Upload.Dragger>
            <Flex gap={8} align="center" style={{ marginTop: 12 }} wrap>
              <Button icon={<FileTextOutlined />} onClick={() => setStorageOpen(true)} disabled={!active || running}>
                从文件空间选择
              </Button>
              <Button
                type="primary"
                icon={<ThunderboltOutlined />}
                loading={running}
                disabled={!active || !file}
                onClick={() => void run()}
              >
                {running ? '处理中…' : '开始处理'}
              </Button>
              {file ? (
                <Button
                  type="text"
                  onClick={() => {
                    setFile(null);
                    setFileList([]);
                    setResult(null);
                  }}
                  disabled={running}
                >
                  清空
                </Button>
              ) : null}
            </Flex>
          </Card>
        </Col>

        <Col xs={24} lg={15}>
          <Card size="small" title="结果" styles={{ body: { padding: 16, minHeight: 280 } }}>
            {renderResult()}
          </Card>

          <Card size="small" title="常用工具" style={{ marginTop: 16 }} styles={{ body: { padding: 12 } }}>
            <Flex gap={8} wrap>
              {QUICK_PICKS.map((key) => {
                const tool = toolIndex.get(key);
                if (!tool) return null;
                const meta = toolMeta(tool.section, tool.id, tool.name, tool.description);
                return (
                  <Button
                    key={key}
                    size="small"
                    type={activeKey === key ? 'primary' : 'default'}
                    onClick={() => selectTool(key)}
                  >
                    {meta.name}
                  </Button>
                );
              })}
            </Flex>
          </Card>
        </Col>
      </Row>
      <FileStoragePickerModal
        open={storageOpen}
        onClose={() => setStorageOpen(false)}
        accept={SECTION_ACCEPT[active?.section ?? '']}
        title="从文件空间选择文件"
        onSelect={(pickedFile) => {
          setFile(pickedFile);
          setFileList([{ uid: pickedFile.name, name: pickedFile.name, size: pickedFile.size, status: 'done' } as UploadFile]);
          setResult(null);
        }}
      />
    </PageShell>
  );
}
