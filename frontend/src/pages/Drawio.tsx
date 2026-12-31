import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  App,
  Button,
  Drawer,
  Empty,
  Flex,
  Grid,
  Image,
  Input,
  Listy,
  Modal,
  Popconfirm,
  Select,
  Tag,
  Tooltip,
  Typography,
  Upload,
} from 'antd';
import {
  DeleteOutlined,
  DownloadOutlined,
  EditOutlined,
  ExportOutlined,
  FileAddOutlined,
  FolderOpenOutlined,
  FullscreenOutlined,
  PictureOutlined,
  SaveOutlined,
  SyncOutlined,
} from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate,useSearchParams } from 'react-router-dom';
import { useThemeMode } from '../theme/ThemeContext';
import { api } from '../services/api';
import { errText } from '../utils/err';
import { formatDateTime, formatSize } from '../utils/format';
import PageShell from '../components/PageShell';
import NativeDiagramCanvas from '../components/diagrams/NativeDiagramCanvas';
import { EMPTY_DIAGRAM,readNativeXml,template,toDiagramXml,toDiagramSvg,type Diagram } from '../components/diagrams/model';

const EMPTY_TEMPLATE=(name:string)=>toDiagramXml(EMPTY_DIAGRAM,name);
const TEMPLATES = [
  { key: 'rnaseq', label: 'RNA-seq 转录组流程', steps: ['原始测序数据', 'FastQC 质控', 'HISAT2 比对', 'featureCounts 定量', 'DESeq2 差异分析'] },
  { key: 'bsaseq', label: 'BSA-seq 混池分析', steps: ['亲本重测序', '混池构建', '参考基因组比对', 'SNP / InDel 检测', '关联区间定位'] },
  { key: 'wgs', label: 'WGS 全基因组分析', steps: ['样本采集', '文库构建', '高通量测序', 'BWA 比对', '变异检测', 'VEP 注释'] },
  { key: 'qc', label: '数据质控流程', steps: ['原始数据', '去接头', '质量过滤', '污染检测', '合格数据'] },
  { key: 'design', label: '实验设计流程', steps: ['实验设计', '样本分组', '表型采集', '测序 / 表型', '统计分析'] },
];

interface ExportReply {
  format?: string;
  data?: string;
  xml?: string;
}

function decodeXml(reply: ExportReply): string {
  if (typeof reply.xml === 'string' && reply.xml.includes('<')) return reply.xml;
  const data = reply.data ?? '';
  const marker = data.indexOf(',');
  if (data.startsWith('data:') && marker > 0) {
    const meta = data.slice(0, marker);
    const body = data.slice(marker + 1);
    try {
      return meta.includes('base64') ? atob(body) : decodeURIComponent(body);
    } catch {
      return '';
    }
  }
  return '';
}

