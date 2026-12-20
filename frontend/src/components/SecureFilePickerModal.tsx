import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  App,
  Button,
  Flex,
  Input,
  Modal,
  Popconfirm,
  Statistic,
  Switch,
  Table,
  Tag,
  Tooltip,
  Typography,
  Upload,
} from 'antd';
import {
  CheckCircleOutlined,
  CloudUploadOutlined,
  DeleteOutlined,
  DownloadOutlined,
  LockOutlined,
  ReloadOutlined,
  SafetyCertificateOutlined,
  UnlockOutlined,
} from '@ant-design/icons';
import {
  checkSecureDedup,
  computeFileSha256,
  deleteSecureFile,
  downloadSecureFile,
  getSecureStorageStats,
  listSecureFiles,
  runSecureStorageGC,
  triggerBlobDownload,
  uploadSecureFile,
  type SecureFileRecord,
  type SecureStorageStats,
} from '../services/secureStorageGateway';
import { useAuth } from '../app/AuthContext';

export interface SecureFileSelection {
  record: SecureFileRecord;
  file: File;
  text: string | null;
  sha256: string;
}

interface Props {
  open: boolean;
  onClose: () => void;
  /** 选中并解密载入到当前工具时的回调；省略时仅作为安全加密空间管理弹窗 */
  onSelect?: (sel: SecureFileSelection) => void;
  title?: string;
  accept?: string;
  selectLabel?: string;
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

export default function SecureFilePickerModal({
  open,
  onClose,
  onSelect,
  title = '安全文件空间（SHA-256 去重 · AES-256-GCM 加密）',
  accept,
  selectLabel = '解密载入',
}: Props) {
  const { message } = App.useApp();
  const { isAdmin } = useAuth();
  const [items, setItems] = useState<SecureFileRecord[]>([]);
  const [stats, setStats] = useState<SecureStorageStats | null>(null);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [gcBusy, setGcBusy] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [encrypted, setEncrypted] = useState(true);
  const [passphrase, setPassphrase] = useState('');

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const list = await listSecureFiles();
      setItems(list);
      if (isAdmin) {
        try {
          setStats(await getSecureStorageStats());
        } catch {
          setStats(null);
        }
      }
    } catch (err) {
      message.error(err instanceof Error ? err.message : '加载安全文件列表失败');
    } finally {
      setLoading(false);
    }
  }, [isAdmin, message]);

  useEffect(() => {
    if (open) void refresh();
  }, [open, refresh]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (it) =>
        it.filename.toLowerCase().includes(q) ||
        it.sha256.toLowerCase().includes(q) ||
        it.owner.toLowerCase().includes(q),
    );
  }, [items, query]);

  const handleUpload = async (file: File) => {
    setUploading(true);
    try {
      const digest = await computeFileSha256(file);
      if (digest && !passphrase) {
        const pre = await checkSecureDedup(digest, encrypted);
        if (pre.exists) {
          message.info(`SHA-256 命中去重（${digest.slice(0, 10)}…），正在秒传关联物理块`);
        }
      }
      const rec = await uploadSecureFile(file, { encrypted, passphrase });
      message.success(
        rec.deduplicated
          ? `已秒传去重入库「${rec.filename}」（节省 ${formatBytes(rec.size_bytes)} 物理空间）`
          : `已${rec.encrypted ? '加密' : ''}上传「${rec.filename}」`,
      );
      await refresh();
    } catch (err) {
      message.error(err instanceof Error ? err.message : '加密上传失败');
    } finally {
      setUploading(false);
    }
    return false;
  };

  const handleDownloadOrPick = async (rec: SecureFileRecord, forDownload: boolean) => {
    setBusyId(rec.id);
    try {
      const res = await downloadSecureFile(rec, passphrase);
      if (forDownload || !onSelect) {
        triggerBlobDownload(res.file);
        message.success(`已解密并下载「${rec.filename}」`);
      } else {
        onSelect({ record: rec, ...res });
        message.success(`已从安全空间载入「${rec.filename}」`);
        onClose();
      }
    } catch (err) {
      message.error(err instanceof Error ? err.message : '解密失败，请检查口令');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (id: string) => {
    setBusyId(id);
    try {
      await deleteSecureFile(id);
      message.success('已删除逻辑记录（物理块引用归零后由 GC 自动回收）');
      await refresh();
    } catch (err) {
      message.error(err instanceof Error ? err.message : '删除失败');
    } finally {
      setBusyId(null);
    }
  };

  const handleGC = async () => {
    setGcBusy(true);
    try {
      const rep = await runSecureStorageGC();
      setStats(rep);
      message.success(
        `GC 回收完成：清理 ${rep.swept_blobs ?? 0} 个零引用块与 ${rep.swept_temp_files ?? 0} 个临时文件，释放 ${formatBytes(rep.reclaimed_bytes ?? 0)}`,
      );
    } catch (err) {
      message.error(err instanceof Error ? err.message : '触发 GC 失败');
    } finally {
      setGcBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onCancel={onClose}
      footer={null}
      width={860}
      title={
        <Flex gap={8} align="center">
          <SafetyCertificateOutlined />
          <span>{title}</span>
        </Flex>
      }
    >
      <Flex vertical gap={12}>
        <Alert
          type="info"
          showIcon
          title="所有文件自动计算 SHA-256 摘要实现跨用户物理去重；开启加密后采用 AES-256-GCM 落盘保护，支持跨工具（生信工具箱 / PDF / LaTeX）一键解密直传。"
        />

        {stats ? (
          <Flex gap={20} wrap align="center" justify="space-between">
            <Flex gap={20} wrap>
              <Statistic title="逻辑文件" value={stats.live_files} />
              <Statistic title="物理块" value={stats.live_blobs} />
              <Statistic title="去重节省" value={formatBytes(stats.saved_bytes)} />
              <Statistic title="去重率" value={`${Math.round(stats.dedup_ratio * 100)}%`} />
            </Flex>
            {isAdmin ? (
              <Button size="small" loading={gcBusy} onClick={handleGC}>
                立即执行 GC 回收
              </Button>
            ) : null}
          </Flex>
        ) : null}

        <Flex gap={8} wrap align="center" justify="space-between">
          <Flex gap={8} wrap align="center">
            <Upload
              accept={accept}
              showUploadList={false}
              beforeUpload={(f) => {
                void handleUpload(f as File);
                return false;
              }}
            >
              <Button type="primary" icon={<CloudUploadOutlined />} loading={uploading}>
                {encrypted ? '加密上传并去重' : '明文上传并去重'}
              </Button>
            </Upload>
            <Tooltip title="开启后使用 AES-256-GCM 认证加密落盘">
              <Flex gap={6} align="center">
                <Switch size="small" checked={encrypted} onChange={setEncrypted} />
                <Typography.Text style={{ fontSize: 12.5 }}>
                  {encrypted ? 'AES-256-GCM' : '明文存储'}
                </Typography.Text>
              </Flex>
            </Tooltip>
            <Input.Password
              size="small"
              allowClear
              placeholder="可选：自定义加/解密口令"
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
              style={{ width: 200 }}
            />
          </Flex>

          <Flex gap={8} align="center">
            <Input.Search
              size="small"
              allowClear
              placeholder="按文件名或 SHA-256 过滤…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              style={{ width: 210 }}
            />
            <Button size="small" icon={<ReloadOutlined />} onClick={() => void refresh()} loading={loading} />
          </Flex>
        </Flex>

        <Table<SecureFileRecord>
          size="small"
          rowKey="id"
          loading={loading}
          dataSource={filtered}
          pagination={{ pageSize: 6, hideOnSinglePage: true }}
          columns={[
            {
              title: '文件名',
              dataIndex: 'filename',
              ellipsis: true,
              render: (v: string, rec) => (
                <Flex vertical gap={2}>
                  <Typography.Text strong>{v}</Typography.Text>
                  <Typography.Text type="secondary" style={{ fontSize: 11, fontFamily: 'ui-monospace, monospace' }}>
                    SHA-256: {rec.sha256.slice(0, 14)}…
                  </Typography.Text>
                </Flex>
              ),
            },
            {
              title: '安全与去重',
              key: 'flags',
              width: 170,
              render: (_, rec) => (
                <Flex gap={4} wrap>
                  {rec.encrypted ? (
                    <Tag color="purple" variant="filled" icon={<LockOutlined />}>
                      加密
                    </Tag>
                  ) : (
                    <Tag variant="filled" icon={<UnlockOutlined />}>
                      明文
                    </Tag>
                  )}
                  {rec.deduplicated ? (
                    <Tag color="green" variant="filled" icon={<CheckCircleOutlined />}>
                      已去重
                    </Tag>
                  ) : null}
                </Flex>
              ),
            },
            {
              title: '大小',
              dataIndex: 'size_bytes',
              width: 90,
              render: (n: number) => formatBytes(n),
            },
            {
              title: '操作',
              key: 'actions',
              width: onSelect ? 190 : 120,
              render: (_, rec) => (
                <Flex gap={6} align="center">
                  {onSelect ? (
                    <Button
                      size="small"
                      type="primary"
                      loading={busyId === rec.id}
                      onClick={() => void handleDownloadOrPick(rec, false)}
                    >
                      {selectLabel}
                    </Button>
                  ) : null}
                  <Tooltip title="解密下载到本地">
                    <Button
                      size="small"
                      icon={<DownloadOutlined />}
                      loading={busyId === rec.id}
                      onClick={() => void handleDownloadOrPick(rec, true)}
                    />
                  </Tooltip>
                  <Popconfirm title="确认删除此逻辑文件？" onConfirm={() => void handleDelete(rec.id)}>
                    <Button size="small" danger type="text" icon={<DeleteOutlined />} loading={busyId === rec.id} />
                  </Popconfirm>
                </Flex>
              ),
            },
          ]}
        />
      </Flex>
    </Modal>
  );
}
