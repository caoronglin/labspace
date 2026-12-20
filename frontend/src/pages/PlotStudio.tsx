import { useCallback, useEffect, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert, App, Badge, Button, Descriptions, Drawer, Empty, Flex, Image, Input,
  Modal, Segmented, Select, Space, Spin, Table, Tag, Typography, Upload,
} from 'antd';
import {
  CopyOutlined, DeleteOutlined, DownloadOutlined,
  FileTextOutlined, FolderOpenOutlined, PlayCircleOutlined, ReloadOutlined, StopOutlined,
  CodeOutlined, BgColorsOutlined, DatabaseOutlined,
} from '@ant-design/icons';
import PageShell from '../components/PageShell';
import ParamPanel from '../components/plot/ParamPanel';
import PreviewChart from '../components/plot/PreviewChart';
import { parseTable } from '../components/plot/plotTable';
import { payloadParams } from '../components/plot/plotParams';
import { type PlotChart, type PlotJob, type PlotSample } from '../services/api';
import { palette as uiPalette } from '../theme/palette';
import { useMvu, type Dispatch } from '../mvu/runtime';
import { createPlotStudioModel, updatePlotStudio, type PlotStudioCmd, type PlotStudioMsg } from '../mvu/plotStudioMvu';
import { plotGateway } from '../services/plotGateway';

const STATUS_META: Record<PlotJob['status'], { color: string; text: string }> = {
  queued: { color: 'default', text: '排队中' },
  running: { color: 'processing', text: '渲染中' },
  succeeded: { color: 'success', text: '已完成' },
  failed: { color: 'error', text: '失败' },
  cancelled: { color: 'warning', text: '已取消' },
};

function formatTime(value: number): string {
  if (!value) return '—';
  return new Date(value).toLocaleString('zh-CN', { hour12: false });
}

/**
 * 一键预设：把「常用组合」做成按钮。
 *
 * 用户的原话是「太麻烦」：以前要选模板 → 想清楚 x/y/group 填哪些列 → 提交。
 * 这几个组合覆盖了实验室八成需求，点一下就把示例数据 + 参数一次填好并进实时预览。
 */
const PRESETS: { key: string; label: string; chart: string; sample: string }[] = [
  { key: 'bar-group', label: '柱状 · 分组', chart: 'bar', sample: 'bar-growth' },
  { key: 'line-trend', label: '折线 · 趋势', chart: 'line', sample: 'line-dose' },
  { key: 'scatter-reg', label: '散点 · 回归', chart: 'scatter', sample: 'scatter-cor' },
  { key: 'volcano', label: '火山图', chart: 'volcano', sample: 'volcano-deg' },
  { key: 'heatmap', label: '热图', chart: 'heatmap', sample: 'heatmap-matrix' },
];

