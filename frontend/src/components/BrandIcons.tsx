/**
 * LabSpace（D509 科研工作台）主题自适应纯 SVG 品牌与模块图标库
 *
 * 所有图标均为纯矢量 SVG，实时响应 ThemeContext 的深浅模式（light / dark）与主题主色（primary）：
 * - 浅色模式：采用柔和主色微tint 釉面底板 + 深邃高对比主色/副色描边；
 * - 深色模式：采用深曜石暗底 + 霓虹发光渐变描边；
 * - 同步提供 buildBrandFaviconDataUrl 供浏览器标签页 Favicon 随主题实时切换。
 */

import { useId } from 'react';
import { useThemeMode } from '../theme/ThemeContext';

interface IconProps {
  size?: number;
  className?: string;
}

export interface IconPalette {
  dark: boolean;
  bgTop: string;
  bgBottom: string;
  border: string;
  accentA: string;
  accentB: string;
  spark: string;
  mutedStroke: string;
}

export function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return [43, 92, 230];
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

export function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn:
        h = (gn - bn) / d + (gn < bn ? 6 : 0);
        break;
      case gn:
        h = (bn - rn) / d + 2;
        break;
      default:
        h = (rn - gn) / d + 4;
        break;
    }
    h *= 60;
  }
  return [h, s * 100, l * 100];
}

export function hslStr(h: number, s: number, l: number): string {
  const hh = ((h % 360) + 360) % 360;
  const ss = Math.max(0, Math.min(100, s));
  const ll = Math.max(0, Math.min(100, l));
  return `hsl(${Math.round(hh)} ${Math.round(ss)}% ${Math.round(ll)}%)`;
}

export function deriveIconPalette(primary: string, dark: boolean): IconPalette {
  const [r, g, b] = hexToRgb(primary);
  const [h, s, l] = rgbToHsl(r, g, b);
  const sat = Math.max(50, Math.min(92, s));
  if (dark) {
    const bgTop = hslStr(h, Math.min(36, sat * 0.52), 17);
    const bgBottom = hslStr(h + 12, Math.min(42, sat * 0.58), 10);
    const border = hslStr(h, sat, 54);
    const accentA = hslStr(h, Math.min(96, sat + 8), Math.max(58, Math.min(72, l + 12)));
    const accentB = hslStr(h - 46, Math.min(92, sat + 4), 60);
    const spark = h < 35 || h > 330 ? '#38BDF8' : '#FF6B4A';
    const mutedStroke = hslStr(h, 24, 46);
    return { dark: true, bgTop, bgBottom, border, accentA, accentB, spark, mutedStroke };
  }
  // 浅色模式：清透主色微染表面 + 深邃主色描边，与光明主题自然融合
  const bgTop = hslStr(h, Math.min(58, sat * 0.62), 97);
  const bgBottom = hslStr(h + 10, Math.min(52, sat * 0.58), 90);
  const border = hslStr(h, Math.min(72, sat * 0.8), 72);
  const accentA = hslStr(h, Math.min(92, sat + 4), Math.max(36, Math.min(48, l - 4)));
  const accentB = hslStr(h - 46, Math.min(86, sat), 40);
  const spark = h < 35 || h > 330 ? '#0284C7' : '#EA580C';
  const mutedStroke = hslStr(h, 30, 62);
  return { dark: false, bgTop, bgBottom, border, accentA, accentB, spark, mutedStroke };
}

