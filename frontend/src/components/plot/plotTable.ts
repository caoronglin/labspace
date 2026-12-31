/** The server still receives the complete CSV / TSV. Browser preview retains a bounded prefix. */
export type ParsedTable = {
  headers: string[];
  rows: Record<string, string>[];
  totalRows: number;
  error?: string;
};

export function parseTable(text: string, maxRows = 5000): ParsedTable {
  const raw = text.replace(/^\uFEFF/, '');
  const result: ParsedTable = { headers: [], rows: [], totalRows: 0 };
  if (!raw.trim()) return result;
  const first = raw.split(/\r?\n/, 1)[0] || '';
  const delimiter = first.includes('\t') ? '\t' : ',';
  let row: string[] = [], cell = '', quoted = false, header = false;
  function flush() {
    row.push(cell); cell='';
    if (!header) {
      header=true;result.headers=row.map(h=>h.trim());
      if(result.headers.some(h=>!h)||new Set(result.headers).size!==result.headers.length) result.error='数据表列名不能为空或重复';
      if(result.headers.length>256) result.error='数据表超过 256 列，需先选择要绘图的列';
    } else if(row.some(v=>v.trim())) {
      result.totalRows++;
      if(row.length!==result.headers.length) result.error='数据表各行的列数不一致，请检查分隔符与引号';
      if(result.rows.length<maxRows&&!result.error)result.rows.push(Object.fromEntries(result.headers.map((h,i)=>[h,(row[i]||'').trim()])));
    }
    row=[];
  }
  for(let i=0;i<raw.length;i++) {
    const ch=raw[i];
    if(quoted){if(ch==='"'&&raw[i+1]==='"'){cell+='"';i++;}else if(ch==='"')quoted=false;else cell+=ch;}
    else if(ch==='"')quoted=true;
    else if(ch===delimiter){row.push(cell);cell='';}
    else if(ch==='\n'){flush();if(maxRows===0)return result;}
    else if(ch!=='\r')cell+=ch;
  }
  if(quoted)result.error='数据表包含未闭合的引号';
  if(cell||row.length)flush();
  return result;
}

export function toNumber(value: unknown): number {
  const raw=String(value??'').trim().replace(/,/g,'');
  const n=raw?Number(raw):NaN;
  return Number.isFinite(n)?n:NaN;
}
/** Numeric preview candidates; full render validation stays on the server. */
export function numericColumnsOf(table: ParsedTable): string[] {
  return table.headers.filter(h=>table.rows.some(r=>Number.isFinite(toNumber(r[h])))&&table.rows.every(r=>!r[h]?.trim()||Number.isFinite(toNumber(r[h]))));
}
