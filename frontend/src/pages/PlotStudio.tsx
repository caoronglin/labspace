import { lazy,Suspense,useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert, App, Badge, Button, Card, Descriptions, Drawer, Empty, Flex, Image, Input,
  Modal, Segmented, Select, Skeleton, Space, Spin, Table, Tag, Typography, Upload,
} from 'antd';
import {
  CopyOutlined, DeleteOutlined, DownloadOutlined,
  FileTextOutlined, FolderOpenOutlined, PlayCircleOutlined, ReloadOutlined, StopOutlined,
  CodeOutlined, BgColorsOutlined, DatabaseOutlined,
} from '@ant-design/icons';
import PageShell from '../components/PageShell';
import ParamPanel from '../components/plot/ParamPanel';
const PreviewChart=lazy(()=>import('../components/plot/PreviewChart'));
import { useParsedTable } from '../components/plot/useParsedTable';
import type { PlotHandoffPayload } from '../services/biotoolsGateway';
import { payloadParams,validatePlotInputs } from '../components/plot/plotParams';
import { type PlotChart, type PlotJob, type PlotSample } from '../services/api';
import { palette as uiPalette } from '../theme/palette';
import { useMvu, type Dispatch } from '../mvu/runtime';
import { createPlotStudioModel, updatePlotStudio, type PlotStudioCmd, type PlotStudioMsg } from '../mvu/plotStudioMvu';
import { plotGateway } from '../services/plotGateway';
import PlotColorModal from '../components/plot/PlotColorModal';
import FileStoragePickerModal from '../components/FileStoragePickerModal';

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

const PRESET_GLYPHS: Record<string, React.ReactNode> = {
  'bar-group': (
    <svg viewBox="0 0 64 40" width="64" height="40" aria-hidden>
      <rect x="6" y="20" width="12" height="16" rx="2" fill="#2B5CE6" />
      <rect x="21" y="12" width="12" height="24" rx="2" fill="#0B7F74" />
      <rect x="36" y="16" width="12" height="20" rx="2" fill="#2B5CE6" />
      <rect x="51" y="8" width="9" height="28" rx="2" fill="#0B7F74" />
    </svg>
  ),
  'line-trend': (
    <svg viewBox="0 0 64 40" width="64" height="40" aria-hidden>
      <polyline points="6,30 20,22 34,24 48,12 60,8" fill="none" stroke="#2B5CE6" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="20" cy="22" r="2.5" fill="#0B7F74" />
      <circle cx="48" cy="12" r="2.5" fill="#0B7F74" />
    </svg>
  ),
  'scatter-reg': (
    <svg viewBox="0 0 64 40" width="64" height="40" aria-hidden>
      <line x1="6" y1="32" x2="58" y2="8" stroke="#94a3b8" strokeWidth="1.5" strokeDasharray="3 2" />
      {[[10,28],[18,24],[22,29],[30,20],[36,22],[44,14],[52,12]].map(([x,y],i)=>
        <circle key={i} cx={x} cy={y} r="2.6" fill={i%2?'#0B7F74':'#2B5CE6'} />)}
    </svg>
  ),
  volcano: (
    <svg viewBox="0 0 64 40" width="64" height="40" aria-hidden>
      {[[8,30],[14,26],[20,32],[26,18],[32,28],[38,14],[44,10],[50,26],[56,30]].map(([x,y],i)=>
        <circle key={i} cx={x} cy={y} r="2.4" fill={y<20?(i%2?'#E64B35':'#2B5CE6'):'#94a3b8'} />)}
    </svg>
  ),
  heatmap: (
    <svg viewBox="0 0 64 40" width="64" height="40" aria-hidden>
      {[0,1,2].flatMap(r=>[0,1,2,3].map(c=>(
        <rect key={`${r}-${c}`} x={6+c*13} y={6+r*10} width="11" height="8" rx="1.5"
          fill={['#dbeafe','#93c5fd','#2B5CE6','#0B7F74'][(r*3+c)%4]} />
      )))}
    </svg>
  ),
};

