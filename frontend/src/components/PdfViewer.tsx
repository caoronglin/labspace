/**
 * 原生轻量 PDF 阅读器（直接基于 pdfjs-dist Canvas 渲染，零第三方套壳依赖）。
 * 支持翻页、页码直达、缩放（50%–250%）、高分屏 DPR 清晰渲染与干净卸载。
 */
import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Flex, InputNumber, Space, Spin, Typography } from 'antd';
import {
  DownloadOutlined,
  LeftOutlined,
  RightOutlined,
  ZoomInOutlined,
  ZoomOutOutlined,
} from '@ant-design/icons';
import * as pdfjs from 'pdfjs-dist';
import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import workerSrc from 'pdfjs-dist/build/pdf.worker.mjs?url';
import { fetchAuthorizedArrayBuffer } from '../services/filePreviewGateway';

pdfjs.GlobalWorkerOptions.workerSrc = workerSrc;

interface Props {
  /** PDF 地址（同源，带 cookie）。 */
  src: string;
  /** 展示用文件名，影响下载标题。 */
  name: string;
  /** 容器高度；传 '100%' 时由父容器决定。 */
  height?: number | string;
  /** 是否展示下载按钮（无下载权限的只读共享预览传 false）。 */
  canDownload?: boolean;
  /** 下载按钮链接；默认与 src 相同。 */
  downloadHref?: string;
}

export default function PdfViewer({ src, name, height = 720, canDownload = true, downloadHref }: Props) {
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [pageNum, setPageNum] = useState(1);
  const [numPages, setNumPages] = useState(0);
  const [scale, setScale] = useState(1.2);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    let activeTask: PDFDocumentLoadingTask | null = null;
    setLoading(true);
    setError('');
    setDoc(null);
    setPageNum(1);
    setNumPages(0);

    (async () => {
      const buf = await fetchAuthorizedArrayBuffer(src, controller.signal);
      if (controller.signal.aborted) return;
      const task = pdfjs.getDocument({
        data: new Uint8Array(buf),
        cMapUrl: '/pdfjs/cmaps/',
        cMapPacked: true,
        standardFontDataUrl: '/pdfjs/standard_fonts/',
      });
      activeTask = task;
      const loaded = await task.promise;
      if (controller.signal.aborted) {
        await task.destroy();
        return;
      }
      setDoc(loaded);
      setNumPages(loaded.numPages);
      setLoading(false);
    })().catch((err: unknown) => {
      if (controller.signal.aborted) return;
      setError(err instanceof Error ? err.message : String(err));
      setLoading(false);
    });

    return () => {
      controller.abort();
      if (activeTask) void activeTask.destroy();
    };
  }, [src]);

  useEffect(() => {
    if (!doc || !canvasRef.current) return;
    let cancelled = false;
    let renderTask: RenderTask | null = null;

    (async () => {
      const page = await doc.getPage(pageNum);
      if (cancelled || !canvasRef.current) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const viewport = page.getViewport({ scale });
      const canvas = canvasRef.current;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      canvas.width = Math.floor(viewport.width * dpr);
      canvas.height = Math.floor(viewport.height * dpr);
      canvas.style.width = `${Math.floor(viewport.width)}px`;
      canvas.style.height = `${Math.floor(viewport.height)}px`;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      renderTask = page.render({ canvasContext: ctx, viewport, canvas });
      await renderTask.promise;
    })().catch((err: unknown) => {
      if (cancelled) return;
      if (err instanceof Error && err.name === 'RenderingCancelledException') return;
      setError(err instanceof Error ? err.message : String(err));
    });

    return () => {
      cancelled = true;
      renderTask?.cancel();
    };
  }, [doc, pageNum, scale]);

  if (error) {
    return (
      <Alert
        type="error"
        showIcon
        title="PDF 预览失败"
        description={
          canDownload
            ? `${error}。可点「下载」用本地阅读器打开。`
            : `${error}。当前目录仅支持在线查看，不能下载原文件。`
        }
      />
    );
  }

  return (
    <Flex
      vertical
      style={{
        height,
        minHeight: 340,
        border: '1px solid #f0f0f0',
        borderRadius: 8,
        overflow: 'hidden',
        background: '#fafafa',
      }}
    >
      <Flex
        align="center"
        justify="space-between"
        wrap
        gap={8}
        style={{
          padding: '8px 12px',
          background: '#fff',
          borderBottom: '1px solid #f0f0f0',
        }}
      >
        <Space size={6}>
          <Button
            size="small"
            icon={<LeftOutlined />}
            disabled={!doc || pageNum <= 1}
            onClick={() => setPageNum((p) => Math.max(1, p - 1))}
          />
          <InputNumber
            size="small"
            min={1}
            max={Math.max(1, numPages)}
            value={pageNum}
            disabled={!doc}
            style={{ width: 64 }}
            onChange={(v) => {
              if (typeof v === 'number' && v >= 1 && v <= numPages) setPageNum(v);
            }}
          />
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            / {numPages || '—'} 页
          </Typography.Text>
          <Button
            size="small"
            icon={<RightOutlined />}
            disabled={!doc || pageNum >= numPages}
            onClick={() => setPageNum((p) => Math.min(numPages, p + 1))}
          />
        </Space>

        <Space size={6}>
          <Button
            size="small"
            icon={<ZoomOutOutlined />}
            disabled={!doc || scale <= 0.5}
            onClick={() => setScale((s) => Math.max(0.5, Number((s - 0.2).toFixed(2))))}
          />
          <Typography.Text style={{ fontSize: 12, minWidth: 44, textAlign: 'center' }}>
            {Math.round(scale * 100)}%
          </Typography.Text>
          <Button
            size="small"
            icon={<ZoomInOutlined />}
            disabled={!doc || scale >= 2.6}
            onClick={() => setScale((s) => Math.min(2.6, Number((s + 0.2).toFixed(2))))}
          />
          {canDownload ? (
            <Button size="small" icon={<DownloadOutlined />} href={downloadHref || src} download={name}>
              下载
            </Button>
          ) : null}
        </Space>
      </Flex>

      <div style={{ flex: 1, overflow: 'auto', padding: 16, textAlign: 'center' }}>
        {loading ? (
          <Flex align="center" justify="center" vertical gap={10} style={{ height: '100%', minHeight: 260 }}>
            <Spin />
            <Typography.Text type="secondary">正在加载 PDF…</Typography.Text>
          </Flex>
        ) : (
          <canvas
            ref={canvasRef}
            style={{
              display: 'inline-block',
              background: '#fff',
              boxShadow: '0 2px 10px rgba(0, 0, 0, 0.08)',
              borderRadius: 4,
            }}
          />
        )}
      </div>
    </Flex>
  );
}
