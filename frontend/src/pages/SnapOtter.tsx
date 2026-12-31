import {useEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import {Link,useSearchParams} from 'react-router-dom';
import {Alert,App,Button,Card,Collapse,Drawer,Empty,Flex,Form,Grid,Input,InputNumber,Pagination,Select,Spin,Switch,Tag,Typography,Upload} from 'antd';
import {useQuery} from '@tanstack/react-query';
import {ArrowDownOutlined,ArrowUpOutlined,CloudUploadOutlined,DeleteOutlined,DownloadOutlined,FileTextOutlined,ReloadOutlined,StarFilled,StarOutlined,ThunderboltOutlined} from '@ant-design/icons';
import PageShell from '../components/PageShell';
import FileStoragePickerModal from '../components/FileStoragePickerModal';
import {readCookie} from '../services/api';
import {SECTION_META,toolMeta} from './snapotterCatalog';
import {formatSize} from '../utils/format';
import {useAuth} from '../app/AuthContext';
import {buildWorkshopSettings,fieldDefaults,optionLabel,parseWorkshopFields,workshopTask,type WorkshopField} from '../components/workshopFields';

interface SoTool {section:string;id:string;name:string;description:string;accept?:string;settingsHint?:string;inputMode?:'single'|'multiple'|'unsupported';minFiles?:number;maxFiles?:number;unsupportedReason?:string}
interface SoStatus {configured:boolean;up:boolean;detail:string;toolCount:number}
const SECTIONS=['image','pdf','files','video','audio'];
const ACCEPT:Record<string,string>={image:'.png,.jpg,.jpeg,.webp,.bmp,.gif,.tif,.tiff,.svg,.heic,.avif',pdf:'.pdf',files:'.docx,.doc,.xlsx,.xls,.pptx,.ppt,.csv,.tsv,.md,.txt,.html,.json,.xml,.zip,.epub',video:'.mp4,.mov,.mkv,.avi,.webm,.m4v,.gif',audio:'.mp3,.wav,.flac,.ogg,.m4a,.aac,.wma'};
const PICKS=['image/compress','image/resize','image/ocr','pdf/merge-pdf','pdf/compress-pdf','files/word-to-pdf','video/video-to-gif','audio/mp3-to-wav'];
const TASKS=['全部任务','格式转换','合并与拆分','尺寸与压缩','识别与提取','增强与修饰','编辑与其他'];
const MAX=200*1024*1024;
const keyOf=(t:SoTool)=>t.section+'/'+t.id;
const sectionLabel=(s:string)=>SECTION_META[s]?.label??'其他工具';
const localKey=(account:string,kind:string)=>'d509.workshop.'+kind+':'+encodeURIComponent(account);
function prefs(account:string,kind:string):string[]{try{if(!account)return [];const arr=JSON.parse(localStorage.getItem(localKey(account,kind))||'[]');return Array.isArray(arr)?arr.filter(x=>typeof x==='string').slice(0,16):[]}catch{return []}}
function savePrefs(account:string,kind:string,values:string[]){try{if(account)localStorage.setItem(localKey(account,kind),JSON.stringify(values.slice(0,16)))}catch{}}
async function request<T>(url:string,options?:RequestInit):Promise<T>{const response=await fetch(url,{credentials:'include',...options});const data=await response.json().catch(()=>({}));if(!response.ok)throw Error(typeof data.detail==='string'?data.detail:'请求未成功（'+response.status+'）');return data as T;}
const jobOf=(r:Record<string,unknown>|null)=>String(r?.jobId||r?.job_id||'');
const resultStatus=(r:Record<string,unknown>|null)=>String(r?.status||r?.state||'').toLowerCase();
function resultLinks(r:Record<string,unknown>|null):{url:string;name:string}[]{
 const found=new Map<string,string>();
 const visit=(value:unknown,depth=0)=>{if(!value||typeof value!=='object'||depth>6)return;
  if(Array.isArray(value)){value.slice(0,128).forEach(v=>visit(v,depth+1));return;}
  const row=value as Record<string,unknown>;
  for(const key of ['downloadUrl','outputUrl','download_url','output_url','url']){
   const url=row[key];if(typeof url==='string'&&url&&!found.has(url))found.set(url,String(row.filename||row.fileName||row.name||''));
  }
  for(const key of ['result','outputs','files','output'])visit(row[key],depth+1);
 };visit(r);
 return [...found.entries()].map(([url,name])=>({url,name}));
}
const resultLink=(r:Record<string,unknown>|null)=>resultLinks(r)[0]?.url??'';
function resultText(r:Record<string,unknown>|null):string {if(!r)return '';for(const k of ['text','content','extractedText','transcription'])if(typeof r[k]==='string')return String(r[k]);if(r.result&&typeof r.result==='object')return resultText(r.result as Record<string,unknown>);return ''}
const isFailed=(r:Record<string,unknown>|null)=>r?.success===false||['failed','error','cancelled','canceled','unknown'].includes(resultStatus(r));
const isDone=(r:Record<string,unknown>|null)=>!isFailed(r)&&(['completed','complete','success','succeeded','done','finished'].includes(resultStatus(r))||Boolean(resultLink(r)||resultText(r))&&!['queued','pending','processing','running','in_progress'].includes(resultStatus(r)));
function capability(t:SoTool){
 // Compatibility with an older portal backend: only verified legacy single-file
 // tools may run. Explicit multi-input tools require the new schema/route.
 if(t.inputMode)return {mode:t.inputMode,min:t.minFiles??1,max:t.maxFiles??1};
 if(/merge-|collage|stitch|compose|bulk-rename|compare|erase-object|sign-pdf|create-zip|watermark-image|find-duplicates|sprite-sheet|replace-audio|burn-subtitles|embed-subtitles|images-to-video|qr-generate|barcode-generate|html-to-image|passport-photo|image-to-pdf|image-to-base64|(?:jpg|png|heic|tiff|webp|gif|eps)-to-pdf/.test(t.id))return {mode:'unsupported',min:0,max:0};
 return {mode:'single',min:1,max:1};
}
function allowedFiles(t?:SoTool){if(!t)return '';if(['replace-audio','burn-subtitles','embed-subtitles'].includes(t.id))return ACCEPT.video+','+ACCEPT.audio+',.srt,.vtt,.ass';if(t.id==='images-to-video')return ACCEPT.image;if(t.id==='create-zip')return '';const ex=t.accept?.match(/\.[a-z0-9]{2,5}\b/gi);return ex?.length?ex.join(','):ACCEPT[t.section]||''}
function Field({field,path=[]}:{field:WorkshopField;path?:string[]}){
 const name=[...path,field.name];
 if(field.type==='object'&&field.children?.length)return <Card size="small" title={field.label} className="d509-workshop-object">{field.children.map(child=><Field key={child.name} field={child} path={name}/>)}</Card>;
 let control:ReactNode;
 if(field.type==='boolean')control=<Switch aria-label={field.label}/>;
 else if(field.type==='number')control=<InputNumber aria-label={field.label} style={{width:'100%'}} min={field.min} max={field.max} precision={field.integer?0:undefined} step={field.integer?1:undefined}/>;
 else if(field.type==='select')control=<Select aria-label={field.label} options={field.options?.map(o=>({value:o,label:optionLabel(o)}))} placeholder="选择"/>
 else if(field.type==='json'||field.type==='object')control=<Input.TextArea aria-label={field.label} rows={3} placeholder={field.type==='json'?'[ ]':'{ }'}/>
 else if(/password/i.test(field.name))control=<Input.Password aria-label={field.label}/>;
 else control=<Input aria-label={field.label} placeholder={field.name==='pages'?'all / 1-3 / 1,3,5':undefined}/>;
 return <Form.Item name={name} label={field.label} valuePropName={field.type==='boolean'?'checked':'value'} rules={field.required&&path.length===0?[{required:true,message:'请填写'+field.label}]:undefined} extra={field.help||undefined} style={{marginBottom:12}}>{control}</Form.Item>;
}

function ExpandPreview({form}:{form:ReturnType<typeof Form.useForm>[0]}){
 const top=Form.useWatch('extendTop',{form,preserve:true}),left=Form.useWatch('extendLeft',{form,preserve:true}),right=Form.useWatch('extendRight',{form,preserve:true}),bottom=Form.useWatch('extendBottom',{form,preserve:true});
 return <div className="d509-expand-preview" aria-label="扩图设置概览"><small>上 {top??0} px</small><span>左 {left??0} px</span><strong>原图</strong><span>右 {right??0} px</span><small>下 {bottom??0} px</small></div>;
}

export default function SnapOtter(){
 const {message}=App.useApp(),{me}=useAuth(),account=me?.id||me?.email||'';
 const [params,setParams]=useSearchParams(),screens=Grid.useBreakpoint();
 const initial=params.get('section')&&params.get('tool')?params.get('section')+'/'+params.get('tool'):'';
 const [key,setKey]=useState(initial),[section,setSection]=useState(params.get('section')||'image'),[task,setTask]=useState('全部任务'),[search,setSearch]=useState(''),[page,setPage]=useState(1);
 const [favorite,setFavorite]=useState<string[]>(()=>prefs(account,'favorite')),[recent,setRecent]=useState<string[]>(()=>prefs(account,'recent'));
 const [files,setFiles]=useState<File[]>([]),[storageOpen,setStorageOpen]=useState(false),[catalogOpen,setCatalogOpen]=useState(false),[running,setRunning]=useState(false),[result,setResult]=useState<Record<string,unknown>|null>(null),[error,setError]=useState(''),[raw,setRaw]=useState(''),[advanced,setAdvanced]=useState(false),[showTech,setShowTech]=useState(false);
 const [form]=Form.useForm(),mode=Form.useWatch('mode',{form,preserve:true});
 const known=useRef(''),drafts=useRef(new Map<string,{values:Record<string,unknown>;files:File[];result:Record<string,unknown>|null;raw:string}>());
 const catalog=useQuery({queryKey:['so-tools'],queryFn:()=>request<{tools:SoTool[]}>('/api/snapotter/tools'),staleTime:600000,retry:false});
 const health=useQuery({queryKey:['so-status'],queryFn:()=>request<SoStatus>('/api/snapotter/status'),staleTime:60000,retry:false});
 const tools=catalog.data?.tools??[],index=useMemo(()=>new Map(tools.map(t=>[keyOf(t),t])),[tools]);
 const active=index.get(key),meta=active?toolMeta(active.section,active.id,active.name,active.description):null,cap=active?capability(active):{mode:'unsupported',min:0,max:0};
 const fields=useMemo(()=>parseWorkshopFields(active?.settingsHint??'',active?.id),[active?.settingsHint,active?.id]);
 const jobId=jobOf(result),waiting=Boolean(jobId&&!isDone(result)&&!isFailed(result));
 const job=useQuery({queryKey:['so-job',jobId,account],queryFn:()=>request<Record<string,unknown>>('/api/snapotter/jobs/'+encodeURIComponent(jobId)),enabled:waiting,refetchInterval:q=>isDone(q.state.data??null)||isFailed(q.state.data??null)?false:1500,retry:false});
 const displayed=job.data??result,processing=running||waiting&&!job.isError&&!isDone(displayed)&&!isFailed(displayed);
 useEffect(()=>{if(job.data)setResult(old=>({...old,...job.data}))},[job.data]);
 useEffect(()=>{setFavorite(prefs(account,'favorite'));setRecent(prefs(account,'recent'))},[account]);
 useEffect(()=>{
   if(!active||known.current===key)return;
   known.current=key;
   const draft=drafts.current.get(key);
   form.resetFields();form.setFieldsValue(draft?.values??fieldDefaults(fields));setFiles(draft?.files??[]);setResult(draft?.result??null);setRaw(draft?.raw??'');setAdvanced(false);setShowTech(false);setError('');
 },[active,key,fields,form]);
 useEffect(()=>{setPage(1)},[section,task,search]);
 const choose=(next:string,write=true)=>{
  if(next===key){setCatalogOpen(false);return}if(processing){message.info('当前任务仍在处理，请等待结果或切换到其他工作区。');return}
  const t=index.get(next);if(!t)return;
  if(key)drafts.current.set(key,{values:form.getFieldsValue(true),files,result,raw});
  setKey(next);setSection(t.section);setCatalogOpen(false);
  if(write){const p=new URLSearchParams();p.set('section',t.section);p.set('tool',t.id);setParams(p,{replace:true})}
 };
 useEffect(()=>{const next=params.get('section')+'/'+params.get('tool');if(index.has(next)&&next!==key)choose(next,false);
 // URL changes and first catalogue arrival only.
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[params.get('section'),params.get('tool'),index]);
 const filtered=useMemo(()=>{
  const q=search.trim().toLowerCase(),keys=section==='favorite'?favorite:section==='recent'?[...new Set([...recent,...PICKS])]:null;
  const list=q?tools:keys?keys.map(k=>index.get(k)).filter((t):t is SoTool=>Boolean(t)):tools.filter(t=>section==='all'||t.section===section);
  return list.filter(t=>{const m=toolMeta(t.section,t.id,t.name,t.description);return (task==='全部任务'||workshopTask(t.id)===task||q)&&(!q||[m.name,m.desc,t.id,t.name,sectionLabel(t.section),workshopTask(t.id)].some(x=>x.toLowerCase().includes(q)))});
 },[search,section,task,tools,index,favorite,recent]);
 const filteredVisible=filtered.slice((page-1)*8,page*8);
 const selectSection=(s:string)=>{setSection(s);setTask('全部任务');setSearch('')};
 const remember=(t:SoTool)=>{const next=[keyOf(t),...recent.filter(x=>x!==keyOf(t))].slice(0,12);setRecent(next);savePrefs(account,'recent',next)};
 const toggleFavorite=()=>{if(!active)return;const next=favorite.includes(key)?favorite.filter(x=>x!==key):[key,...favorite].slice(0,16);setFavorite(next);savePrefs(account,'favorite',next)};
 const addFile=(file:File)=>{
  if(cap.mode==='unsupported'||processing)return;
  setFiles(prev=>{const next=cap.max===1?[file]:[...prev,file];if(next.length>cap.max){message.warning('已达到此工具的文件数量上限');return prev}if(next.reduce((sum,f)=>sum+f.size,0)>MAX){message.warning('全部文件不得超过 200 MB');return prev}return next});
  setError('');setResult(null);
 };
 const move=(i:number,offset:number)=>setFiles(old=>{const next=[...old],j=i+offset;if(j>=0&&j<next.length)[next[i],next[j]]=[next[j],next[i]];return next});
 const run=async()=>{
  if(!active||cap.mode==='unsupported'||files.length<cap.min||files.length>cap.max)return;
  let settings:Record<string,unknown>;
  try{await form.validateFields();settings=buildWorkshopSettings(fields,form.getFieldsValue(true),active.id,raw)}catch(e){setError(e instanceof Error?e.message:'请检查标红的设置');return}
  setRunning(true);setError('');setResult(null);
  try{
   const body=new FormData();for(const file of files)body.append('file',file);body.append('settings_json',JSON.stringify(settings));
   const csrf=readCookie('labspace_csrf');
   const processed=await request<Record<string,unknown>>('/api/snapotter/run?section='+encodeURIComponent(active.section)+'&tool_id='+encodeURIComponent(active.id),{method:'POST',body,headers:csrf?{'X-CSRF-Token':csrf}:undefined});
   setResult(processed);remember(active);
   if(isFailed(processed))setError('上游处理未成功，请检查输入文件、格式和设置。');
   else if(!jobOf(processed)&&!isDone(processed))setError('服务没有返回可识别的处理结果，请稍后重试。');
  }catch(e){setError(e instanceof Error?e.message:'处理失败')}
  finally{setRunning(false)}
 };
 const visibleFields=fields.filter(f=>!((mode==='quality'&&f.name==='targetSizeKb')||(mode==='targetSize'&&f.name==='quality')));
 const basics=visibleFields.filter(f=>!f.advanced),extras=visibleFields.filter(f=>f.advanced);
 const fileBytes=files.reduce((sum,f)=>sum+f.size,0),links=resultLinks(displayed),text=resultText(displayed);
 const [previewUrl,setPreviewUrl]=useState('');
 useEffect(()=>{const f=files[0];if(!f||!/^image\/(png|jpeg|webp|bmp|gif)$/.test(f.type)||f.size>20*1024*1024){setPreviewUrl('');return}const url=URL.createObjectURL(f);setPreviewUrl(url);return()=>URL.revokeObjectURL(url)},[files[0]]);
 const catalogPanel=<Flex vertical gap={10}>
   <Input.Search aria-label="搜索文件工坊工具" placeholder="搜索压缩、转换、OCR、合并…" value={search} allowClear onChange={e=>setSearch(e.target.value)}/>
   <Flex wrap gap={5}><Button size="small" type={section==='favorite'?'primary':'default'} onClick={()=>selectSection('favorite')}>收藏 {favorite.length}</Button><Button size="small" type={section==='recent'?'primary':'default'} onClick={()=>selectSection('recent')}>最近与常用</Button></Flex>
   <div className="d509-workshop-sections">{['all',...SECTIONS].map(s=><button type="button" key={s} className={section===s&&!search?'active':''} onClick={()=>selectSection(s)}><strong>{s==='all'?'全部类型':sectionLabel(s)}</strong><span>{s==='all'?tools.length:tools.filter(t=>t.section===s).length}</span></button>)}</div>
   <Select aria-label="处理任务分类" value={task} options={TASKS.map(t=>({value:t,label:t}))} onChange={setTask}/>
   <Typography.Text strong>{search?'搜索结果':'可选工具'} · {filtered.length}</Typography.Text>
   <div className="d509-bio-tool-results">{filteredVisible.map(t=>{const m=toolMeta(t.section,t.id,t.name,t.description);return <button key={keyOf(t)} type="button" onClick={()=>choose(keyOf(t))} className={'d509-bio-tool-row'+(key===keyOf(t)?' active':'')}><span>{favorite.includes(keyOf(t))&&<StarFilled/>} {m.name}</span><Typography.Text type="secondary" ellipsis>{m.desc}</Typography.Text>{capability(t).mode==='unsupported'&&<Tag>专用输入</Tag>}</button>})}</div>
   {!filtered.length&&<Empty description="未找到匹配工具" image={Empty.PRESENTED_IMAGE_SIMPLE}/>}
   {filtered.length>8&&<Pagination simple current={page} total={filtered.length} pageSize={8} onChange={setPage}/>}
 </Flex>;
 return <PageShell title="文件工坊" description="按任务选工具，导入文件并调整必要设置，完成后直接下载结果。" extra={<Flex wrap gap={6} align="center"><Tag color={health.data?.up?'success':health.isError||health.data&&!health.data.up?'error':'default'}>{health.data?.up?'服务在线':health.isError||health.data&&!health.data.up?'服务暂不可用':'检测服务中'} · {tools.length} 项</Tag><Button icon={<ReloadOutlined/>} onClick={()=>{void catalog.refetch();void health.refetch()}}>刷新目录</Button></Flex>}>
  {catalog.isError&&<Alert type="error" showIcon title="工具目录未成功加载" description="请刷新目录；无法确认输入要求时不会提交处理任务。"/>}
  <div className="d509-workshop-layout">
   <div>{screens.lg?<Card size="small" title="1 · 选择处理任务">{catalog.isLoading?<Spin/>:catalogPanel}</Card>:<><Button block type="primary" ghost onClick={()=>setCatalogOpen(true)}>选择处理工具 · {tools.length} 项</Button><Drawer title="按任务查找工具" open={catalogOpen} onClose={()=>setCatalogOpen(false)} size="100%">{catalogPanel}</Drawer></>}</div>
   {!active?<Card className="d509-workshop-idle" title="选择一个文件处理任务"><Empty description="按文件类型和处理目标查找工具，也可以从常用工具开始"/><Flex gap={8} wrap>{PICKS.filter(k=>index.has(k)).map(k=><Button key={k} onClick={()=>choose(k)}>{toolMeta(index.get(k)!.section,index.get(k)!.id,index.get(k)!.name,index.get(k)!.description).name}</Button>)}</Flex></Card>:
    <div className="d509-workshop-main">
     <Card size="small" title={<Flex wrap gap={8} align="center"><Typography.Text strong>{meta?.name}</Typography.Text><Tag>{sectionLabel(active.section)}</Tag></Flex>} extra={<Flex gap={4} wrap><Button type="text" aria-label="收藏当前工具" icon={favorite.includes(key)?<StarFilled/>:<StarOutlined/>} onClick={toggleFavorite}>{favorite.includes(key)?'已收藏':'收藏'}</Button>{cap.mode!=='unsupported'&&<Button type="primary" icon={<ThunderboltOutlined/>} loading={processing} disabled={files.length<cap.min||files.length>cap.max||health.data?.up===false} onClick={()=>void run()}>开始处理</Button>}</Flex>}>
      <Typography.Paragraph type="secondary">{active.id==='ai-canvas-expand'?'扩展图像边界并由服务补全新增区域；先选图片，再指定至少一个方向的扩展量。':meta?.desc}</Typography.Paragraph>
      {cap.mode==='unsupported'?<Alert type="warning" showIcon title="需要专用输入流程" description={active.unsupportedReason||'当前门户未接入该工具要求的特殊文件字段或独立输入界面，不能用普通单文件请求代替。'} action={<Link to="/start">查看应用服务</Link>}/>:<>
       <Typography.Title level={5} style={{margin:'0 0 10px'}}>2 · 添加文件</Typography.Title>
       <Upload.Dragger disabled={processing} accept={allowedFiles(active)} multiple={cap.max>1} showUploadList={false} fileList={[]} beforeUpload={f=>{addFile(f);return Upload.LIST_IGNORE}}>
        <p className="ant-upload-drag-icon"><CloudUploadOutlined/></p><p className="ant-upload-text">点击或拖入文件</p><p className="ant-upload-hint">{cap.min===cap.max?'选择 '+cap.min+' 个文件':'选择 '+cap.min+'–'+cap.max+' 个文件'} · 合计不超过 200 MB</p>
       </Upload.Dragger>
       <Flex justify="space-between" wrap align="center" gap={6} style={{marginTop:8}}><Button icon={<FileTextOutlined/>} disabled={processing||files.length>=cap.max&&cap.max>1} onClick={()=>setStorageOpen(true)}>从文件空间选择</Button><Typography.Text type="secondary">{files.length}/{cap.max} 个 · {formatSize(fileBytes)}</Typography.Text></Flex>
       {['replace-audio','burn-subtitles','embed-subtitles'].includes(active.id)&&<Alert type="info" title="请先添加视频，再添加音频或字幕文件" style={{marginTop:8}}/>}
       {files.map((file,i)=><Flex className="d509-workshop-file" align="center" gap={5} key={i+'-'+file.name}><Typography.Text ellipsis={{tooltip:file.name}} style={{flex:1}}>{i+1}. {file.name}</Typography.Text><Typography.Text type="secondary">{formatSize(file.size)}</Typography.Text>{cap.max>1&&<><Button type="text" size="small" aria-label={'上移 '+file.name} icon={<ArrowUpOutlined/>} disabled={!i||processing} onClick={()=>move(i,-1)}/><Button type="text" size="small" aria-label={'下移 '+file.name} icon={<ArrowDownOutlined/>} disabled={i===files.length-1||processing} onClick={()=>move(i,1)}/></>}<Button type="text" danger size="small" aria-label={'移除 '+file.name} icon={<DeleteOutlined/>} disabled={processing} onClick={()=>{setFiles(a=>a.filter((_,n)=>n!==i));setResult(null)}}/></Flex>)}
       <Form form={form} disabled={processing} layout="vertical" requiredMark="optional" style={{marginTop:18}}>
         <Flex justify="space-between" align="center" wrap gap={6}><Typography.Title level={5} style={{margin:'0 0 8px'}}>3 · 处理设置</Typography.Title><Button size="small" onClick={()=>{form.resetFields();form.setFieldsValue(fieldDefaults(fields));setRaw('');setError('')}}>恢复默认</Button></Flex>
         {active.id==='ai-canvas-expand'&&<Flex gap={5} wrap style={{marginBottom:12}}>{[64,128,256].map(n=><Button size="small" key={n} onClick={()=>form.setFieldsValue({extendTop:n,extendRight:n,extendBottom:n,extendLeft:n})}>四周 +{n}px</Button>)}<Button size="small" onClick={()=>form.setFieldsValue({extendTop:0,extendBottom:0,extendLeft:128,extendRight:128})}>左右 +128px</Button></Flex>}
         {active.id==='resize'&&<Flex gap={5} wrap style={{marginBottom:12}}><Button size="small" onClick={()=>form.setFieldsValue({percentage:50,width:undefined,height:undefined})}>缩为 50%</Button><Button size="small" onClick={()=>form.setFieldsValue({percentage:undefined,width:1024,height:undefined})}>宽 1024px</Button></Flex>}
         {active.id==='compress'&&<Flex gap={5} wrap style={{marginBottom:12}}>{[60,80,95].map(n=><Button size="small" key={n} onClick={()=>form.setFieldsValue({mode:'quality',quality:n,targetSizeKb:undefined})}>质量 {n}</Button>)}</Flex>}
         {basics.length?<div className="d509-workshop-fields">{basics.map(f=><Field key={f.name} field={f}/>)}</div>:<Typography.Text type="secondary">{fields.length?'默认设置即可运行，也可展开高级选项。':'此工具无需额外参数。'}</Typography.Text>}
         {extras.length>0&&<Collapse activeKey={advanced?['advanced']:[]} onChange={keys=>setAdvanced(keys.includes('advanced'))} items={[{key:'advanced',label:`高级设置（${extras.length} 项）`,children:<div className="d509-workshop-fields">{extras.map(f=><Field key={f.name} field={f}/>)}</div>}]}/>}
         {active.settingsHint&&<Collapse ghost activeKey={showTech?['tech']:[]} onChange={keys=>setShowTech(keys.includes('tech'))} items={[{key:'tech',label:'接口参数说明（开发者）',children:<Flex vertical gap={8}><Typography.Text type="secondary">仅特殊工作流需要，下列为上游原始接口约定。未知参数不会自动写入。</Typography.Text><pre className="d509-workshop-technical">{active.settingsHint}</pre><Input.TextArea value={raw} onChange={e=>setRaw(e.target.value)} placeholder="额外 JSON 对象（可选）" rows={3}/></Flex>}]}/>}
       </Form>
       {error&&<Alert type="error" showIcon title="请检查输入或处理状态" description={error} style={{marginTop:8}}/>}
       <Flex align="center" justify="space-between" gap={8} wrap style={{marginTop:12}}><Typography.Text type="secondary">{files.length<cap.min?`还需添加 ${cap.min-files.length} 个文件`:'输入文件已就绪'}</Typography.Text><Typography.Text type="secondary">使用上方「开始处理」提交任务</Typography.Text></Flex>
      </>}
     </Card>
     <div className="d509-workshop-output">
      <Card size="small" title="输入预览">
       {previewUrl?<img src={previewUrl} alt="待处理原始图片" className="d509-workshop-preview"/>:files.length?<Flex vertical gap={6}>{files.map((f,i)=><Typography.Text key={i} ellipsis={{tooltip:f.name}}>{f.name} · {formatSize(f.size)}</Typography.Text>)}</Flex>:<Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="添加文件后显示原始内容或文件信息"/>}
       {active.id==='ai-canvas-expand'&&<ExpandPreview form={form}/>}
      </Card>
      <Card size="small" title="4 · 处理结果">
       {processing?<Flex vertical gap={10} align="center" style={{padding:26}}><Spin/><Typography.Text>服务正在处理文件，请稍候。</Typography.Text></Flex>:job.isError?<Alert type="warning" title="任务状态暂时无法获取" action={<Button onClick={()=>void job.refetch()}>重新查询</Button>}/>:isFailed(displayed)?<Alert type="error" title="处理未完成" description="服务返回失败状态，未生成可用结果。"/>:isDone(displayed)?<Flex vertical gap={10}><Alert type="success" title="处理完成" showIcon/>{links.map((result,i)=><Button key={result.url} type={i===0?'primary':'default'} icon={<DownloadOutlined/>} href={'/api/snapotter/download?url='+encodeURIComponent(result.url)}>{links.length===1?'下载结果':result.name||'下载结果 '+(i+1)}</Button>)}{text&&<Input.TextArea value={text} readOnly autoSize={{minRows:3,maxRows:12}}/>}{!links.length&&!text&&<Typography.Text type="secondary">任务已完成但服务未提供可下载文件。</Typography.Text>}{typeof displayed?.originalSize==='number'&&<Tag>原始 {formatSize(displayed.originalSize)}</Tag>}{typeof displayed?.processedSize==='number'&&<Tag>输出 {formatSize(displayed.processedSize)}</Tag>}<Button onClick={()=>{setFiles([]);setResult(null);setError('')}}>再处理一份</Button></Flex>:<Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="处理结果会显示在这里。"/>}
      </Card>
     </div>
    </div>}
  </div>
  <FileStoragePickerModal open={storageOpen} onClose={()=>setStorageOpen(false)} accept={allowedFiles(active)} title="从文件空间添加文件" onSelect={addFile}/>
 </PageShell>;
}