/** 生成随主题主色与深浅模式同步变化的浏览器标签页纯 SVG Favicon Data URL */
export function buildBrandFaviconDataUrl(primary: string, dark: boolean): string {
  const p = deriveIconPalette(primary, dark);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${p.bgTop}"/>
        <stop offset="100%" stop-color="${p.bgBottom}"/>
      </linearGradient>
      <linearGradient id="g" x1="0" y1="0.5" x2="1" y2="0.5">
        <stop offset="0%" stop-color="${p.accentA}"/>
        <stop offset="100%" stop-color="${p.accentB}"/>
      </linearGradient>
    </defs>
    <rect x="2" y="2" width="60" height="60" rx="16" fill="url(#bg)" stroke="${p.border}" stroke-opacity="${p.dark ? 0.5 : 0.75}" stroke-width="1.8"/>
    <path d="M8 42 C14 31, 20 31, 24 41 C28 50, 36 50, 40 41 C44 31, 50 31, 56 42" fill="none" stroke="url(#g)" stroke-width="3.6" stroke-linecap="round" opacity="0.62"/>
    <path d="M8 34 C14 45, 20 45, 24 34 L30 16 C31 13, 33 13, 34 16 L40 34 C44 45, 50 45, 56 34" fill="none" stroke="url(#g)" stroke-width="4.2" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="32" cy="14" r="3.8" fill="${p.spark}"/>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function useIconTheme() {
  const { resolved, primary } = useThemeMode();
  return deriveIconPalette(primary, resolved === 'dark');
}

function SquircleShell({
  size = 28,
  className,
  children,
}: IconProps & { children: (gradId: string, p: IconPalette) => React.ReactNode }) {
  const uid = useId().replace(/:/g, '');
  const p = useIconTheme();
  const bgId = `bg-${uid}`;
  const gradId = `gr-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      className={className}
      aria-hidden="true"
      style={{ display: 'block', flexShrink: 0 }}
    >
      <defs>
        <linearGradient id={bgId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={p.bgTop} />
          <stop offset="100%" stopColor={p.bgBottom} />
        </linearGradient>
        <linearGradient id={gradId} x1="0" y1="0.5" x2="1" y2="0.5">
          <stop offset="0%" stopColor={p.accentA} />
          <stop offset="100%" stopColor={p.accentB} />
        </linearGradient>
      </defs>
      <rect
        x="2"
        y="2"
        width="60"
        height="60"
        rx="16"
        fill={`url(#${bgId})`}
        stroke={p.border}
        strokeOpacity={p.dark ? 0.45 : 0.72}
        strokeWidth="1.6"
      />
      {children(gradId, p)}
    </svg>
  );
}

/** 1. LabSpace 品牌主图标（DNA 双螺旋 + 基因组峰值） */
export function LabSpaceBrandIcon({ size = 32, className }: IconProps) {
  return (
    <SquircleShell size={size} className={className}>
      {(g, p) => (
        <>
          <path
            d="M8 43 C14 32, 20 32, 24 42 C28 50, 36 50, 40 42 C44 32, 50 32, 56 43"
            fill="none"
            stroke={`url(#${g})`}
            strokeWidth="3.5"
            strokeLinecap="round"
            opacity="0.62"
          />
          <path
            d="M8 35 C14 45, 20 45, 24 35 L30 16 C31 13, 33 13, 34 16 L40 35 C44 45, 50 45, 56 35"
            fill="none"
            stroke={`url(#${g})`}
            strokeWidth="4.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="32" cy="14" r="3.6" fill={p.spark} />
        </>
      )}
    </SquircleShell>
  );
}

/** 2. 基因组与 SNP-index 浏览器图标（滑窗峰 + 双外显子轨道） */
export function GenomeBrowserIcon({ size = 28, className }: IconProps) {
  return (
    <SquircleShell size={size} className={className}>
      {(g, p) => (
        <>
          <path
            d="M8 33 C14 33, 18 30, 22 33 C26 36, 28 16, 32 16 C36 16, 38 36, 42 33 C46 30, 50 33, 56 33"
            fill="none"
            stroke={`url(#${g})`}
            strokeWidth="3.8"
            strokeLinecap="round"
          />
          <circle cx="32" cy="15.5" r="3.3" fill={p.spark} />
          <line x1="10" y1="44" x2="54" y2="44" stroke={`url(#${g})`} strokeWidth="1.8" opacity="0.7" />
          <rect x="12" y="41" width="11" height="6" rx="2" fill={`url(#${g})`} />
          <rect x="29" y="41" width="8" height="6" rx="2" fill={`url(#${g})`} />
          <rect x="42" y="41" width="10" height="6" rx="2" fill={`url(#${g})`} />
          <line x1="10" y1="52" x2="54" y2="52" stroke={`url(#${g})`} strokeWidth="1.6" opacity="0.55" />
          <rect x="16" y="49.5" width="9" height="5" rx="1.8" fill={`url(#${g})`} opacity="0.85" />
          <rect x="33" y="49.5" width="13" height="5" rx="1.8" fill={`url(#${g})`} opacity="0.85" />
        </>
      )}
    </SquircleShell>
  );
}

/** 3. 生信工具箱图标（分子六元环 + 序列比对条） */
export function BioToolsIcon({ size = 28, className }: IconProps) {
  return (
    <SquircleShell size={size} className={className}>
      {(g, p) => (
        <>
          <polygon
            points="32,16 40,21 40,30 32,35 24,30 24,21"
            fill="none"
            stroke={`url(#${g})`}
            strokeWidth="2.8"
            strokeLinejoin="round"
          />
          <line x1="32" y1="16" x2="32" y2="11" stroke={`url(#${g})`} strokeWidth="2.4" />
          <circle cx="32" cy="11" r="3" fill={p.spark} />
          <rect x="10" y="40" width="14" height="4.5" rx="2.2" fill={`url(#${g})`} />
          <rect x="28" y="40" width="12" height="4.5" rx="2.2" fill={`url(#${g})`} opacity="0.85" />
          <rect x="44" y="40" width="10" height="4.5" rx="2.2" fill={`url(#${g})`} />
          <rect x="14" y="48" width="18" height="4.5" rx="2.2" fill={`url(#${g})`} opacity="0.75" />
          <rect x="36" y="48" width="16" height="4.5" rx="2.2" fill={`url(#${g})`} opacity="0.9" />
        </>
      )}
    </SquircleShell>
  );
}

/** 4. 生信资源导航中心图标（科研罗盘星 + 轨道环） */
export function BioNavIcon({ size = 28, className }: IconProps) {
  return (
    <SquircleShell size={size} className={className}>
      {(g, p) => (
        <>
          <ellipse
            cx="32"
            cy="33"
            rx="21"
            ry="10"
            transform="rotate(-32 32 33)"
            fill="none"
            stroke={`url(#${g})`}
            strokeWidth="2.8"
            opacity="0.72"
          />
          <path
            d="M32 13 L36.5 28.5 L51 33 L36.5 37.5 L32 52 L27.5 37.5 L13 33 L27.5 28.5 Z"
            fill="none"
            stroke={`url(#${g})`}
            strokeWidth="3"
            strokeLinejoin="round"
          />
          <circle cx="32" cy="12" r="3.2" fill={p.spark} />
        </>
      )}
    </SquircleShell>
  );
}

/** 5. AI 科研个人助手图标（四芒星 + 神经轨道 + 焦点核） */
export function AgentAssistantIcon({ size = 28, className }: IconProps) {
  return (
    <SquircleShell size={size} className={className}>
      {(g, p) => (
        <>
          <ellipse cx="32" cy="32" rx="20" ry="10" transform="rotate(45 32 32)" fill="none" stroke={`url(#${g})`} strokeWidth="2.4" opacity="0.68" />
          <ellipse cx="32" cy="32" rx="20" ry="10" transform="rotate(-45 32 32)" fill="none" stroke={`url(#${g})`} strokeWidth="2.4" opacity="0.68" />
          <path
            d="M32 12 Q35 29 52 32 Q35 35 32 52 Q29 35 12 32 Q29 29 32 12 Z"
            fill="none"
            stroke={`url(#${g})`}
            strokeWidth="3"
            strokeLinejoin="round"
          />
          <circle cx="32" cy="32" r="3.4" fill={p.spark} />
        </>
      )}
    </SquircleShell>
  );
}

/** 6. 科研绘图 PlotStudio 图标（出版柱状图 + 拟合曲线） */
export function PlotStudioIcon({ size = 28, className }: IconProps) {
  return (
    <SquircleShell size={size} className={className}>
      {(g, p) => (
        <>
          <rect x="13" y="34" width="7" height="16" rx="2.5" fill={`url(#${g})`} opacity="0.68" />
          <rect x="24" y="26" width="7" height="24" rx="2.5" fill={`url(#${g})`} opacity="0.82" />
          <rect x="35" y="20" width="7" height="30" rx="2.5" fill={`url(#${g})`} />
          <rect x="46" y="30" width="6" height="20" rx="2.5" fill={`url(#${g})`} opacity="0.75" />
          <path d="M12 29 Q24 22 38 15 T53 23" fill="none" stroke={`url(#${g})`} strokeWidth="2.8" strokeLinecap="round" />
          <circle cx="38.5" cy="15" r="3.2" fill={p.spark} />
        </>
      )}
    </SquircleShell>
  );
}

/** 7. 公共基因组库图标（染色体条带 + 高亮位点） */
export function GenomesIcon({ size = 28, className }: IconProps) {
  return (
    <SquircleShell size={size} className={className}>
      {(g, p) => (
        <>
          <rect x="12" y="18" width="40" height="8" rx="4" fill="none" stroke={`url(#${g})`} strokeWidth="2.8" />
          <rect x="22" y="19.5" width="9" height="5" rx="1.5" fill={`url(#${g})`} />
          <rect x="37" y="19.5" width="7" height="5" rx="1.5" fill={p.spark} />
          <rect x="12" y="32" width="40" height="8" rx="4" fill="none" stroke={`url(#${g})`} strokeWidth="2.8" opacity="0.85" />
          <rect x="17" y="33.5" width="12" height="5" rx="1.5" fill={`url(#${g})`} />
          <rect x="34" y="33.5" width="10" height="5" rx="1.5" fill={`url(#${g})`} opacity="0.75" />
          <rect x="12" y="46" width="28" height="6" rx="3" fill={`url(#${g})`} opacity="0.6" />
        </>
      )}
    </SquircleShell>
  );
}

/** 8. 个人科研工作台图标（模块化网格 + 活跃进度核） */
export function WorkbenchIcon({ size = 28, className }: IconProps) {
  return (
    <SquircleShell size={size} className={className}>
      {(g, p) => (
        <>
          <rect x="12" y="13" width="17" height="17" rx="4" fill="none" stroke={`url(#${g})`} strokeWidth="2.8" />
          <rect x="35" y="13" width="17" height="11" rx="3.5" fill={`url(#${g})`} opacity="0.85" />
          <rect x="35" y="29" width="17" height="22" rx="4" fill="none" stroke={`url(#${g})`} strokeWidth="2.8" />
          <rect x="12" y="35" width="17" height="16" rx="4" fill={`url(#${g})`} opacity="0.68" />
          <circle cx="20.5" cy="21.5" r="3.2" fill={p.spark} />
        </>
      )}
    </SquircleShell>
  );
}

/** 9. 原生 PDF 工具箱图标（双文档叠层 + 拆合标识） */
export function PdfToolsIcon({ size = 28, className }: IconProps) {
  return (
    <SquircleShell size={size} className={className}>
      {(g, p) => (
        <>
          <path
            d="M18 13 H38 L48 23 V50 C48 51.6 46.6 53 45 53 H18 C16.4 53 15 51.6 15 50 V16 C15 14.4 16.4 13 18 13 Z"
            fill="none"
            stroke={`url(#${g})`}
            strokeWidth="2.8"
            strokeLinejoin="round"
          />
          <path d="M38 13 V23 H48" fill="none" stroke={`url(#${g})`} strokeWidth="2.6" strokeLinejoin="round" />
          <line x1="22" y1="31" x2="41" y2="31" stroke={`url(#${g})`} strokeWidth="2.8" strokeLinecap="round" />
          <line x1="22" y1="39" x2="36" y2="39" stroke={`url(#${g})`} strokeWidth="2.8" strokeLinecap="round" opacity="0.8" />
          <circle cx="41" cy="45" r="3.4" fill={p.spark} />
        </>
      )}
    </SquircleShell>
  );
}

/** 10. 文献与知识库图标（展开典籍 + 知识节点） */
export function LiteratureIcon({ size = 28, className }: IconProps) {
  return (
    <SquircleShell size={size} className={className}>
      {(g, p) => (
        <>
          <path
            d="M12 19 C18 16, 26 16, 32 21 C38 16, 46 16, 52 19 V47 C46 44, 38 44, 32 49 C26 44, 18 44, 12 47 Z"
            fill="none"
            stroke={`url(#${g})`}
            strokeWidth="2.8"
            strokeLinejoin="round"
          />
          <line x1="32" y1="21" x2="32" y2="49" stroke={`url(#${g})`} strokeWidth="2.4" />
          <circle cx="32" cy="14" r="3.2" fill={p.spark} />
        </>
      )}
    </SquircleShell>
  );
}

/** 11. 数据库速查图标（三层圆柱数据栈） */
export function DatabasesIcon({ size = 28, className }: IconProps) {
  return (
    <SquircleShell size={size} className={className}>
      {(g, p) => (
        <>
          <ellipse cx="32" cy="18" rx="18" ry="6" fill="none" stroke={`url(#${g})`} strokeWidth="2.8" />
          <path d="M14 18 V32 C14 35.3 22 38 32 38 C42 38 50 35.3 50 32 V18" fill="none" stroke={`url(#${g})`} strokeWidth="2.8" />
          <path d="M14 32 V45 C14 48.3 22 51 32 51 C42 51 50 48.3 50 45 V32" fill="none" stroke={`url(#${g})`} strokeWidth="2.8" opacity="0.8" />
          <circle cx="43" cy="27" r="2.8" fill={p.spark} />
        </>
      )}
    </SquircleShell>
  );
}
