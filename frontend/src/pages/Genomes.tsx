import { useEffect, useMemo, useState } from 'react';
import { Alert, App, Button, Card, Empty, Flex, InputNumber, Select, Skeleton, Space, Tag, Typography } from 'antd';
import { CopyOutlined, ExperimentOutlined, ExportOutlined, FolderOpenOutlined, SearchOutlined } from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api, type FileEntry } from '../services/api';
import { genomeBrowserGateway } from '../services/genomeBrowserGateway';
import { useAuth } from '../app/AuthContext';
import FileStoragePickerModal from '../components/FileStoragePickerModal';
import { formatSize } from '../utils/format';

const PAGE=1200;

export default function Genomes() {
  const {message}=App.useApp();
  const {me}=useAuth();
  const navigate=useNavigate();
  const [params,setParams]=useSearchParams();
  const [picker,setPicker]=useState(false);
  const [compat,setCompat]=useState(false);
  const gid=params.get('gid')||'';
  const name=params.get('genome')||'';
  const [selection,setSelection]=useState<{id:string;name:string}|null>(null);
  const [contig,setContig]=useState('');
  const [start,setStart]=useState(1);
  const [draft,setDraft]=useState<number|null>(1);
  const [revision,setRevision]=useState(0);
  const [committed,setCommitted]=useState(false);
  const lookup=useQuery({queryKey:['public-genomes',me?.id],queryFn:()=>api.files('genomes','name','asc'),enabled:!!name&&!gid,staleTime:0});
  function select(entry:{id:string;name:string}, writeUrl=true) {
    setSelection(entry);setContig('');setStart(1);setDraft(1);setCompat(false);setCommitted(false);setRevision(x=>x+1);
    if(writeUrl){const next=new URLSearchParams(params);next.set('tab','reference');next.set('gid',entry.id);next.set('genome',entry.name);setParams(next,{replace:true});}
  }
  useEffect(()=>{
    if(gid && gid!==selection?.id) select({id:gid,name:name||'参考文件'},false);
    if(!gid&&name && lookup.data){const entry=lookup.data.entries.find((x:FileEntry)=>!x.dir&&x.name===name);if(entry&&entry.id!==selection?.id)select(entry,true);}
  },[gid,name,lookup.data,selection?.id]); // Selection is driven by URL and authorised files.
  const meta=useQuery({queryKey:['native-reference',me?.id,selection?.id,revision],queryFn:({signal})=>genomeBrowserGateway.nativeReference(selection!.id,signal),enabled:!!selection&&!!me?.id,retry:false,staleTime:0});
  useEffect(()=>{if(meta.data&&!meta.data.contigs.some(c=>c.name===contig)){setContig(meta.data.contigs[0]?.name||'');setStart(1);setDraft(1);setCommitted(true);}},[meta.data,contig]);
  const selected=meta.data?.contigs.find(c=>c.name===contig);
  const end=selected?Math.min(selected.length,start+PAGE-1):0;
  const windowQ=useQuery({queryKey:['native-reference-window',me?.id,selection?.id,meta.data?.version,contig,start,end],
    queryFn:({signal})=>genomeBrowserGateway.nativeWindow(selection!.id,{version:meta.data!.version,contig,start:String(start),end:String(end)},signal),
    enabled:!!meta.data&&!!selected&&committed&&!compat,retry:false,staleTime:0});
  const seq=windowQ.data?.sequence||'';
  const rows=useMemo(()=>Array.from({length:Math.ceil(seq.length/60)},(_,i)=>({pos:start+i*60,text:seq.slice(i*60,i*60+60)})),[seq,start]);
  const jbrowse=selection?`/jbrowse/index.html?config=${encodeURIComponent('/genome-api/jbrowse/config?file_id='+encodeURIComponent(selection.id))}`:'/jbrowse/index.html?config=data%2Fdemo%2Fconfig.zh.json';
  function move(pos:number) {
    if(!selected)return;
    const next=Math.max(1,Math.min(selected.length,Math.trunc(pos)));
    setStart(next);setDraft(next);setCommitted(true);
  }
  async function copy() {
    if(!seq)return;
    try {await navigator.clipboard.writeText(seq);message.success('已复制当前可见区间');}catch{message.error('无法访问剪贴板');}
  }
  function analyze() {
    if(!seq)return;
    genomeBrowserGateway.handoffToBioTools({label:`${contig}:${start}-${end}`,sequence:seq,fasta:`>${contig}:${start}-${end}\n${seq}\n`});
    navigate('/bio-tools');
  }
  return <Flex vertical gap={12}>
    <Card size="small" title="选择参考基因组">
      <Flex vertical gap={12}>
        <Typography.Text type="secondary">使用有下载权限的公共或个人 FASTA。原生索引按需读取坐标区间，无需下载整个参考文件。</Typography.Text>
        <Flex wrap gap={8} align="center">
          <Button type="primary" icon={<SearchOutlined/>} onClick={()=>setPicker(true)}>选择公共 / 个人基因组</Button>
          <Button icon={<FolderOpenOutlined/>} onClick={()=>navigate('/files?source=genomes')}>管理基因组文件</Button>
          <Button icon={<ExportOutlined/>} onClick={()=>setCompat(v=>!v)}>{compat?'返回原生浏览':'JBrowse 兼容视图'}</Button>
        </Flex>
        {selection&&<Typography.Text strong style={{overflowWrap:'anywhere'}}>{meta.data?.name||selection.name}</Typography.Text>}
        {!gid&&name&&lookup.isSuccess&&!selection&&<Alert showIcon type="warning" title="无法在有权查看的文件中找到该名称" />}
        {params.get('action')==='analyze'&&<Alert showIcon type="info" title="选择坐标区间后可发送至生信工具，无需下载全部序列。" />}
      </Flex>
    </Card>
    {compat ? <Card size="small" title="JBrowse 兼容视图" extra={<Button href={jbrowse} target="_blank" rel="noreferrer">新窗口打开</Button>} styles={{body:{padding:0}}}>
      <iframe src={jbrowse} title="JBrowse 2 兼容浏览" style={{display:'block',width:'100%',height:'min(70dvh, 760px)',minHeight:420,border:0}} allow="clipboard-read; clipboard-write; fullscreen"/>
    </Card> : !selection ? <Card><Empty description="选择参考 FASTA 开始原生浏览" /></Card> :
      meta.isPending ? <Card><Skeleton active/><Typography.Text type="secondary">正在构建或读取参考索引，大文件首次打开可能需要较长时间。</Typography.Text></Card> :
      meta.isError ? <Alert showIcon type="error" title="参考基因组加载失败" description={(meta.error as Error).message}
        action={<Button onClick={()=>{setRevision(v=>v+1);setContig('');setCommitted(false);}}>重试</Button>} /> : meta.data&&
      <Card size="small" title="参考序列" extra={<Tag>{meta.data.contigs.length} 条 · {meta.data.totalBases.toLocaleString()} bp</Tag>}>
        <Flex vertical gap={12}>
          <div className="d509-reference-controls">
            <Flex vertical gap={4}><Typography.Text type="secondary">染色体 / Contig</Typography.Text>
              <Select aria-label="染色体" showSearch value={contig||undefined} options={meta.data.contigs.map(c=>({value:c.name,label:`${c.name} · ${c.length.toLocaleString()} bp`}))}
                onChange={v=>{setContig(v);setStart(1);setDraft(1);setCommitted(true);}} style={{width:'100%'}} /></Flex>
            <Flex vertical gap={4}><Typography.Text type="secondary">起始坐标（1-based）</Typography.Text>
              <Space.Compact style={{width:'100%'}}><InputNumber aria-label="起始坐标" min={1} max={selected?.length||1} value={draft} onChange={setDraft} onPressEnter={()=>draft&&move(draft)} style={{width:'100%'}}/>
              <Button onClick={()=>draft&&move(draft)} disabled={!draft}>跳转</Button></Space.Compact></Flex>
          </div>
          <Flex wrap align="center" justify="space-between" gap={8}>
            <Typography.Text strong style={{overflowWrap:'anywhere'}}>{contig} · {start.toLocaleString()}–{end.toLocaleString()} / {selected?.length.toLocaleString()} bp</Typography.Text>
            <Space wrap><Button disabled={start<=1} onClick={()=>move(start-PAGE)}>上一页</Button><Button disabled={!selected||end>=selected.length} onClick={()=>move(start+PAGE)}>下一页</Button></Space>
          </Flex>
          {windowQ.isError?<Alert showIcon type="error" title="区间读取失败" description={(windowQ.error as Error).message}
            action={<Button onClick={()=>{setRevision(v=>v+1);setContig('');setCommitted(false);}}>重新读取索引</Button>}/> :
            windowQ.isPending?<Skeleton active/>:
            <div className="d509-reference-seq" aria-label="原生参考序列" tabIndex={0}>
              {rows.map(r=><div key={r.pos} className="d509-reference-line"><span>{r.pos.toLocaleString()}</span><code>{r.text}</code></div>)}
            </div>}
          <Flex wrap gap={8}>
            <Button icon={<CopyOutlined/>} disabled={!seq} onClick={()=>void copy()}>复制当前序列</Button>
            <Button icon={<ExperimentOutlined/>} disabled={!seq} onClick={analyze}>在生信工具分析当前区间</Button>
            <Typography.Text type="secondary">{formatSize(seq.length)} · 每页最多 {PAGE.toLocaleString()} bp</Typography.Text>
          </Flex>
        </Flex>
      </Card>}
    <FileStoragePickerModal open={picker} onClose={()=>setPicker(false)} initialSource="genomes" title="选择参考 FASTA" accept=".fa,.fna,.fasta,.fas,.ffn,.frn,.faa" onSelectEntry={select}/>
  </Flex>;
}