/** 默认走现有同源 draw.io；仅在明确选择时加载可无损表示的轻量画布。 */
export default function Drawio() {
  const { message,modal } = App.useApp();
  const { resolved } = useThemeMode();
  const screens=Grid.useBreakpoint();
  const qc = useQueryClient();
  const navigate=useNavigate();
  const [lastExport,setLastExport]=useState<string>();
  const [moreOpen,setMoreOpen]=useState(false);
  const [name, setName] = useState('未命名流程图');
  const [drawingId, setDrawingId] = useState<string>();
  const [dirty, setDirty] = useState(false);
  const [searchParams] = useSearchParams();
  const startNative = searchParams.get('engine') === 'native';
  const [ready, setReady] = useState(startNative);
  const [nativeGraph,setNativeGraph]=useState<Diagram|null>(startNative ? EMPTY_DIAGRAM : null);
  const nativeRef=useRef<Diagram|null>(nativeGraph);
  const [canvasKey,setCanvasKey]=useState(0);
  const [fullscreen, setFullscreen] = useState(false);
  const [preview, setPreview] = useState<string>();
  const [previewLoading, setPreviewLoading] = useState(false);
  const initialDrawing = useRef(searchParams.get('drawing'));
  // 旧「我的图形」页已并入本页：/drawings 重定向到 ?panel=drawings，旧收藏直接开面板
  const [listOpen, setListOpen] = useState(searchParams.get('panel') === 'drawings');
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);

  const frameRef = useRef<HTMLIFrameElement>(null);
  const frameReady = useRef(false);
  const awaitingInitial = useRef(Boolean(initialDrawing.current));
  const attachFrame = useCallback((frame:HTMLIFrameElement|null)=>{frameRef.current=frame;frameReady.current=false;},[]);
  const wrapRef = useRef<HTMLDivElement>(null);
  const xmlRef = useRef(EMPTY_TEMPLATE('未命名流程图'));
  const nameRef = useRef(name);
  const pendingXml = useRef<string | null>(null);
  const exportWaiter = useRef<((reply: ExportReply) => void) | null>(null);

  nameRef.current = name;

  // 走门户同源路径（nginx /apps/drawio/ 反代 8082）：浏览器只见门户入口，
  // postMessage 同源免跨域配置；draw.io 静态资源为相对路径引用，子路径可直接挂。
  const src = useMemo(
    () =>
      `/apps/drawio/?embed=1&proto=json&spin=1&lang=zh&ui=min&noSaveBtn=1&modified=unsavedChanges${resolved === 'dark' ? '&dark=1' : ''}`,
    [resolved],
  );
  const frameOrigin = useMemo(() => {
    try {
      return new URL(src,window.location.href).origin;
    } catch {
      return '';
    }
  }, [src]);

  const { data: drawings, isFetching } = useQuery({ queryKey: ['drawings'], queryFn: api.drawings });
  const drawingList = drawings?.drawings ?? [];

  const post = useCallback((payload: Record<string, unknown>) => {
    frameRef.current?.contentWindow?.postMessage(JSON.stringify(payload), frameOrigin);
  }, [frameOrigin]);

  const switchEngine=useCallback((xml:string,title:string,forceLegacy=false)=>{
    const native=forceLegacy?null:readNativeXml(xml);
    const wasNative=nativeRef.current!==null;
    nativeRef.current=native;
    setNativeGraph(native);
    setCanvasKey(v=>v+1);
    xmlRef.current=xml;pendingXml.current=null;
    if(native!==null){setReady(true);return;}
    if(!wasNative&&frameReady.current&&frameRef.current)post({action:'load',xml,title,autosave:1});
    else {setReady(false);pendingXml.current=xml;}
  },[post]);
  const loadXml=useCallback((xml:string,title:string)=>{switchEngine(xml,title,nativeRef.current===null);setDirty(false)},[switchEngine]);
  const changeGraph=(next:Diagram)=>{
    nativeRef.current=next;
    setNativeGraph(next);xmlRef.current=toDiagramXml(next,nameRef.current);setDirty(true);
  };

  const requestExport = useCallback(
    async (format: 'xml' | 'png' | 'svg'): Promise<ExportReply> => {
      if(nativeRef.current!==null){
        if(format==='xml')return {xml:toDiagramXml(nativeRef.current,nameRef.current)};
        return {data:'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(toDiagramSvg(nativeRef.current)),format:'svg'};
      }
      if (!ready) throw new Error('画布尚未就绪');
      return new Promise((resolve, reject) => {
        const timer = window.setTimeout(() => {
          exportWaiter.current = null;
          reject(new Error('画布响应超时'));
        }, 12000);
        exportWaiter.current = (reply) => {
          window.clearTimeout(timer);
          resolve(reply);
        };
        post({ action: 'export', format, spinKey: 'portal-export' });
      });
    },
    [post, ready],
  );

  const save=useMutation({
    mutationFn:async ({xml,title,id}:{xml:string;title:string;id?:string})=>{
      if(id){await api.updateDrawing(id,title,xml);return {id};}
      return api.saveDrawing(title,xml);
    },
    onSuccess:(result,variables)=>{
      setDrawingId(result.id);
      setDirty(xmlRef.current!==variables.xml||nameRef.current!==variables.title);
      message.success('已保存到我的图形');
      void qc.invalidateQueries({queryKey:['drawings']});
    },
    onError:(e:Error)=>message.error(`保存失败：${errText(e)}`)
  });
  const ensureXml=useCallback(async()=>{
    if(nativeRef.current!==null){
      const xml=toDiagramXml(nativeRef.current,nameRef.current);xmlRef.current=xml;return xml;
    }
    if(xmlRef.current&&!dirty)return xmlRef.current;
    const reply=await requestExport('xml');
    const xml=decodeXml(reply);
    if(!xml)throw new Error('未能确认画布内容，未保存');
    xmlRef.current=xml;return xml;
  },[dirty,requestExport]);
  const handleSave=async()=>{
    try {const xml=await ensureXml();save.mutate({xml,title:nameRef.current,id:drawingId})}
    catch(e){message.error(`保存失败：${errText(e)}`)}
  };
  const guardDiscard=(action:()=>void|Promise<void>)=>{
    if(save.isPending){message.info('正在保存，请稍后再切换图形');return;}
    if(!dirty){void action();return;}
    modal.confirm({title:'放弃当前未保存的修改？',content:'新建、导入或打开其他图形前，请先保存需要保留的修改。',okText:'放弃修改',cancelText:'继续编辑',okButtonProps:{danger:true},onOk:action});
  };
  useEffect(()=>{
    if(!dirty)return;
    const listener=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue=''};
    window.addEventListener('beforeunload',listener);return ()=>window.removeEventListener('beforeunload',listener);
  },[dirty]);
  const changeEngine=async()=>{
    try {
      const xml=await ensureXml();
      if(nativeRef.current!==null){switchEngine(xml,nameRef.current,true);message.info('已切换到 draw.io，原文件保持不变');}
      else if(readNativeXml(xml)){switchEngine(xml,nameRef.current);message.success('已切换到轻量画布');}
      else message.warning('此文件包含原生编辑器尚不支持的图形或格式，请继续使用 draw.io，避免丢失内容。');
    }catch(e){message.error(errText(e))}
  };

  const exportContent=async(id:string,xml:string,title:string)=>{
    try{return await api.exportDrawing(id,xml,title)}
    catch(e){
      if(!errText(e).includes('同名文件已存在'))throw e;
      return await new Promise<{path:string}>((resolve,reject)=>{
        modal.confirm({title:'覆盖个人目录中的同名图形？',content:'将替换现有导出文件，已保存的图形库不受影响。',okText:'覆盖导出',cancelText:'取消',okButtonProps:{danger:true},
          onOk:async()=>{const result=await api.exportDrawing(id,xml,title,true);resolve(result)},
          onCancel:()=>reject(new Error('已取消导出'))});
      });
    }
  };
  const exportToFiles=useMutation({
    mutationFn:async()=>{
      const xml=await ensureXml(),title=nameRef.current;let id=drawingId;
      if(!id){const result=await api.saveDrawing(title,xml);id=result.id;setDrawingId(id);setDirty(xmlRef.current!==xml||nameRef.current!==title);void qc.invalidateQueries({queryKey:['drawings']});}
      return exportContent(id,xml,title);
    },
    onSuccess:result=>{setLastExport(result.path);message.success('已导出到个人文件存储');void qc.invalidateQueries({queryKey:['files','users']});},
    onError:(e:Error)=>{if(e.message==='已取消导出')message.info(e.message);else message.error(`导出失败：${errText(e)}`)}
  });
  const downloadVector=()=>{
    if(nativeRef.current===null)return;
    const url=URL.createObjectURL(new Blob([toDiagramSvg(nativeRef.current)],{type:'image/svg+xml;charset=utf-8'}));
    const a=document.createElement('a');a.href=url;a.download=`${nameRef.current||'流程图'}.svg`;a.click();window.setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
  const showPreview = async () => {
    setPreviewLoading(true);
    try {
      const reply = await requestExport('svg');
      if (!reply.data) throw new Error('未返回图片');
      setPreview(reply.data);
    } catch (e) {
      message.error(`预览失败：${errText(e)}`);
    } finally {
      setPreviewLoading(false);
    }
  };

  const openDrawing = async (id?: string) => {
    setListOpen(false);
    if (!id) {
      setDrawingId(undefined);
      setName('未命名流程图');
      loadXml(EMPTY_TEMPLATE('未命名流程图'), '未命名流程图');
      return;
    }
    try {
      const row = await api.drawing(id);
      awaitingInitial.current=false;
      setDrawingId(row.id);
      setName(row.name.replace(/\.drawio$/i, ''));
      loadXml(row.content, row.name);
    } catch (e) {
      awaitingInitial.current=false;
      message.error(`打开失败：${errText(e)}`);
    }
  };

  const renameM = useMutation({
    mutationFn: ({ id, next }: { id: string; next: string }) => api.renameDrawing(id, next),
    onSuccess: (_, { id, next }) => {
      message.success('已重命名');
      setRenaming(null);
      // 重命名的是当前打开的那张：标题框也要跟着改，
      // 否则下一次「保存」会把旧名字又 PUT 回服务端，等于把重命名撤销了。
      if (id === drawingId) setName(next.replace(/\.drawio$/i, ''));
      void qc.invalidateQueries({ queryKey: ['drawings'] });
    },
    onError: (e: Error) => message.error(`重命名失败：${errText(e)}`),
  });

  const deleteM = useMutation({
    mutationFn: (id: string) => api.deleteDrawing(id),
    onSuccess: (_, id) => {
      message.success('已删除');
      // 删的就是当前正在编辑的那张：清掉 drawingId 让「保存」转成新建，
      // 否则下一次保存会去 PUT 一个已不存在的 id。
      if (id === drawingId) setDrawingId(undefined);
      void qc.invalidateQueries({ queryKey: ['drawings'] });
    },
    onError: (e: Error) => message.error(`删除失败：${errText(e)}`),
  });

  /** 列表里的「导出到个人目录」：内容得从服务端取，画布上只有当前打开的那个。 */
  const exportSaved=useMutation({
    mutationFn:async(row:{id:string;name:string})=>{
      const detail=await api.drawing(row.id);
      return exportContent(row.id,detail.content,detail.name);
    },
    onSuccess:result=>{setLastExport(result.path);message.success('已导出到个人文件存储');void qc.invalidateQueries({queryKey:['files','users']});},
    onError:(e:Error)=>{if(e.message==='已取消导出')message.info(e.message);else message.error(`导出失败：${errText(e)}`)}
  });

  const importFile = (file: File) => {
    guardDiscard(()=>{readImported(file)});
    return false;
  };
  const readImported = (file:File) => {
    if (file.size > 2 * 1024 * 1024) {
      message.error('文件过大（≤2MB）');
      return false;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result || '');
      if (/<!DOCTYPE|<!ENTITY|<script|javascript:/i.test(text)||(!text.includes('<mxfile') && !text.includes('<mxGraphModel'))) {
        message.error('不是有效的 draw.io 文件');
        return;
      }
      const nextName = file.name.replace(/\.(drawio|xml)$/i, '');
      setName(nextName);
      setDrawingId(undefined);
      loadXml(text, nextName);
      message.success('已载入图形');
    };
    reader.readAsText(file);
    return false;
  };

  useEffect(() => {
    const id = initialDrawing.current;
    if (!id) return;
    initialDrawing.current = null;
    void openDrawing(id);
    // 只在挂载时打开 URL 指定的图形
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onMessage = (ev: MessageEvent) => {
      if (!frameOrigin || ev.origin !== frameOrigin || ev.source!==frameRef.current?.contentWindow || nativeRef.current!==null) return;
      let msg: Record<string, unknown>;
      try {
        msg = typeof ev.data === 'string' ? JSON.parse(ev.data) : ev.data;
      } catch {
        return;
      }
      if (!msg || typeof msg !== 'object') return;
      if (msg.event === 'init') {
        frameReady.current=true;
        setReady(true);
        if(awaitingInitial.current)return;
        const xml = pendingXml.current ?? xmlRef.current;
        pendingXml.current = null;
        post({ action: 'load', xml, title: nameRef.current, autosave: 1 });
      } else if (msg.event === 'autosave' && typeof msg.xml === 'string') {
        xmlRef.current = msg.xml;
        setDirty(true);
      } else if (msg.event === 'save' && typeof msg.xml === 'string') {
        xmlRef.current = msg.xml;
        save.mutate({xml:msg.xml,title:nameRef.current,id:drawingId});
      } else if (msg.event === 'export') {
        const waiter = exportWaiter.current;
        exportWaiter.current = null;
        waiter?.(msg as ExportReply);
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [frameOrigin, post, save,drawingId]);

  useEffect(() => {
    const onChange = () => setFullscreen(document.fullscreenElement === wrapRef.current);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  const toggleFullscreen = async () => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    try{if(document.fullscreenElement)await document.exitFullscreen();else await wrap.requestFullscreen();}catch{message.info('当前环境不支持全屏');}
  };

  const compact=!screens.lg;
  const invoke=(fn:()=>void|Promise<void>)=>{setMoreOpen(false);void fn()};
  const nameField=<Input style={{width:compact?undefined:200,flex:compact?'1 1 140px':'0 1 200px',minWidth:0}} value={name}
     onChange={e=>{setName(e.target.value);setDirty(true)}} placeholder="图形名称" aria-label="图形名称" maxLength={64}/>;
  const saveButton=<Button type="primary" aria-label="保存图形" icon={<SaveOutlined/>} loading={save.isPending} onClick={handleSave}>保存</Button>;
  const libraryButton=<Button icon={<FolderOpenOutlined/>} onClick={()=>setListOpen(true)}>我的图形{drawingList.length?` · ${drawingList.length}`:''}</Button>;
  const newButton=<Button icon={<FileAddOutlined/>} onClick={()=>guardDiscard(()=>openDrawing())}>新建</Button>;
  const dirtyTag=<Tag color={dirty?'orange':'green'} style={{marginInlineEnd:0}}>{dirty?'未保存':ready?'已就绪':'加载中'}</Tag>;
  const fileLink=lastExport?<Button type="link" size={compact?'small':'middle'} onClick={()=>{const parts=lastExport.split('/');parts.pop();navigate(`/files?source=users&dir=${encodeURIComponent(parts.join('/'))}&focus=${encodeURIComponent(lastExport)}`)}}>定位导出文件</Button>:null;
  const secondaryActions=<>
    <Button onClick={()=>invoke(changeEngine)} disabled={!ready&&dirty}>{nativeGraph!==null?'切换到 draw.io':'切换到轻量画布'}</Button>
    {nativeGraph!==null&&<Button icon={<DownloadOutlined/>} onClick={()=>invoke(downloadVector)}>SVG 矢量图</Button>}
    <Button aria-label="预览图片" icon={<PictureOutlined/>} loading={previewLoading} onClick={()=>invoke(showPreview)}>预览图片</Button>
    <Button aria-label="导出到个人目录" icon={<DownloadOutlined/>} loading={exportToFiles.isPending} onClick={()=>invoke(()=>exportToFiles.mutate())}>导出到个人目录</Button>
    <Upload accept=".drawio,.xml,text/xml,application/xml" showUploadList={false} beforeUpload={file=>{setMoreOpen(false);return importFile(file)}}>
      <Button icon={<SyncOutlined/>}>导入图形</Button>
    </Upload>
    <Button icon={<FullscreenOutlined/>} aria-label={fullscreen?'退出全屏':'全屏'} onClick={()=>invoke(toggleFullscreen)}>{fullscreen?'退出全屏':'全屏画布'}</Button>
    <Button icon={<ExportOutlined/>} aria-label="在新窗口打开 draw.io" href="/apps/drawio/?lang=zh" target="_blank" rel="noreferrer" onClick={()=>setMoreOpen(false)}>新窗口打开 draw.io</Button>
  </>;
  const toolbar=compact?<Flex vertical gap={7} style={{width:'100%',minWidth:0}}>
    <Flex align="center" gap={8}>{nameField}{saveButton}</Flex>
    <Flex wrap align="center" gap={6}>{newButton}{libraryButton}<Button aria-label="更多图形操作" onClick={()=>setMoreOpen(true)}>更多操作</Button>{dirtyTag}{fileLink}</Flex>
  </Flex>:<Flex gap={8} wrap align="center">
    {nameField}<Select style={{width:168}} value={drawingId} placeholder="打开我的图形" aria-label="打开我的图形" allowClear loading={isFetching}
      onChange={v=>guardDiscard(()=>openDrawing(v))} options={drawingList.map(d=>({value:d.id,label:d.name}))}/>
    {libraryButton}{newButton}{saveButton}{dirtyTag}{secondaryActions}{fileLink}
  </Flex>;

  const canvas = (
    <div
      ref={wrapRef}
      style={{
        position: 'relative',
        height: fullscreen ? '100dvh' : nativeGraph!==null?'auto':'calc(100dvh - 210px)',
        minHeight: nativeGraph!==null?420:520,
        border: '1px solid var(--d509-border-soft)',
        borderRadius: fullscreen ? 0 : 12,
        overflow: nativeGraph!==null?'auto':'hidden',
        background: 'var(--ant-color-bg-container, #fff)',
      }}
    >
      {nativeGraph!==null?<NativeDiagramCanvas key={canvasKey} graph={nativeGraph} onChange={changeGraph}/>:<>
      {!ready && (
        <Flex align="center" justify="center" style={{ position: 'absolute', inset: 0, zIndex: 1 }}>
          <Typography.Text type="secondary">正在加载 draw.io 画布…</Typography.Text>
        </Flex>
      )}
      <iframe
        key={src}
        ref={attachFrame}
        src={src}
        title="draw.io 流程图编辑器"
        style={{ display: 'block', width: '100%', height: '100%', border: 0 }}
        allow="clipboard-read; clipboard-write; fullscreen"
        allowFullScreen
      /></>}
    </div>
  );

  const templates = (
    <Flex gap={6} wrap>
      {TEMPLATES.map((t) => (
        <Button
          key={t.key}
          size="small"
          type="text"
          onClick={() => guardDiscard(()=>{
            setName(t.label);setDrawingId(undefined);loadXml(toDiagramXml(template(t.steps),t.label),t.label);setDirty(true);
          })}
        >
          {t.label}
        </Button>
      ))}
    </Flex>
  );

  const drawingListPanel = (
    <Drawer
      title="我的图形"
      size={screens.sm?520:'100%'}
      open={listOpen}
      onClose={() => setListOpen(false)}
      extra={<Button type="primary" onClick={() => guardDiscard(()=>openDrawing())}>新建图形</Button>}
    >
      {isFetching && !drawingList.length ? (
        <Empty description="加载中…" image={Empty.PRESENTED_IMAGE_SIMPLE} />
      ) : drawingList.length === 0 ? (
        <Empty description="还没有保存的图形：画完点「保存」，就会出现在这里" />
      ) : (
        <Listy
          items={drawingList}
          rowKey="id"
          height={Math.min(drawingList.length * (screens.sm?84:112), 560)}
          itemRender={(d: { id: string; name: string; size: number; updated_at: string }) => (
            <Flex gap={12} wrap align="center" justify="space-between" style={{ padding: '8px 4px' }}>
              <div style={{ minWidth: 0, flex:"1 1 120px" }}>
                <Typography.Text strong ellipsis style={{ display: 'block' }}>
                  {d.name}
                </Typography.Text>
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  {formatDateTime(d.updated_at)} · {formatSize(d.size)}
                </Typography.Text>
              </div>
              <Flex gap={4} wrap align="center">
                <Button size="small" onClick={() => guardDiscard(()=>openDrawing(d.id))}>继续编辑</Button>
                <Tooltip title="重命名">
                  <Button
                    size="small"
                    icon={<EditOutlined />}
                    onClick={() => setRenaming({ id: d.id, name: d.name })}
                  />
                </Tooltip>
                <Tooltip title="导出到个人目录">
                  <Button
                    size="small"
                    icon={<DownloadOutlined />}
                    loading={exportSaved.isPending && exportSaved.variables?.id === d.id}
                    onClick={() => exportSaved.mutate(d)}
                  />
                </Tooltip>
                <Tooltip title="下载 .drawio">
                  <Button size="small" icon={<ExportOutlined />} aria-label={`下载 ${d.name}`} href={`/api/drawings/${d.id}/download`} />
                </Tooltip>
                <Popconfirm title="删除该图形？" onConfirm={() => deleteM.mutate(d.id)}>
                  <Button size="small" danger type="text" icon={<DeleteOutlined />} />
                </Popconfirm>
              </Flex>
            </Flex>
          )}
        />
      )}
      <Typography.Text type="secondary" style={{ fontSize: 12, display: 'block', marginTop: 12 }}>
        「导出到个人目录」会把 .drawio 写入个人目录的 drawio/ 下，可在文件空间里继续管理；
        「下载」直接取服务端保存的那一份。
      </Typography.Text>
    </Drawer>
  );

  return (
    <>
      <PageShell
        title="流程图设计工作台"
        description={nativeGraph!==null?'原生流程图画布 · 本地编辑节点、连接与实验模板':'draw.io 流程图编辑器 · 保留原有图形格式'}
        extra={toolbar}
      >
        <Flex vertical gap={10}>
          {templates}
          {canvas}
        </Flex>
      </PageShell>
      {drawingListPanel}
      {moreOpen&&<Drawer title="图形操作" open placement="bottom" size={Math.min(460,Math.round(window.innerHeight*.8))} onClose={()=>setMoreOpen(false)}>
        <Flex gap={8} vertical>{secondaryActions}</Flex>
      </Drawer>}
      <Modal
        open={Boolean(renaming)}
        title="重命名图形"
        okText="保存"
        cancelText="取消"
        confirmLoading={renameM.isPending}
        onOk={() => renaming && renameM.mutate({ id: renaming.id, next: renaming.name })}
        onCancel={() => setRenaming(null)}
      >
        <Input
          value={renaming?.name ?? ''}
          onChange={(e) => setRenaming((prev) => (prev ? { ...prev, name: e.target.value } : prev))}
          maxLength={64}
        />
      </Modal>
      <Modal
        open={Boolean(preview)}
        title={name}
        footer={null}
        width={900}
        onCancel={() => setPreview(undefined)}
        styles={{ body: { padding: 12, textAlign: 'center' } }}
      >
        {preview ? <Image src={preview} alt={name} style={{ maxHeight: '72vh' }} /> : null}
      </Modal>
    </>
  );
}