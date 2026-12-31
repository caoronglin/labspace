import { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  App,
  Button,
  Empty,
  Flex,
  Input,
  Modal,
  Segmented,
  Space,
  Table,
  Tag,
  Typography,
} from 'antd';
import { CloudDownloadOutlined, FileOutlined } from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { api, type FileEntry } from '../services/api';
import { formatSize, formatTime } from './files/fileMeta';

interface Props {
  open: boolean;
  onClose: () => void;
  onSelect: (file: File, entry: FileEntry) => void;
  /** 逗号分隔扩展名，如 ".pdf" 或 ".csv,.tsv,.txt"；省略则不过滤。 */
  accept?: string;
  title?: string;
}

function extMatches(name: string, accept?: string): boolean {
  if (!accept) return true;
  const exts = accept
    .split(',')
    .map((x) => x.trim().toLowerCase())
    .filter((x) => x.startsWith('.'))
    .map((x) => x.slice(1));
  if (!exts.length) return true;
  const ext = name.toLowerCase().split('.').pop() ?? '';
  return exts.includes(ext);
}

export default function FileStoragePickerModal({
  open,
  onClose,
  onSelect,
  accept,
  title = '从文件空间选择',
}: Props) {
  const { message } = App.useApp();
  const [source, setSource] = useState('users');
  const [query, setQuery] = useState('');
  const [busyId, setBusyId] = useState('');

  const sourcesQ = useQuery({
    queryKey: ['file-sources'],
    queryFn: api.fileSources,
    staleTime: 60_000,
    enabled: open,
  });
  const listable = useMemo(
    () => (sourcesQ.data?.sources ?? []).filter((s) => s.listable),
    [sourcesQ.data],
  );

  useEffect(() => {
    if (!open || !listable.length) return;
    if (!listable.some((s) => s.id === source)) {
      setSource(listable[0].id);
    }
  }, [open, listable, source]);

  const listQ = useQuery({
    queryKey: ['files', source, 'name', 'asc'],
    queryFn: () => api.files(source, 'name', 'asc'),
    enabled: open && Boolean(source),
    staleTime: 15_000,
  });

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (listQ.data?.entries ?? [])
      .filter((e) => !e.dir && e.path)
      .filter((e) => extMatches(e.name, accept))
      .filter((e) => !q || e.name.toLowerCase().includes(q) || e.path.toLowerCase().includes(q))
      .slice(0, 200);
  }, [listQ.data, query, accept]);

  const pick = async (entry: FileEntry) => {
    setBusyId(entry.id);
    try {
      const res = await fetch(`/api/files/${encodeURIComponent(entry.id)}/download`, {
        credentials: 'include',
      });
      if (!res.ok) {
        let detail = `下载失败（${res.status}）`;
        try {
          const body = await res.json();
          detail = body?.detail || body?.error || detail;
        } catch {
          /* ignore */
        }
        throw new Error(detail);
      }
      const blob = await res.blob();
      const file = new File([blob], entry.name, {
        type: blob.type || 'application/octet-stream',
      });
      onSelect(file, entry);
      message.success(`已载入「${entry.name}」`);
      onClose();
    } catch (e) {
      message.error(e instanceof Error ? e.message : '载入文件失败');
    } finally {
      setBusyId('');
    }
  };

  return (
    <Modal
      open={open}
      onCancel={onClose}
      footer={null}
      width={820}
      title={title}
      destroyOnHidden
    >
      <Flex vertical gap={12}>
        <Flex justify="space-between" align="center" wrap gap={8}>
          <Segmented
            size="small"
            value={source}
            onChange={(v) => {
              setSource(String(v));
              setQuery('');
            }}
            options={listable.map((s) => ({ value: s.id, label: s.label }))}
          />
          <Input.Search
            allowClear
            placeholder="按文件名或路径搜索"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            style={{ width: 240 }}
          />
        </Flex>

        {listQ.isError ? (
          <Alert
            type="error"
            showIcon
            title="文件列表加载失败"
            description={(listQ.error as Error)?.message}
          />
        ) : null}

        <Table<FileEntry>
          size="small"
          rowKey="id"
          loading={listQ.isLoading}
          dataSource={rows}
          pagination={{ pageSize: 8, hideOnSinglePage: true }}
          locale={{
            emptyText: (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description={accept ? `该分类下没有可选的 ${accept} 文件` : '没有可选择的文件'}
              />
            ),
          }}
          columns={[
            {
              title: '文件',
              dataIndex: 'name',
              key: 'name',
              render: (name: string, row) => (
                <Flex align="center" gap={8} style={{ minWidth: 0 }}>
                  <FileOutlined style={{ color: 'var(--ant-color-primary)' }} />
                  <Flex vertical gap={0} style={{ minWidth: 0 }}>
                    <Typography.Text strong ellipsis style={{ fontSize: 13 }}>
                      {name}
                    </Typography.Text>
                    <Typography.Text type="secondary" ellipsis style={{ fontSize: 11.5 }}>
                      {row.path}
                    </Typography.Text>
                  </Flex>
                </Flex>
              ),
            },
            {
              title: '大小',
              dataIndex: 'size',
              key: 'size',
              width: 90,
              align: 'right',
              render: (n: number) => formatSize(n),
            },
            {
              title: '修改时间',
              dataIndex: 'modified',
              key: 'modified',
              width: 150,
              responsive: ['md'],
              render: (v: string) => (
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  {formatTime(v)}
                </Typography.Text>
              ),
            },
            {
              title: '',
              key: 'action',
              width: 90,
              align: 'right',
              render: (_, row) => (
                <Button
                  size="small"
                  type="primary"
                  icon={<CloudDownloadOutlined />}
                  loading={busyId === row.id}
                  onClick={() => void pick(row)}
                >
                  选择
                </Button>
              ),
            },
          ]}
        />
        <Space size={8} wrap>
          <Tag variant="filled">文件传输已加密</Tag>
          <Typography.Text type="secondary" style={{ fontSize: 11.5 }}>
            选中后直接载入当前工具，不需要离开本页
          </Typography.Text>
        </Space>
      </Flex>
    </Modal>
  );
}