export default function PlotStudio() {
  const { message } = App.useApp();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const queryClient = useQueryClient();

  const runCmd = useCallback(async (cmd: PlotStudioCmd, dispatch: Dispatch<PlotStudioMsg>) => {
    if (cmd.type === 'FETCH_LOG') {
      try {
        const text = await plotGateway.fetchLog(cmd.jobId);
        dispatch({ type: 'LOG_LOADED', text });
      } catch (err) {
        dispatch({ type: 'LOG_LOADED', text: `读取日志失败：${(err as Error).message}` });
      }
    }
  }, []);

  const [model, dispatch] = useMvu(createPlotStudioModel, updatePlotStudio, runCmd);
  const {
    chartId, title, dataText, sampleId, values, palette, width, height,
    customColors, jobId, tab, logOpen, logText, apiOpen, dataOpen, activePreset,
  } = model;

  const metaQ = useQuery({ queryKey: ['plot-meta'], queryFn: plotGateway.meta, staleTime: 5 * 60_000 });
  const historyQ = useQuery({ queryKey: ['plot-jobs'], queryFn: plotGateway.jobs, refetchInterval: 30_000 });
  const jobQ = useQuery({
    queryKey: ['plot-job', jobId],
    queryFn: () => plotGateway.job(jobId as string),
    enabled: Boolean(jobId),
    refetchInterval: (query) => {
      const status = query.state.data?.status;
      return status === 'queued' || status === 'running' ? 1_500 : false;
    },
  });

  const charts = metaQ.data?.charts ?? [];
  const samples = metaQ.data?.samples ?? [];
  const chart = useMemo(() => charts.find((c) => c.id === chartId), [charts, chartId]);
  const currentJob = jobQ.data;

  // 从「配色搭配」带色板过来：/plot?colors=%23hex,%23hex
  useEffect(() => {
    const raw = params.get('colors');
    const list = raw
      ? raw.split(',').map((c) => c.trim()).filter((c) => /^#[0-9a-fA-F]{3,8}$/.test(c))
      : [];
    const p = params.get('palette') || undefined;
    if (list.length || p) {
      dispatch({ type: 'APPLY_URL_COLORS', colors: list, palette: p });
      if (list.length) message.info(`已载入配色搭配中的 ${list.length} 个颜色`);
    }
  }, [params, dispatch, message]);

  // 从「生信工具（TBtools / BioXMD / 建树）」一键联动带入绘图数据
  useEffect(() => {
    const parsed = plotGateway.consumeHandoff();
    if (!parsed) return;
    const nextData = (parsed.csv || parsed.newick).trim();
    dispatch({ type: 'APPLY_HANDOFF', title: parsed.title, chart: parsed.chart, data: nextData });
    message.success(`已从生信工具载入「${parsed.title || parsed.chart}」数据`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (model.pendingHandoff && charts.length) {
      dispatch({ type: 'HYDRATE_HANDOFF_PARAMS', charts });
    }
  }, [charts, model.pendingHandoff, dispatch]);

  useEffect(() => {
    if (model.handoffLoaded) return;
    const initial = samples.find((s) => s.chart === 'bar');
    if (initial && !dataText) {
      dispatch({ type: 'LOAD_SAMPLE', sample: initial, charts });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [samples.length]);

  function pickChart(id: string) {
    dispatch({ type: 'PICK_CHART', id, charts });
  }

  /**
   * 应用预设：数据、模板、参数、标题一次填好，并直接切到实时预览。
   */
  function applyPreset(preset: (typeof PRESETS)[number]) {
    const sample = samples.find((s) => s.id === preset.sample);
    if (!sample) {
      message.info('示例数据还没加载完成，已先切到对应模板');
      pickChart(preset.chart);
      return;
    }
    dispatch({ type: 'LOAD_SAMPLE', sample, charts, presetKey: preset.key });
  }

  function loadSample(sample: PlotSample) {
    dispatch({ type: 'LOAD_SAMPLE', sample, charts });
  }

  function setValue(key: string, value: unknown) {
    dispatch({ type: 'SET_PARAM', key, value });
  }

  function payloadParamsOf() {
    return payloadParams(values, { palette, width, height, customColors });
  }

  const createM = useMutation({
    mutationFn: () =>
      plotGateway.create({
        title: title.trim() || '未命名图',
        chart: chartId,
        data: dataText,
        sample: sampleId,
        params: payloadParamsOf(),
      }),
    onSuccess: (job) => {
      dispatch({ type: 'JOB_CREATED', jobId: job.id });
      message.success('任务已提交，正在渲染');
      queryClient.invalidateQueries({ queryKey: ['plot-jobs'] });
    },
    onError: (err: Error) => message.error(`提交失败：${err.message}`),
  });

  const cancelM = useMutation({
    mutationFn: () => plotGateway.cancel(jobId as string),
    onSuccess: () => {
      message.info('已取消任务');
      queryClient.invalidateQueries({ queryKey: ['plot-job', jobId] });
      queryClient.invalidateQueries({ queryKey: ['plot-jobs'] });
    },
  });

  const removeM = useMutation({
    mutationFn: (id: string) => plotGateway.remove(id),
    onSuccess: (_, id) => {
      dispatch({ type: 'JOB_REMOVED', jobId: id });
      message.success('已删除');
      queryClient.invalidateQueries({ queryKey: ['plot-jobs'] });
    },
    onError: (err: Error) => message.error(`删除失败：${err.message}`),
  });

  const table = useMemo(() => parseTable(dataText), [dataText]);
  const busy = currentJob?.status === 'queued' || currentJob?.status === 'running';
  const png = currentJob?.outputs.find((o) => o.path.endsWith('.png'));

  function openLog(id: string) {
    dispatch({ type: 'OPEN_LOG', jobId: id });
  }

  function useJob(job: PlotJob) {
    dispatch({ type: 'SELECT_JOB', jobId: job.id });
  }

  const chartOptions = useMemo(() => {
    const groups = new Map<string, PlotChart[]>();
    for (const c of charts) {
      const list = groups.get(c.group) ?? [];
      list.push(c);
      groups.set(c.group, list);
    }
    return [...groups.entries()].map(([label, list]) => ({
      label,
      options: list.map((c) => ({ value: c.id, label: `${c.name} · ${c.library}` })),
    }));
  }, [charts]);

  return (
    <PageShell
      title="绘图工作台"
      description="模板化科研绘图：点预设一键出图，浏览器内用 AntV 预览，Go 核心调度 Python 渲染出版级 PNG / SVG / PDF。"
      extra={(
        <Space wrap>
          <Button size="small" icon={<BgColorsOutlined />} onClick={() => navigate('/colors')}>配色搭配</Button>
          <Button size="small" icon={<DatabaseOutlined />} onClick={() => navigate('/genomes')}>公共基因组</Button>
          <Button size="small" icon={<FolderOpenOutlined />} onClick={() => navigate('/files')}>文件空间</Button>
          <Button size="small" icon={<CodeOutlined />} onClick={() => dispatch({ type: 'SET_API_OPEN', open: true })}>Agent 调用</Button>
        </Space>
      )}
    >
      {metaQ.data?.libraries && !metaQ.data.libraries.ok && (
        <Alert
          type="warning"
          showIcon
          title="渲染环境不完整"
          description={metaQ.data.libraries.error || 'Python 绘图库缺失，部分图表可能不可用。'}
        />
      )}

      <Flex vertical gap={12}>
        {/* 预设放在最上面：新用户不用先想清楚 x/y 该填哪列，
            点一下就得到一份能看、能改的图。 */}
        <Flex gap={6} wrap align="center">
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>一键出图</Typography.Text>
          {PRESETS.map((p) => (
            <Button
              key={p.key}
              size="small"
              type={activePreset === p.key ? 'primary' : 'default'}
              onClick={() => applyPreset(p)}
            >
              {p.label}
            </Button>
          ))}
        </Flex>
        {/* 工具栏吸顶：预览区很长时，「渲染并保存」不应被滚出视野 */}
        <div
          style={{
            position: 'sticky',
            top: 8,
            zIndex: 6,
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
          }}
        >
        <Flex
          gap={8}
          wrap
          align="center"
          style={{
            padding: '8px 10px',
            border: '1px solid var(--d509-border-soft)',
            borderRadius: 12,
            background: 'var(--ant-color-bg-container, #fff)',
            boxShadow: 'var(--d509-shadow-sm, 0 1px 2px rgba(16, 24, 40, 0.06))',
          }}
        >
          <Input
            variant="borderless"
            value={title}
            onChange={(e) => dispatch({ type: 'SET_TITLE', title: e.target.value })}
            placeholder="图表标题"
            maxLength={80}
            style={{ flex: '1 1 180px', minWidth: 160, paddingInline: 6, fontWeight: 600, fontSize: 15 }}
          />
          <Select
            value={chartId}
            onChange={pickChart}
            options={chartOptions}
            style={{ width: 230 }}
            popupMatchSelectWidth={340}
            aria-label="图表模板"
          />
          <Button icon={<DatabaseOutlined />} onClick={() => dispatch({ type: 'SET_DATA_OPEN', open: true })}>
            数据{table.rows.length ? ` · ${table.rows.length} 行` : ''}
          </Button>
          <Button
            type="primary"
            icon={<PlayCircleOutlined />}
            loading={createM.isPending}
            onClick={() => createM.mutate()}
          >
            渲染并保存
          </Button>
          {busy && (
            <Button danger icon={<StopOutlined />} loading={cancelM.isPending} onClick={() => cancelM.mutate()}>
              取消
            </Button>
          )}
        </Flex>
          {/* 模板说明常驻在工具栏下方：此前只在「参数与样式」抽屉里能看到，
              选完模板后基本靠猜数据列与适用场景 */}
          {chart ? (
            <Flex gap={8} wrap align="center" style={{ paddingInline: 4 }}>
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                {chart.description}
              </Typography.Text>
              <Tag variant="filled" style={{ marginInlineEnd: 0 }}>
                数据列 {chart.columns}
              </Tag>
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                · {chart.library}
              </Typography.Text>
            </Flex>
          ) : null}
        </div>

        <ParamPanel
          chart={chart}
          chartId={chartId}
          table={table}
          values={values}
          onValueChange={setValue}
          palette={palette}
          palettes={metaQ.data?.palettes ?? ['npg']}
          onPaletteChange={(next) => dispatch({ type: 'SET_PALETTE', palette: next })}
          size={{ width, height }}
          onSizeChange={(next) => dispatch({ type: 'SET_SIZE', width: next.width, height: next.height })}
          customColors={customColors}
          onClearCustomColors={() => dispatch({ type: 'CLEAR_CUSTOM_COLORS' })}
        />

        <Flex
          vertical
          style={{
            flex: 1,
            minWidth: 0,
            minHeight: 520,
            border: '1px solid var(--d509-border-soft)',
            borderRadius: 12,
            background: 'var(--ant-color-bg-container, #fff)',
            overflow: 'hidden',
          }}
        >
          <Flex
            gap={8}
            wrap
            align="center"
            justify="space-between"
            style={{ padding: '8px 12px', borderBottom: '1px solid var(--d509-border-soft)' }}
          >
            <Segmented
              size="small"
              value={tab}
              onChange={(v) => dispatch({ type: 'SET_TAB', tab: String(v) })}
              options={[
                { value: 'preview', label: '实时预览' },
                { value: 'server', label: '成品' },
                { value: 'history', label: `历史${historyQ.data?.items.length ? ` ${historyQ.data.items.length}` : ''}` },
              ]}
            />
            <Space size={6} wrap>
              {currentJob && (
                <Badge status={STATUS_META[currentJob.status].color as never} text={STATUS_META[currentJob.status].text} />
              )}
              <Button
                size="small"
                icon={<ReloadOutlined />}
                onClick={() => {
                  if (tab === 'history') void historyQ.refetch();
                  else if (jobId) void queryClient.invalidateQueries({ queryKey: ['plot-job', jobId] });
                }}
              >
                刷新
              </Button>
            </Space>
          </Flex>

          <div style={{ flex: 1, minHeight: 0, overflow: 'auto', padding: 12 }}>
            {tab === 'preview' && (
              <Flex vertical gap={8} style={{ height: '100%' }}>
                <PreviewChart chartId={chartId} table={table} values={values} />
                <Typography.Text type="secondary" style={{ fontSize: 12, textAlign: 'center' }}>
                  AntV 实时预览用于快速校对数据结构；出版级细节以「成品」中的服务端渲染为准。
                </Typography.Text>
              </Flex>
            )}
            {tab === 'server' && (
              <Flex vertical gap={12}>
                {!currentJob && (
                  <Empty description="提交任务后，这里会显示出版级渲染结果">
                    <Button type="primary" onClick={() => createM.mutate()} loading={createM.isPending}>立即渲染</Button>
                  </Empty>
                )}
                {currentJob && (
                  <>
                    <Descriptions size="small" column={2} items={[
                      { key: 't', label: '标题', children: currentJob.title },
                      { key: 'c', label: '模板', children: chartName(charts, currentJob.chart) },
                      { key: 's', label: '状态', children: <Tag color={STATUS_META[currentJob.status].color}>{STATUS_META[currentJob.status].text}</Tag> },
                      { key: 'u', label: '更新', children: formatTime(currentJob.updated_at) },
                      { key: 'm', label: '信息', span: 2, children: currentJob.message || '—' },
                    ]} />
                    {busy && (
                      <Flex justify="center" style={{ padding: 24 }}>
                        <Spin description="Python 正在渲染…">
                          <div style={{ width: 180, height: 60 }} />
                        </Spin>
                      </Flex>
                    )}
                    {png && (
                      <Flex justify="center">
                        <Image
                          src={plotGateway.fileUrl(currentJob.id, png.path)}
                          alt={currentJob.title}
                          style={{ width: 'min(100%, 1080px)', borderRadius: 8, background: '#fff' }}
                        />
                      </Flex>
                    )}
                    {currentJob.outputs.length > 0 && (
                      <Space wrap>
                        {currentJob.outputs.map((o) => (
                          <Button
                            key={o.path}
                            size="small"
                            icon={<DownloadOutlined />}
                            href={plotGateway.fileUrl(currentJob.id, o.path, true)}
                            target="_blank"
                          >
                            {o.path.split('.').pop()?.toUpperCase()} · {(o.size / 1024).toFixed(0)} KB
                          </Button>
                        ))}
                        <Button size="small" icon={<FileTextOutlined />} onClick={() => openLog(currentJob.id)}>运行日志</Button>
                        <Button size="small" icon={<CopyOutlined />} onClick={() => copyShareLink(currentJob, message)}>复制图片链接</Button>
                      </Space>
                    )}
                    {currentJob.status === 'failed' && (
                      <Alert type="error" showIcon title="渲染失败" description={currentJob.message} action={
                        <Button size="small" onClick={() => openLog(currentJob.id)}>查看日志</Button>
                      } />
                    )}
                  </>
                )}
              </Flex>
            )}
            {tab === 'history' && (
              <Table<PlotJob>
                size="small"
                rowKey="id"
                dataSource={historyQ.data?.items ?? []}
                loading={historyQ.isLoading}
                pagination={{ pageSize: 8, size: 'small' }}
                columns={[
                  {
                    title: '任务', dataIndex: 'title',
                    render: (text: string, row) => (
                      <Space orientation="vertical" size={0}>
                        <Typography.Link onClick={() => useJob(row)}>{text}</Typography.Link>
                        <Typography.Text type="secondary" style={{ fontSize: 12 }}>{chartName(charts, row.chart)} · {formatTime(row.created_at)}</Typography.Text>
                      </Space>
                    ),
                  },
                  {
                    title: '状态', dataIndex: 'status', width: 96,
                    render: (s: PlotJob['status']) => <Tag color={STATUS_META[s].color}>{STATUS_META[s].text}</Tag>,
                  },
                  {
                    title: '操作', key: 'actions', width: 150,
                    render: (_, row) => (
                      <Space size={2}>
                        <Button size="small" type="text" icon={<PlayCircleOutlined />} onClick={() => useJob(row)} />
                        {row.outputs.some((o) => o.path.endsWith('.png')) && (
                          <Button
                            size="small" type="text" icon={<DownloadOutlined />}
                            href={plotGateway.fileUrl(row.id, row.outputs.find((o) => o.path.endsWith('.png'))!.path, true)}
                          />
                        )}
                        <Button size="small" type="text" icon={<FileTextOutlined />} onClick={() => openLog(row.id)} />
                        <Button
                          size="small" type="text" danger icon={<DeleteOutlined />}
                          loading={removeM.isPending && removeM.variables === row.id}
                          onClick={() => removeM.mutate(row.id)}
                        />
                      </Space>
                    ),
                  },
                ]}
              />
            )}
          </div>
        </Flex>
      </Flex>

      <Drawer
        title="数据源"
        size={460}
        open={dataOpen}
        onClose={() => dispatch({ type: 'SET_DATA_OPEN', open: false })}
        extra={<Button type="primary" onClick={() => dispatch({ type: 'SET_DATA_OPEN', open: false })}>完成</Button>}
      >
        <Flex vertical gap={12}>
          {samples.length > 0 && (
            <Select
              value={sampleId}
              placeholder="载入示例数据"
              allowClear
              style={{ width: '100%' }}
              onChange={(v) => {
                const item = samples.find((x) => x.id === v);
                if (item) loadSample(item);
                else dispatch({ type: 'CLEAR_SAMPLE' });
              }}
              options={samples.map((x) => ({ value: x.id, label: `${x.name} · ${chartName(charts, x.chart)}` }))}
            />
          )}
          <Input.TextArea
            value={dataText}
            onChange={(e) => {
              dispatch({ type: 'SET_DATA', dataText: e.target.value });
            }}
            autoSize={{ minRows: 14, maxRows: 24 }}
            style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: 12 }}
            placeholder={chartId === 'tree' ? '树图只需在参数中填写 Newick，可留空。' : 'gene,value,group\nA,1.2,WT\nB,1.8,WT'}
          />
          <Upload.Dragger
            accept=".csv,.tsv,.txt"
            showUploadList={false}
            beforeUpload={(file) => {
              if (file.size > 8 * 1024 * 1024) {
                message.error('文件超过 8 MiB');
                return Upload.LIST_IGNORE;
              }
              file.text().then((text) => {
                dispatch({ type: 'SET_DATA', dataText: text });
                message.success(`已载入 ${file.name}`);
              });
              return false;
            }}
            style={{ padding: 4 }}
          >
            <p className="ant-upload-text" style={{ fontSize: 13 }}>上传 CSV / TSV</p>
            <p className="ant-upload-hint" style={{ fontSize: 12 }}>首行为列名，最大 8 MiB</p>
          </Upload.Dragger>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {table.rows.length
              ? `${table.rows.length} 行 × ${table.headers.length} 列 · ${table.headers.join(' / ')}`
              : '粘贴表格或上传文件后，右侧即时预览。'}
          </Typography.Text>
        </Flex>
      </Drawer>

      <Drawer
        title="运行日志"
        size={640}
        open={logOpen}
        onClose={() => dispatch({ type: 'CLOSE_LOG' })}
        extra={<Button size="small" icon={<ReloadOutlined />} onClick={() => jobId && openLog(jobId)} disabled={!jobId}>刷新</Button>}
      >
        <pre style={{ whiteSpace: 'pre-wrap', fontSize: 12, lineHeight: 1.6 }}>{logText}</pre>
      </Drawer>

      <Modal
        title="Agent / 脚本调用"
        open={apiOpen}
        onCancel={() => dispatch({ type: 'SET_API_OPEN', open: false })}
        footer={<Button onClick={() => dispatch({ type: 'SET_API_OPEN', open: false })}>关闭</Button>}
        width={720}
      >
        <Typography.Paragraph>
          绘图工作台是纯 JSON API，Agent 可直接调用（需要当前用户的会话 Cookie 与 CSRF）。
          提交后轮询 <Typography.Text code>GET /api/next/v1/plot/jobs/&lt;id&gt;</Typography.Text>，
          成品在 <Typography.Text code>outputs[].path</Typography.Text>，通过
          <Typography.Text code>/file?path=</Typography.Text> 下载。
        </Typography.Paragraph>
        <pre style={{ background: uiPalette.neutral.n75, padding: 12, borderRadius: 8, fontSize: 12, overflow: 'auto' }}>{`POST /api/next/v1/plot/jobs
Content-Type: application/json
X-CSRF-Token: <labspace_csrf>

{
  "title": "处理组生长量",
  "chart": "bar",
  "data": "category,value,group\\nControl,12.4,WT\\nLow-N,10.1,WT",
  "params": {"x":"category","y":"value","group":"group","palette":"npg"},
  "wait": true
}`}</pre>
        <Typography.Paragraph type="secondary" style={{ marginBottom: 0 }}>
          可选模板：{charts.map((c) => c.id).join('、')}；`wait:true` 最多等待 60 秒，适合 Agent 一次取回结果。
        </Typography.Paragraph>
      </Modal>
    </PageShell>
  );
}
function chartName(charts: PlotChart[], id: string): string {
  return charts.find((c) => c.id === id)?.name ?? id;
}

async function copyShareLink(job: PlotJob, message: ReturnType<typeof App.useApp>['message']) {
  const png = job.outputs.find((o) => o.path.endsWith('.png'));
  if (!png) return;
  const url = `${window.location.origin}${plotGateway.fileUrl(job.id, png.path)}`;
  try {
    await navigator.clipboard.writeText(url);
    message.success('图片链接已复制');
  } catch {
    message.error('复制失败');
  }
}
