import { useMemo, useState } from 'react';
import {
  App,
  Breadcrumb,
  Button,
  Empty,
  Flex,
  Popconfirm,
  Skeleton,
  Space,
  Spin,
  Typography,
  Upload,
} from 'antd';
import type { UploadProps } from 'antd';
import {
  ArrowUpOutlined,
  DeleteOutlined,
  DownloadOutlined,
  EyeOutlined,
  FileOutlined,
  FolderOutlined,
  UploadOutlined,
} from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../services/api';
import FilePreviewModal from './FilePreviewModal';

function formatBytes(bytes?: number): string {
  if (!bytes || bytes < 0) return '-';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index += 1;
  }
  return `${value.toFixed(index === 0 ? 0 : 1)} ${units[index]}`;
}

/** 后端对目录返回的是 mtime 浮点秒，对文件也可能是 ISO 字符串 */
function formatTime(value?: string | number | null): string {
  if (value === undefined || value === null || value === '') return '-';
  const numeric = typeof value === 'number' ? value : Number(value);
  const date =
    typeof value === 'number' || (Number.isFinite(numeric) && numeric > 0 && numeric < 1e12)
      ? new Date((typeof value === 'number' ? value : numeric) * 1000)
      : new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}

function parentPath(path: string): string {
  if (!path) return '';
  const parts = path.split('/').filter(Boolean);
  parts.pop();
  return parts.join('/');
}

export interface WorkspaceFileBrowserProps {
  /** 初始目录（相对工作区根目录） */
  initialPath?: string;
}

export default function WorkspaceFileBrowser({ initialPath = '' }: WorkspaceFileBrowserProps) {
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const [path, setPath] = useState(initialPath);
  const [uploading, setUploading] = useState(false);
  // 预览目标（工作区文件路径）；null 表示不预览
  const [previewPath, setPreviewPath] = useState<string | null>(null);

  const treeQuery = useQuery({
    queryKey: ['workspace', 'tree', path],
    queryFn: () => api.workspaceTree(path),
  });

  const uploadMutation = useMutation({
    mutationFn: (file: File) => api.uploadFile(file, path),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['workspace', 'tree'] });
      void queryClient.invalidateQueries({ queryKey: ['workspace'] });
    },
    onError: (error: unknown) => {
      message.error(error instanceof Error ? error.message : '上传失败');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (target: string) => api.deleteWorkspaceFile(target),
    onSuccess: () => {
      message.success('已删除');
      void queryClient.invalidateQueries({ queryKey: ['workspace', 'tree'] });
      void queryClient.invalidateQueries({ queryKey: ['workspace'] });
    },
    onError: (error: unknown) => {
      message.error(error instanceof Error ? error.message : '删除失败');
    },
  });

  const entries = useMemo(() => treeQuery.data?.entries ?? [], [treeQuery.data]);

  const uploadProps: UploadProps = {
    multiple: false,
    showUploadList: false,
    beforeUpload: (file) => {
      setUploading(true);
      uploadMutation.mutate(file as File, {
        onSettled: () => setUploading(false),
      });
      return false;
    },
  };

  const crumbs = useMemo(() => {
    const items = [{ title: '工作区根目录' }];
    const parts = path.split('/').filter(Boolean);
    let acc = '';
    parts.forEach((part) => {
      acc = acc ? `${acc}/${part}` : part;
      items.push({ title: part });
    });
    return items;
  }, [path]);

  return (
    <div>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          marginBottom: 8,
          flexWrap: 'wrap',
        }}
      >
        <Breadcrumb items={crumbs} />
        <Space>
          <Button
            size="small"
            icon={<ArrowUpOutlined />}
            disabled={!path}
            onClick={() => setPath(parentPath(path))}
          >
            上级
          </Button>
          <Upload {...uploadProps}>
            <Button size="small" icon={<UploadOutlined />} loading={uploading}>
              上传
            </Button>
          </Upload>
        </Space>
      </div>

      {treeQuery.isPending ? (
        <Skeleton active paragraph={{ rows: 4 }} />
      ) : treeQuery.isError ? (
        <Empty
          description={treeQuery.error instanceof Error ? treeQuery.error.message : '目录加载失败'}
        >
          <Button size="small" onClick={() => void treeQuery.refetch()}>
            重试
          </Button>
        </Empty>
      ) : entries.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="该目录为空" />
      ) : (
        <div style={{ maxHeight: 300, overflow: 'auto' }}>
          <Space orientation="vertical" size={0} style={{ width: '100%' }}>
            {entries.map((entry) => (
              <Flex
                key={entry.path}
                align="center"
                justify="space-between"
                gap={8}
                style={{ padding: '8px 0', borderBottom: '1px solid rgba(20, 26, 34, 0.06)' }}
              >
                <Space size={8}>
                  {entry.isDir ? (
                    <FolderOutlined style={{ color: '#1677FF' }} />
                  ) : (
                    <FileOutlined style={{ color: '#8c8c8c' }} />
                  )}
                  <Space orientation="vertical" size={0}>
                    {entry.isDir ? (
                      <Typography.Link
                        onClick={() => setPath(entry.path)}
                        className="bio-mono"
                        style={{ fontSize: 13 }}
                      >
                        {entry.name}/
                      </Typography.Link>
                    ) : (
                      <span className="bio-mono" style={{ fontSize: 13 }}>
                        {entry.name}
                      </span>
                    )}
                    <span style={{ fontSize: 12 }}>
                      {entry.isDir ? '目录' : formatBytes(entry.sizeBytes)}
                      {entry.modifiedAt
                        ? ` · ${formatTime(entry.modifiedAt as string | number)}`
                        : ''}
                    </span>
                  </Space>
                </Space>
                <Space size={4} wrap>
                  {entry.isDir ? (
                    <Button
                      size="small"
                      type="link"
                      onClick={() => setPath(entry.path)}
                    >
                      打开
                    </Button>
                  ) : (
                    <>
                      <Button
                        size="small"
                        type="link"
                        icon={<EyeOutlined />}
                        onClick={() => setPreviewPath(entry.path)}
                      >
                        预览
                      </Button>
                      <a
                        href={api.downloadUrl(entry.path)}
                        download={entry.name}
                        className="bio-mono"
                      >
                        <DownloadOutlined /> 下载
                      </a>
                      <Popconfirm
                        title="确认删除该文件？"
                        okText="删除"
                        cancelText="取消"
                        okButtonProps={{ danger: true }}
                        onConfirm={() => deleteMutation.mutate(entry.path)}
                      >
                        <Button size="small" type="link" danger icon={<DeleteOutlined />}>
                          删除
                        </Button>
                      </Popconfirm>
                    </>
                  )}
                </Space>
              </Flex>
            ))}
          </Space>
        </div>
      )}

      {deleteMutation.isPending ? <Spin size="small" /> : null}

      <FilePreviewModal
        path={previewPath}
        open={Boolean(previewPath)}
        onClose={() => setPreviewPath(null)}
      />
    </div>
  );
}
