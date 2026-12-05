import { useEffect, useState } from 'react';
import { Button, Flex, Modal, Space, Spin, Typography } from 'antd';
import { CopyOutlined } from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../services/api';

const { Text } = Typography;

type PreviewData = {
  kind: 'code' | 'text' | 'binary' | 'too-large';
  language: string;
  text: string;
  truncated: boolean;
  size: number;
  name: string;
};

/**
 * 工作区文件预览弹窗：源码显示行号与语言标识，文本纯文本展示。
 *
 * 二进制与超大文件只提示不可预览（后端已经把内容挡在服务端，不回传字节）。
 */
export default function FilePreviewModal({
  path,
  open,
  onClose,
}: {
  path: string | null;
  open: boolean;
  onClose: () => void;
}) {
  const query = useQuery({
    queryKey: ['workspace-file-preview', path],
    queryFn: () => api.previewFile(path as string),
    enabled: open && Boolean(path),
    staleTime: 30_000,
  });
  const [copied, setCopied] = useState(false);
  const [wrap, setWrap] = useState(false);
  const data = query.data as PreviewData | undefined;
  const lines = data?.text ? data.text.split('\n') : [];
  // 与门户预览一致：极端源码可能有数万行，按 1000 行分段渲染，避免卡顿。
  const [visibleLines, setVisibleLines] = useState(1000);
  useEffect(() => setVisibleLines(1000), [data?.text]);
  const rendered = lines.slice(0, visibleLines);

  const copy = async () => {
    if (!data?.text) return;
    try {
      await navigator.clipboard?.writeText(data.text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* 剪贴板不可用（权限/非安全上下文）时静默忽略 */
    }
  };

  return (
    <Modal
      open={open}
      title={data?.name ?? path ?? '文件预览'}
      width={860}
      onCancel={onClose}
      footer={
        <Space>
          <Button onClick={onClose}>关闭</Button>
          {data?.text ? (
            <Button icon={<CopyOutlined />} onClick={copy}>
              {copied ? '已复制' : '复制内容'}
            </Button>
          ) : null}
        </Space>
      }
      destroyOnHidden
    >
      {query.isFetching ? (
        <Flex justify="center" style={{ padding: 32 }}>
          <Spin />
        </Flex>
      ) : query.isError ? (
        <Text type="danger">预览失败：{(query.error as Error)?.message ?? '未知错误'}</Text>
      ) : !data ? null : data.kind === 'binary' ? (
        <Text type="secondary">
          该文件是二进制格式（{data.size} 字节），不做内联预览；请下载后用本地工具查看。
        </Text>
      ) : data.kind === 'too-large' ? (
        <Text type="secondary">
          文件过大（{data.size} 字节），超出预览上限；请下载后查看。
        </Text>
      ) : (
        <Flex vertical gap={8}>
          <Flex justify="space-between" align="center">
            <Text type="secondary" style={{ fontSize: 12 }}>
              {(data.language || 'text').toUpperCase()} · {lines.length} 行
              {data.truncated ? '（已截断）' : ''}
            </Text>
            <Button size="small" onClick={() => setWrap((v) => !v)}>
              {wrap ? '不换行' : '自动换行'}
            </Button>
          </Flex>
          <pre
            style={{
              margin: 0,
              maxHeight: '60vh',
              overflow: 'auto',
              padding: 12,
              borderRadius: 8,
              background: 'var(--ant-color-fill-quaternary)',
              border: '1px solid var(--ant-color-border-secondary)',
              fontSize: 12,
              lineHeight: 1.6,
              fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
            }}
          >
            {rendered.map((line, i) => (
              <div key={i} style={{ display: 'flex', gap: 12 }}>
                <span
                  style={{
                    color: 'var(--ant-color-text-quaternary)',
                    userSelect: 'none',
                    minWidth: 34,
                    textAlign: 'right',
                  }}
                >
                  {i + 1}
                </span>
                <span style={{ whiteSpace: wrap ? 'pre-wrap' : 'pre' }}>{line || ' '}</span>
              </div>
            ))}
          </pre>
          {visibleLines < lines.length ? (
            <Button
              block
              onClick={() => setVisibleLines((n) => Math.min(n + 1000, lines.length))}
            >
              显示后续 {Math.min(1000, lines.length - visibleLines)} 行（剩余 {lines.length - visibleLines} 行）
            </Button>
          ) : null}
        </Flex>
      )}
    </Modal>
  );
}
