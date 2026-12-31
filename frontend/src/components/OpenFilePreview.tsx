/**
 * 原生科研文件预览组件（完全移除重型第三方 @open-file-viewer 全家桶）。
 * 覆盖实验室核心高频格式：PDF / 图片 / CSV-TSV 表格 / 生信与代码文本 / 音视频；
 * 其余专有格式（如 Office）干净回调 onUnsupported 交由服务端原生转换链路处理。
 */
import { useEffect, useRef, useState } from 'react';
import { Alert, App, Button, Flex, Image, Spin, Table, Tag, Typography } from 'antd';
import { CopyOutlined } from '@ant-design/icons';
import PdfViewer from './PdfViewer';
import {
  detectPreviewKind,
  fetchAuthorizedBlob,
  fileDownloadUrl,
  fileViewUrl,
  parseDelimitedText,
  type NativePreviewKind,
  type ParsedDelimitedTable,
} from '../services/filePreviewGateway';

type PreviewState =
  | { phase: 'loading' }
  | { phase: 'pdf'; src: string }
  | { phase: 'image'; objectUrl: string }
  | { phase: 'audio'; objectUrl: string }
  | { phase: 'video'; objectUrl: string }
  | { phase: 'table'; table: ParsedDelimitedTable; rawText: string }
  | { phase: 'text'; text: string; truncated: boolean }
  | { phase: 'error'; message: string };

type Props = {
  id: string;
  name: string;
  onUnsupported: () => void;
  /** 是否允许下载原文件；共享目录中只读预览时为 false。 */
  canDownload?: boolean;
};

const MAX_TEXT_PREVIEW_CHARS = 200_000;

export default function OpenFilePreview({ id, name, onUnsupported, canDownload = true }: Props) {
  const { message } = App.useApp();
  const [state, setState] = useState<PreviewState>({ phase: 'loading' });
  const unsupportedRef = useRef(onUnsupported);
  unsupportedRef.current = onUnsupported;

  useEffect(() => {
    const controller = new AbortController();
    let createdObjectUrl = '';
    const url = fileViewUrl(id);
    const initialKind: NativePreviewKind = detectPreviewKind(name);

    if (initialKind === 'pdf') {
      setState({ phase: 'pdf', src: url });
      return () => controller.abort();
    }

    setState({ phase: 'loading' });

    (async () => {
      const blob = await fetchAuthorizedBlob(url, controller.signal);
      if (controller.signal.aborted) return;

      const kind = detectPreviewKind(name, blob.type);
      if (kind === 'unsupported') {
        unsupportedRef.current();
        return;
      }
      if (kind === 'pdf') {
        setState({ phase: 'pdf', src: url });
        return;
      }
      if (kind === 'image' || kind === 'audio' || kind === 'video') {
        createdObjectUrl = URL.createObjectURL(blob);
        setState({ phase: kind, objectUrl: createdObjectUrl });
        return;
      }
      const raw = await blob.text();
      if (controller.signal.aborted) return;

      if (kind === 'table') {
        const parsed = parseDelimitedText(raw, name, 500);
        setState({ phase: 'table', table: parsed, rawText: raw });
        return;
      }
      const truncated = raw.length > MAX_TEXT_PREVIEW_CHARS;
      setState({
        phase: 'text',
        text: truncated ? raw.slice(0, MAX_TEXT_PREVIEW_CHARS) : raw,
        truncated,
      });
    })().catch((err: unknown) => {
      if (controller.signal.aborted) return;
      setState({ phase: 'error', message: err instanceof Error ? err.message : String(err) });
    });

    return () => {
      controller.abort();
      if (createdObjectUrl) URL.revokeObjectURL(createdObjectUrl);
    };
  }, [id, name]);

  if (state.phase === 'loading') {
    return (
      <Flex align="center" justify="center" vertical gap={12} style={{ minHeight: 360 }}>
        <Spin size="large" />
        <Typography.Text type="secondary">正在加载文件预览…</Typography.Text>
      </Flex>
    );
  }

  if (state.phase === 'error') {
    return (
      <Alert
        type="error"
        showIcon
        title="文件预览加载失败"
        description={`${state.message}。可以下载原文件后使用本地软件查看。`}
      />
    );
  }

  if (state.phase === 'pdf') {
    return (
      <PdfViewer
        src={state.src}
        name={name}
        height="min(66vh, 640px)"
        canDownload={canDownload}
        downloadHref={fileDownloadUrl(id)}
      />
    );
  }

  if (state.phase === 'image') {
    return (
      <Flex
        align="center"
        justify="center"
        style={{
          minHeight: 360,
          maxHeight: 'min(66vh, 640px)',
          overflow: 'auto',
          background: '#fafafa',
          borderRadius: 8,
          padding: 16,
        }}
      >
        <Image src={state.objectUrl} alt={name} style={{ maxHeight: 580, objectFit: 'contain' }} />
      </Flex>
    );
  }

  if (state.phase === 'audio') {
    return (
      <Flex align="center" justify="center" style={{ minHeight: 160, padding: 24 }}>
        <audio controls src={state.objectUrl} style={{ width: '100%', maxWidth: 520 }} />
      </Flex>
    );
  }

  if (state.phase === 'video') {
    return (
      <Flex align="center" justify="center" style={{ background: '#000', borderRadius: 8, overflow: 'hidden' }}>
        <video controls src={state.objectUrl} style={{ width: '100%', maxHeight: 560 }} />
      </Flex>
    );
  }

  if (state.phase === 'table') {
    const { table } = state;
    return (
      <Flex vertical gap={8}>
        <Flex align="center" justify="space-between" wrap gap={8}>
          <Flex gap={8} align="center">
            <Tag variant="filled">{table.columns.length} 列</Tag>
            <Tag variant="filled">共 {table.totalRows} 行</Tag>
            {table.truncated ? (
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                预览已截取前 500 行，完整数据请下载查看
              </Typography.Text>
            ) : null}
          </Flex>
          <Button
            size="small"
            icon={<CopyOutlined />}
            onClick={() => {
              void navigator.clipboard?.writeText(state.rawText);
              message.success('已复制原始表格文本');
            }}
          >
            复制原始文本
          </Button>
        </Flex>
        <Table
          size="small"
          bordered
          rowKey={(_, idx) => String(idx)}
          dataSource={table.rows}
          columns={table.columns.map((col) => ({
            title: col,
            dataIndex: col,
            key: col,
            ellipsis: true,
            width: 150,
          }))}
          scroll={{ x: 'max-content', y: 440 }}
          pagination={{ pageSize: 50, showSizeChanger: false }}
        />
      </Flex>
    );
  }

  return (
    <Flex vertical gap={8}>
      <Flex align="center" justify="space-between" wrap gap={8}>
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          {state.text.split('\n').length} 行{state.truncated ? '（仅显示前 200,000 字符）' : ''}
        </Typography.Text>
        <Button
          size="small"
          icon={<CopyOutlined />}
          onClick={() => {
            void navigator.clipboard?.writeText(state.text);
            message.success('已复制文本内容');
          }}
        >
          复制内容
        </Button>
      </Flex>
      <pre
        style={{
          margin: 0,
          padding: 14,
          maxHeight: 'min(62vh, 580px)',
          overflow: 'auto',
          background: '#fafafa',
          border: '1px solid #f0f0f0',
          borderRadius: 8,
          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
          fontSize: 12,
          lineHeight: 1.55,
          whiteSpace: 'pre-wrap',
          wordBreak: 'break-word',
        }}
      >
        {state.text}
      </pre>
    </Flex>
  );
}
