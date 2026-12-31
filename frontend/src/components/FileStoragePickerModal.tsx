import { useEffect, useMemo, useState } from 'react';
import { Alert, App, Button, Empty, Flex, Input, Modal, Pagination, Select, Spin, Tag, Typography } from 'antd';
import { CloudDownloadOutlined, FileOutlined } from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { api, type FileEntry } from '../services/api';
import { formatSize, formatTime } from './files/fileMeta';

interface Props {
  open: boolean;
  onClose: () => void;
  onSelect?: (file: File, entry: FileEntry) => void;
  /** Selecting a reference ID does not download the whole file. */
  onSelectEntry?: (entry: FileEntry) => void;
  accept?: string;
  title?: string;
  initialSource?: string;
  maxBytes?: number;
}

function extMatches(name: string, accept?: string): boolean {
  if (!accept) return true;
  const exts = accept.split(',').map((x) => x.trim().toLowerCase()).filter((x) => x.startsWith('.'));
  return !exts.length || exts.some((ext) => name.toLowerCase().endsWith(ext));
}

export default function FileStoragePickerModal({
  open, onClose, onSelect, onSelectEntry, accept, title = '从文件空间选择', initialSource = 'users', maxBytes,
}: Props) {
  const { message } = App.useApp();
  const [source, setSource] = useState(initialSource);
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [busyId, setBusyId] = useState('');
  const sourcesQ = useQuery({ queryKey: ['file-sources'], queryFn: api.fileSources, staleTime: 60_000, enabled: open });
  const listable = useMemo(() => (sourcesQ.data?.sources ?? []).filter((s) => s.listable), [sourcesQ.data]);
  useEffect(() => {
    if (open && listable.length && !listable.some((s) => s.id === source)) {
      setSource(listable[0].id);
      setPage(1);
    }
  }, [open, listable, source]);
  const active = listable.find((s) => s.id === source);
  const listQ = useQuery({
    queryKey: ['files', source, 'name', 'asc'],
    queryFn: () => api.files(source, 'name', 'asc'),
    enabled: open && Boolean(active), staleTime: 15_000,
  });
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (listQ.data?.entries ?? []).filter((e) => !e.dir && e.path && extMatches(e.name, accept))
      .filter((e) => !q || e.name.toLowerCase().includes(q) || e.path.toLowerCase().includes(q));
  }, [listQ.data, query, accept]);
  const currentPage=Math.min(page,Math.max(1,Math.ceil(rows.length/8)));
  const permission = (e: FileEntry) => e.access?.download ?? Boolean(active?.downloadPaths?.some((p) => !p || e.path === p || e.path.startsWith(p + '/')));
  const pick = async (entry: FileEntry) => {
    if (!permission(entry) || busyId) return;
    if (maxBytes && entry.size > maxBytes) return message.error('文件超过当前工具支持的大小');
    if (onSelectEntry) { onSelectEntry(entry); onClose(); return; }
    if (!onSelect) return;
    setBusyId(entry.id);
    try {
      const res = await fetch(`/api/files/${encodeURIComponent(entry.id)}/download`, { credentials: 'include' });
      if (!res.ok) throw new Error(`读取文件失败（${res.status}）`);
      // Enforce the limit while reading, not just after buffering.
      let blob: Blob;
      if (maxBytes && res.body) {
        const reader = res.body.getReader();
        const chunks: Uint8Array<ArrayBuffer>[] = [];
        let total = 0;
        try {
          for (;;) {
            const {done, value} = await reader.read();
            if (done) break;
            total += value.byteLength;
            if (total > maxBytes) { await reader.cancel(); throw new Error('文件超过当前工具支持的大小'); }
            chunks.push(new Uint8Array(value));
          }
        } finally { reader.releaseLock(); }
        blob = new Blob(chunks, { type: res.headers.get('content-type') || 'application/octet-stream' });
      } else blob = await res.blob();
      if (maxBytes && blob.size > maxBytes) throw new Error('文件超过当前工具支持的大小');
      onSelect(new File([blob], entry.name, {type: blob.type || 'application/octet-stream'}), entry);
      message.success(`已载入「${entry.name}」`);
      onClose();
    } catch (e) { message.error(e instanceof Error ? e.message : '载入文件失败'); }
    finally { setBusyId(''); }
  };
  return (
    <Modal open={open} onCancel={busyId ? undefined : onClose} closable={!busyId} mask={{closable:!busyId}}
      keyboard={!busyId} footer={null} width={760} title={title} destroyOnHidden
      styles={{container:{padding:0},header:{padding:'16px 16px 0'},body:{padding:16,maxHeight:'min(70dvh, 720px)',overflowY:'auto'}}}>
      <Flex vertical gap={12}>
        <div className="d509-picker-toolbar">
          <Select aria-label="文件空间" value={active?.id} loading={sourcesQ.isPending}
            placeholder="选择文件空间" options={listable.map(s => ({value:s.id,label:s.label}))}
            onChange={v => {setSource(v);setQuery('');setPage(1);}} style={{minWidth:0,width:'100%'}} />
          <Input.Search aria-label="搜索文件名或路径" allowClear placeholder="搜索文件名或路径" value={query}
            onChange={e => {setQuery(e.target.value);setPage(1);}} />
        </div>
        {sourcesQ.isError || listQ.isError ? <Alert type="error" showIcon title="文件列表加载失败"
          action={<Button size="small" onClick={() => {void sourcesQ.refetch();if (active) void listQ.refetch();}}>重试</Button>} /> : null}
        <Typography.Text type="secondary">{rows.length} 个匹配文件{accept ? ' · ' + accept : ''}</Typography.Text>
        <Spin spinning={sourcesQ.isPending||Boolean(active&&listQ.isPending)}>
          {rows.length ? <ul className="d509-picker-list" aria-label="匹配文件">{
            rows.slice((currentPage-1)*8,currentPage*8).map(row=><li key={row.id} className="d509-picker-item">
            <Flex gap={10} align="center" style={{minWidth:0,flex:1}}>
              <FileOutlined style={{fontSize:18,color:'var(--ant-color-primary)',flexShrink:0}} />
              <Flex vertical gap={3} style={{minWidth:0,flex:1}}>
                <Typography.Text strong style={{overflowWrap:'anywhere'}}>{row.name}</Typography.Text>
                <Typography.Text type="secondary" style={{fontSize:12,overflowWrap:'anywhere'}}>{row.path}</Typography.Text>
                <Flex align="center" wrap gap={6}><Typography.Text type="secondary" style={{fontSize:12}}>{formatSize(row.size)} · {formatTime(row.modified)}</Typography.Text>
                  {!permission(row) && <Tag>仅查看</Tag>}
                  {!!maxBytes && row.size > maxBytes && <Tag>超过大小限制</Tag>}
                </Flex>
              </Flex>
            </Flex>
            <Button aria-label={`选择 ${row.name}`} type="primary" icon={<CloudDownloadOutlined />}
              disabled={!permission(row) || !!busyId || Boolean(maxBytes && row.size > maxBytes)}
              loading={busyId===row.id} onClick={() => void pick(row)}>选择</Button>
          </li>)}</ul>:<Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="没有符合条件的文件"/>}
        </Spin>
        {rows.length>8&&<Pagination current={currentPage} pageSize={8} total={rows.length} showSizeChanger={false} responsive onChange={setPage} size="small"/>}
        <Typography.Text type="secondary">{onSelectEntry ? '仅引用文件，服务端按需读取区间，不下载整个基因组。' : '只可载入有下载权限的文件；完成后返回当前工具。'}</Typography.Text>
      </Flex>
    </Modal>
  );
}