export default function PlotStudio({embedded=false,handoff}: {embedded?:boolean;handoff?:PlotHandoffPayload} = {}) {
  const { message } = App.useApp();
  const [params,setParams] = useSearchParams();
  const [colorOpen, setColorOpen] = useState(false);
  const linkedColors = !embedded && params.get('panel') === 'colors';
  const closeColors = () => {
    setColorOpen(false);
    if (linkedColors) { const next = new URLSearchParams(params); next.delete('panel'); setParams(next,{replace:true}); }
  };
  const [dataFileOpen, setDataFileOpen] = useState(false);
  const [chartGroup,setChartGroup]=useState('');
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

  const metaQ = useQuery({ queryKey: ['plot-meta'], queryFn: plotGateway.meta, staleTime: 5 * 60_000, retry: false });
  const historyQ = useQuery({ queryKey: ['plot-jobs'], queryFn: plotGateway.jobs, enabled:tab==='history',refetchInterval:tab==='history'?30_000:false });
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
  useEffect(()=>{if(chart)setChartGroup(chart.group)},[chart?.group]);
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
    const parsed = handoff ?? plotGateway.consumeHandoff();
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
      dispatch({ type: 'INITIAL_SAMPLE', sample: initial, charts });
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
    return payloadParams({...values,title:title.trim()||'未命名图'}, { palette, width, height, customColors });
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

  const deferredData = useDeferredValue(dataText);
  const {table,parsing}=useParsedTable(deferredData);
  const validation=useMemo(()=>validatePlotInputs(chartId,table,values),[chartId,table,values]);
  const canRender = Boolean(chart) && deferredData === dataText && !parsing&&!validation;
  const busy = currentJob?.status === 'queued' || currentJob?.status === 'running';
  const png = currentJob?.outputs.find((o) => o.path.endsWith('.png'));

  function updateData(text: string) {
    dispatch({ type: 'SET_DATA', dataText: text, chart });
  }

  function openLog(id: string) {
    dispatch({ type: 'OPEN_LOG', jobId: id });
  }

  function selectJob(job: PlotJob) {
    dispatch({ type: 'SELECT_JOB', jobId: job.id });
  }

  const families=useMemo(()=>[...new Set(charts.map(c=>c.group))],[charts]);
  const chartOptions=useMemo(()=>charts.filter(c=>c.group===(chartGroup||chart?.group)).map(c=>({value:c.id,label:c.name})),[charts,chartGroup,chart?.group]);

  return (
    <PageShell
      embedded={embedded}
      title="绘图工作台"
      description="选择模板、准备数据、调整参数，再生成可导出的出版级图表。"
      extra={(
        <Space wrap>
          <Button size="small" icon={<BgColorsOutlined />} onClick={() => setColorOpen(true)}>配色</Button>
          <Button size="small" onClick={() => dispatch({ type: 'SET_TAB', tab: 'history' })}>历史任务</Button>
          <Button size="small" icon={<CodeOutlined />} onClick={() => dispatch({ type: 'SET_API_OPEN', open: true })}>接口与方法</Button>
        </Space>
      )}
    >
      {metaQ.isError ? (
        <Alert
          type="error"
          showIcon
          title="绘图模板加载失败"
          description={metaQ.error instanceof Error ? metaQ.error.message : '请检查服务状态后重试'}
          action={<Button size="small" onClick={() => void metaQ.refetch()}>重试</Button>}
        />
      ) : null}
      {metaQ.data?.libraries && !metaQ.data.libraries.ok && (
        <Alert
          type="warning"
          showIcon
          title="渲染环境不完整"
          description="部分图表的服务端渲染环境不可用，请联系管理员。"
        />
      )}

      <div className="d509-plot-quick"><Typography.Text strong>示例快速开始</Typography.Text><div className="d509-plot-gallery" aria-label="常用图表一键开始">
        {PRESETS.map((p) => (
          <button
            key={p.key}
            type="button"
            className={`d509-plot-preset${activePreset === p.key ? ' is-active' : ''}`}
            aria-pressed={activePreset === p.key}
            onClick={() => applyPreset(p)}
          >
            <span className="d509-plot-preset-icon">{PRESET_GLYPHS[p.key]}</span>
            <span className="d509-plot-preset-label">{p.label}</span>
          </button>
        ))}
      </div></div>

      <div className="d509-plot-workbench">
        <div className="d509-plot-input">
          <Card
            size="small"
            className="d509-plot-settings"
            title={<Space size={8}>模板与数据</Space>}
            styles={{ body: { padding: 14 } }}
          >
            <Flex vertical gap={12}>
              <div>
                <Typography.Text strong>1 · 绘图任务</Typography.Text>
                <Select aria-label="图表任务分类" value={chartGroup||chart?.group} options={families.map(group=>({value:group,label:group}))} onChange={group=>{setChartGroup(group);const first=charts.find(c=>c.group===group);if(first&&chart?.group!==group)pickChart(first.id)}} style={{width:'100%',marginTop:4}}/>
                <Typography.Text type="secondary" style={{fontSize:12}}>图表类型</Typography.Text>
                <Select value={chartId} onChange={pickChart} options={chartOptions} loading={metaQ.isPending} style={{width:'100%',marginTop:4}} aria-label="图表模板"/>
                {chart&&<Typography.Paragraph type="secondary" style={{margin:'6px 0 0'}}>{chart.description} <Tag>输入：{chart.columns}</Tag></Typography.Paragraph>}
              </div>
              <div>
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>图表标题（同时用于成品）</Typography.Text>
                <Input
                  value={title}
                  onChange={(e) => dispatch({ type: 'SET_TITLE', title: e.target.value })}
                  placeholder="例：处理组生长量"
                  maxLength={80}
                  aria-label="图表标题"
                  style={{ marginTop: 4 }}
                />
              </div>
              <div className="d509-plot-data-box">
                <Flex justify="space-between" align="center" wrap gap={6}>
                  <Typography.Text strong style={{ fontSize: 13 }}>
                    2 · 数据源 {chartId==='tree'?(values.newick?'· Newick 已填写':'· 未填写'):parsing?'· 正在解析':table.totalRows ? `· ${table.totalRows.toLocaleString()} 行 × ${table.headers.length} 列` : '· 未载入'}
                  </Typography.Text>
                  <Tag style={{ marginInlineEnd: 0 }}>{sampleId ? '示例' : (table.totalRows ? '自定义' : '未选择')}</Tag>
                </Flex>
                {table.headers.length ? (
                  <div className="d509-plot-cols">
                    {table.headers.slice(0, 10).map((h) => <code key={h}>{h}</code>)}
                    {table.headers.length > 10 ? <code>+{table.headers.length - 10}</code> : null}
                  </div>
                ) : null}
                <Space size={6} wrap style={{ marginTop: 8 }}>
                  <Button size="small" icon={<DatabaseOutlined />} onClick={() => dispatch({ type: 'SET_DATA_OPEN', open: true })}>
                    示例 / 粘贴数据
                  </Button>
                  <Button size="small" icon={<FolderOpenOutlined />} onClick={() => setDataFileOpen(true)}>
                    从文件空间选择
                  </Button>
                </Space>
              </div>

              {!parsing&&validation&&<Alert type="info" showIcon title={validation}/>}
              <Typography.Text type="secondary">先确认数据列，再调整参数。实时预览不会提交服务器任务。</Typography.Text>
            </Flex>
          </Card>
        </div>
        <div className="d509-plot-params" id="plot-parameter-panel">
          <Card size="small" title={<Space size={8}>3 · 数据映射与输出设置</Space>} styles={{body:{padding:12}}}>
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
          <Button block onClick={() => {dispatch({type:'SET_TAB',tab:'preview'});document.getElementById('plot-preview-panel')?.scrollIntoView({block:'start',behavior:'instant'});}}>查看预览</Button>
          </Card>
        </div>

        <div className="d509-plot-preview" id="plot-preview-panel">
          <Card
            size="small"
            title={<Space size={8}>预览与生成</Space>}
                        styles={{ body: { padding: 16, minHeight: 420 } }}
          >
            <Flex vertical gap={12} style={{marginBottom:12}}>
              <Segmented block value={tab} onChange={(v)=>dispatch({type:'SET_TAB',tab:String(v)})}
                options={[{value:'preview',label:'实时预览'},{value:'server',label:'成品'},{value:'history',label:'历史任务'}]}/>
              <Flex wrap align="center" justify="space-between" gap={8}>
                <Flex wrap gap={6} align="center">
                  {currentJob && <Badge status={STATUS_META[currentJob.status].color as never} text={STATUS_META[currentJob.status].text} />}
                  <Button size="small" onClick={()=>document.getElementById('plot-parameter-panel')?.scrollIntoView({block:'start',behavior:'instant'})}>调整参数</Button>
                  <Button size="small" icon={<ReloadOutlined/>} onClick={()=>tab==='history'?void historyQ.refetch():jobId&&void queryClient.invalidateQueries({queryKey:['plot-job',jobId]})}>刷新</Button>
                </Flex>
                {busy ? <Button danger icon={<StopOutlined/>} loading={cancelM.isPending} onClick={()=>cancelM.mutate()}>取消渲染</Button> :
                  <Button type="primary" icon={<PlayCircleOutlined/>} loading={createM.isPending} disabled={!canRender} onClick={()=>createM.mutate()}>渲染并保存</Button>}
              </Flex>
            </Flex>
            {metaQ.isPending ? (
              <Skeleton active title={{ width: '36%' }} paragraph={{ rows: 9 }} />
            ) : (
            <>
            {tab === 'preview' && (
              <Flex vertical gap={10}>
                <Typography.Text strong style={{ fontSize: 15 }}>{title || '未命名图'}</Typography.Text>
                {table.totalRows>table.rows.length && <Alert type="info" showIcon title={`实时预览仅显示前 ${table.rows.length.toLocaleString()} 行，服务端使用完整数据。`}/>}
                {parsing?<Spin description="正在后台解析表格…"><div style={{height:220}}/></Spin>:validation?<Empty description={validation} image={Empty.PRESENTED_IMAGE_SIMPLE}/>:<Suspense fallback={<Skeleton active/>}><PreviewChart chartId={chartId} table={table} values={values} palette={palette} customColors={customColors}/></Suspense>}
              </Flex>
            )}
            {tab === 'server' && (
              <Flex vertical gap={12}>
                {!currentJob && (
                  <Empty description="提交任务后，这里会显示出版级渲染结果">
                    <Button type="primary" onClick={() => createM.mutate()} loading={createM.isPending} disabled={!canRender}>立即渲染</Button>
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
                          style={{ maxWidth: '100%', borderRadius: 8, background: '#fff' }}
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
                scroll={{x:480}}
                columns={[
                  {
                    title: '任务', dataIndex: 'title',
                    render: (text: string, row) => (
                      <Space orientation="vertical" size={0}>
                        <Typography.Link onClick={() => selectJob(row)}>{text}</Typography.Link>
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
                        <Button size="small" type="text" icon={<PlayCircleOutlined />} onClick={() => selectJob(row)} />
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
            </>
            )}
          </Card>
        </div>
      </div>

      <Modal
        title="数据源"
        width={720}
        open={dataOpen}
        onCancel={() => dispatch({ type: 'SET_DATA_OPEN', open: false })}
        destroyOnHidden
        footer={<Button type="primary" onClick={() => dispatch({ type: 'SET_DATA_OPEN', open: false })}>完成</Button>}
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
          <Flex gap={8} wrap align="center">
            <Button
              icon={<FolderOpenOutlined />}
              onClick={() => {
                dispatch({ type: 'SET_DATA_OPEN', open: false });
                setDataFileOpen(true);
              }}
            >
              从文件空间选择
            </Button>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              首行为列名，最大 8 MiB
            </Typography.Text>
          </Flex>
          <Input.TextArea
            value={chartId==='tree'?String(values.newick??''):dataText}
            onChange={(e) => {
              updateData(e.target.value);
            }}
            rows={12}
            style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: 12 }}
            placeholder={chartId === 'tree' ? '树图只需在参数中填写 Newick，可留空。' : 'gene,value,group\nA,1.2,WT\nB,1.8,WT'}
          />
          <Upload.Dragger
            accept={chartId==='tree'?'.nwk,.newick,.tree,.txt':'.csv,.tsv,.txt'}
            showUploadList={false}
            beforeUpload={(file) => {
              if (file.size > 8 * 1024 * 1024) {
                message.error('文件超过 8 MiB');
                return Upload.LIST_IGNORE;
              }
              file.text().then((text) => {
                updateData(text);
                message.success(`已载入 ${file.name}`);
              }).catch(() => message.error('无法读取数据文件'));
              return false;
            }}
            style={{ padding: 4 }}
          >
            <p className="ant-upload-text" style={{ fontSize: 13 }}>上传 CSV / TSV</p>
            <p className="ant-upload-hint" style={{ fontSize: 12 }}>首行为列名，最大 8 MiB</p>
          </Upload.Dragger>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {table.rows.length
              ? `${table.totalRows.toLocaleString()} 行 × ${table.headers.length} 列 · ${table.headers.slice(0,12).join(' / ')}`
              : '粘贴表格或上传文件后，右侧即时预览。'}
          </Typography.Text>
        </Flex>
      </Modal>

      <Drawer
        title="运行日志"
        size={640}
        open={logOpen}
        onClose={() => dispatch({ type: 'CLOSE_LOG' })}
        extra={<Button size="small" icon={<ReloadOutlined />} onClick={() => jobId && openLog(jobId)} disabled={!jobId}>刷新</Button>}
      >
        <pre style={{ whiteSpace: 'pre-wrap', fontSize: 12, lineHeight: 1.6 }}>{logText}</pre>
      </Drawer>

      <FileStoragePickerModal
        open={dataFileOpen}
        onClose={() => setDataFileOpen(false)}
        accept=".csv,.tsv,.txt"
        maxBytes={8 * 1024 * 1024}
        title="从文件空间选择数据文件"
        onSelect={(pickedFile) => {
          if (pickedFile.size > 8 * 1024 * 1024) {
            message.error('文件超过 8 MiB');
            return;
          }
          void pickedFile.text().then(updateData).catch(()=>message.error('无法读取数据文件'));
        }}
      />

      <PlotColorModal
        open={colorOpen || linkedColors}
        onClose={closeColors}
        palette={palette}
        customColors={customColors}
        onApply={(nextPalette, colors) => {
          if (colors.length) {
            dispatch({ type: 'APPLY_URL_COLORS', colors, palette: nextPalette });
            message.success(`已应用自定义配色（${colors.length} 色）`);
          } else {
            dispatch({ type: 'CLEAR_CUSTOM_COLORS' });
            dispatch({ type: 'SET_PALETTE', palette: nextPalette });
            message.success(`已切换为 ${nextPalette.toUpperCase()} 色板`);
          }
        }}
      />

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
