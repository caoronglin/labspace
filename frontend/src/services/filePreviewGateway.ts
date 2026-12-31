/**
 * 文件与 PDF 预览隔离网关（前后端隔离层 / Anti-Corruption Layer）。
 * 统一负责受鉴权文件的流式/Blob 拉取、科研格式分类与 CSV/TSV 轻量解析，
 * 替代体积超过 10 MB 的第三方 @open-file-viewer 全家桶。
 */

export type NativePreviewKind = 'pdf' | 'image' | 'table' | 'text' | 'audio' | 'video' | 'unsupported';

const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'ico']);
const TABLE_EXTS = new Set(['csv', 'tsv']);
const TEXT_EXTS = new Set([
  'txt', 'md', 'markdown', 'json', 'yaml', 'yml', 'toml', 'xml', 'html', 'css',
  'py', 'ts', 'tsx', 'js', 'jsx', 'go', 'rs', 'c', 'cpp', 'h', 'java', 'r', 'sh', 'bash',
  'sql', 'tex', 'bib', 'log', 'ini', 'conf', 'cfg', 'env',
  // 常见生信与结构生物学纯文本格式
  'fa', 'fasta', 'fna', 'faa', 'fq', 'fastq', 'gff', 'gff3', 'gtf', 'bed', 'vcf',
  'pdb', 'cif', 'xvg', 'nwk', 'newick', 'gb', 'gbk', 'embl', 'aln', 'clustal',
]);
const AUDIO_EXTS = new Set(['mp3', 'wav', 'ogg', 'flac', 'm4a', 'aac']);
const VIDEO_EXTS = new Set(['mp4', 'webm', 'ogv', 'mov']);

export function detectPreviewKind(fileName: string, mimeType = ''): NativePreviewKind {
  const ext = (fileName.split('.').pop() || '').toLowerCase();
  const mime = mimeType.toLowerCase();
  if (ext === 'pdf' || mime === 'application/pdf') return 'pdf';
  if (IMAGE_EXTS.has(ext) || mime.startsWith('image/')) return 'image';
  if (TABLE_EXTS.has(ext) || mime === 'text/csv' || mime === 'text/tab-separated-values') return 'table';
  if (AUDIO_EXTS.has(ext) || mime.startsWith('audio/')) return 'audio';
  if (VIDEO_EXTS.has(ext) || mime.startsWith('video/')) return 'video';
  if (TEXT_EXTS.has(ext) || mime.startsWith('text/') || mime === 'application/json') return 'text';
  return 'unsupported';
}

async function responseError(res: Response, fallback: string): Promise<string> {
  try {
    const text = await res.text();
    if (!text) return fallback;
    try {
      const body = JSON.parse(text) as { detail?: unknown; error?: unknown; message?: unknown };
      const raw = body.detail ?? body.error ?? body.message;
      if (typeof raw === 'string' && raw.trim()) return raw.trim();
    } catch {
      /* 不是 JSON，使用文本 */
    }
    return text.slice(0, 160);
  } catch {
    return fallback;
  }
}

export async function fetchAuthorizedBlob(url: string, signal?: AbortSignal): Promise<Blob> {
  const res = await fetch(url, { credentials: 'same-origin', signal });
  if (!res.ok) {
    throw new Error(await responseError(res, `文件加载失败（HTTP ${res.status}）`));
  }
  return res.blob();
}

export async function fetchAuthorizedArrayBuffer(url: string, signal?: AbortSignal): Promise<ArrayBuffer> {
  const res = await fetch(url, { credentials: 'same-origin', signal });
  if (!res.ok) {
    throw new Error(await responseError(res, `PDF 加载失败（HTTP ${res.status}）`));
  }
  return res.arrayBuffer();
}

export function fileDownloadUrl(id: string): string {
  return `/api/files/${encodeURIComponent(id)}/download`;
}

/** 在线预览字节流：只需要 preview/read 权限（共享目录学生可预览但不可下载）。 */
export function fileViewUrl(id: string): string {
  return `/api/files/${encodeURIComponent(id)}/view`;
}

export interface ParsedDelimitedTable {
  columns: string[];
  rows: Record<string, string>[];
  totalRows: number;
  truncated: boolean;
}

/** 轻量原生 CSV/TSV 解析器（支持双引号转义与行上限保护）。 */
export function parseDelimitedText(raw: string, fileName: string, maxRows = 500): ParsedDelimitedTable {
  const lines = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n').filter((l) => l.length > 0);
  if (!lines.length) {
    return { columns: [], rows: [], totalRows: 0, truncated: false };
  }
  const delim = fileName.toLowerCase().endsWith('.tsv') || (!lines[0].includes(',') && lines[0].includes('\t'))
    ? '\t'
    : ',';

  const splitLine = (line: string): string[] => {
    const cells: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i += 1;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === delim && !inQuotes) {
        cells.push(cur);
        cur = '';
      } else {
        cur += ch;
      }
    }
    cells.push(cur);
    return cells;
  };

  const headers = splitLine(lines[0]).map((h, idx) => h.trim() || `col_${idx + 1}`);
  const dataLines = lines.slice(1);
  const limited = dataLines.slice(0, maxRows);
  const rows = limited.map((ln) => {
    const vals = splitLine(ln);
    const rec: Record<string, string> = {};
    headers.forEach((h, i) => {
      rec[h] = vals[i] ?? '';
    });
    return rec;
  });

  return {
    columns: headers,
    rows,
    totalRows: dataLines.length,
    truncated: dataLines.length > maxRows,
  };
}
