/**
 * LabSpace 自研纯矢量 SVG 科研插画组件库
 * 零位图依赖，实时响应 ThemeContext 的光明/黑暗模式与主题主色（primary），
 * 在任意 DPI / 屏幕尺寸下均保持锐利矢量表现。
 */

import { useId } from 'react';
import { useThemeMode } from '../theme/ThemeContext';
import { deriveIconPalette } from './BrandIcons';

/** 首页 Hero 主题自适应纯 SVG 科研背景插画（DNA 双螺旋 + QTL-seq 滑窗峰 + 分子晶格） */
export function LabSpaceHeroSvg() {
  const uid = useId().replace(/:/g, '');
  const { resolved, primary } = useThemeMode();
  const isDark = resolved === 'dark';
  const p = deriveIconPalette(primary, isDark);

  const surfaceA = isDark ? '#0D1320' : '#F8FAFF';
  const surfaceB = isDark ? '#121B2E' : '#EEF3FF';
  const gridStroke = isDark ? 'rgba(148,163,184,0.12)' : 'rgba(51,65,85,0.08)';
  const trackBg = isDark ? 'rgba(255,255,255,0.05)' : 'rgba(15,23,42,0.04)';

  return (
    <svg
      viewBox="0 0 1200 320"
      preserveAspectRatio="xMaxYMid slice"
      aria-hidden="true"
      style={{
        position: 'absolute',
        inset: 0,
        width: '100%',
        height: '100%',
        display: 'block',
        pointerEvents: 'none',
      }}
    >
      <defs>
        <linearGradient id={`hero-bg-${uid}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={surfaceA} stopOpacity="0.96" />
          <stop offset="55%" stopColor={surfaceB} stopOpacity="0.72" />
          <stop offset="100%" stopColor={p.bgBottom} stopOpacity={isDark ? '0.88' : '0.82'} />
        </linearGradient>
        <radialGradient id={`hero-glow-${uid}`} cx="78%" cy="32%" r="48%">
          <stop offset="0%" stopColor={p.accentA} stopOpacity={isDark ? '0.26' : '0.18'} />
          <stop offset="55%" stopColor={p.accentB} stopOpacity={isDark ? '0.1' : '0.08'} />
          <stop offset="100%" stopColor={p.accentA} stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`hero-line-${uid}`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor={p.accentA} stopOpacity="0.1" />
          <stop offset="45%" stopColor={p.accentA} stopOpacity="0.85" />
          <stop offset="100%" stopColor={p.accentB} stopOpacity="0.92" />
        </linearGradient>
        <linearGradient id={`hero-area-${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={p.accentA} stopOpacity={isDark ? '0.28' : '0.18'} />
          <stop offset="100%" stopColor={p.accentA} stopOpacity="0" />
        </linearGradient>
      </defs>

      <rect width="1200" height="320" fill={`url(#hero-bg-${uid})`} />
      <rect width="1200" height="320" fill={`url(#hero-glow-${uid})`} />

      {/* 精密科研坐标网格（右半区渐显） */}
      <g stroke={gridStroke} strokeWidth="1">
        {[64, 128, 192, 256].map((y) => (
          <line key={y} x1="480" y1={y} x2="1200" y2={y} strokeDasharray="4 6" />
        ))}
        {[580, 700, 820, 940, 1060, 1180].map((x) => (
          <line key={x} x1={x} y1="16" x2={x} y2="304" strokeDasharray="3 7" />
        ))}
      </g>

      {/* 右侧 QTL-seq 滑窗曲线 + 候选峰面积 */}
      <path
        d="M520 222 C600 220, 660 214, 720 198 C775 184, 820 96, 868 78 C916 60, 950 176, 1010 196 C1070 216, 1130 214, 1190 210 L1190 264 L520 264 Z"
        fill={`url(#hero-area-${uid})`}
      />
      <path
        d="M520 222 C600 220, 660 214, 720 198 C775 184, 820 96, 868 78 C916 60, 950 176, 1010 196 C1070 216, 1130 214, 1190 210"
        fill="none"
        stroke={`url(#hero-line-${uid})`}
        strokeWidth="3"
        strokeLinecap="round"
      />

      {/* p99 阈值虚线与峰值焦点 */}
      <line x1="560" y1="126" x2="1180" y2="126" stroke={p.spark} strokeWidth="1.4" strokeDasharray="6 5" opacity={isDark ? 0.55 : 0.45} />
      <line x1="868" y1="42" x2="868" y2="278" stroke={p.spark} strokeWidth="1.2" strokeDasharray="4 4" opacity={isDark ? 0.55 : 0.4} />
      <circle cx="868" cy="78" r="10" fill={p.spark} opacity="0.18" />
      <circle cx="868" cy="78" r="4.5" fill={p.spark} />

      {/* 基因外显子与多轨道结构示意 */}
      <g opacity={isDark ? 0.8 : 0.72}>
        <rect x="640" y="252" width="520" height="18" rx="9" fill={trackBg} />
        <line x1="660" y1="261" x2="1140" y2="261" stroke={p.accentA} strokeWidth="1.6" opacity="0.55" />
        <rect x="705" y="256" width="44" height="10" rx="3" fill={p.accentA} opacity="0.72" />
        <rect x="768" y="256" width="26" height="10" rx="3" fill={p.accentA} opacity="0.88" />
        <rect x="844" y="256" width="52" height="10" rx="3" fill={p.spark} opacity="0.82" />
        <rect x="920" y="256" width="38" height="10" rx="3" fill={p.accentB} opacity="0.8" />
        <rect x="1015" y="256" width="64" height="10" rx="3" fill={p.accentB} opacity="0.65" />
      </g>

      {/* 右上角分子六元环晶格装饰 */}
      <g transform="translate(1035, 34)" stroke={p.accentB} strokeWidth="1.6" fill="none" opacity={isDark ? 0.42 : 0.32}>
        <polygon points="36,4 64,20 64,52 36,68 8,52 8,20" />
        <polygon points="92,20 120,36 120,68 92,84 64,68 64,36" />
        <circle cx="36" cy="4" r="3" fill={p.accentA} />
        <circle cx="92" cy="20" r="3" fill={p.spark} />
      </g>
    </svg>
  );
}

/** 基因组浏览器 & 生信资源导航主题自适应纯 SVG 预览插画 */
export function GenomeBrowserCoverSvg({ height = 152 }: { height?: number }) {
  const uid = useId().replace(/:/g, '');
  const { resolved, primary } = useThemeMode();
  const isDark = resolved === 'dark';
  const p = deriveIconPalette(primary, isDark);

  const cardBg = isDark ? '#111827' : '#F8FAFC';
  const grid = isDark ? '#1F2937' : '#E2E8F0';
  const textCol = isDark ? '#94A3B8' : '#64748B';

  return (
    <svg
      viewBox="0 0 460 168"
      width="100%"
      height={height}
      preserveAspectRatio="xMidYMid meet"
      aria-label="基因组与多轨道线性视图矢量预览"
      style={{
        display: 'block',
        borderRadius: 10,
        background: cardBg,
        border: `1px solid ${isDark ? 'rgba(148,163,184,0.16)' : 'rgba(15,23,42,0.08)'}`,
      }}
    >
      <defs>
        <linearGradient id={`cov-grad-${uid}`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor={p.accentA} />
          <stop offset="100%" stopColor={p.accentB} />
        </linearGradient>
        <linearGradient id={`cov-fill-${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={p.accentA} stopOpacity={isDark ? '0.32' : '0.2'} />
          <stop offset="100%" stopColor={p.accentA} stopOpacity="0.02" />
        </linearGradient>
      </defs>

      {/* 背景网格 */}
      {[28, 52, 76].map((y) => (
        <line key={y} x1="36" y1={y} x2="440" y2={y} stroke={grid} strokeWidth="1" strokeDasharray="3 3" />
      ))}

      {/* 选区高亮带 */}
      <rect x="196" y="14" width="96" height="142" fill={p.accentA} opacity={isDark ? 0.14 : 0.08} rx="3" />
      <line x1="244" y1="14" x2="244" y2="156" stroke={p.spark} strokeWidth="1.5" strokeDasharray="4 2" />

      {/* SNP-index 滑窗峰 */}
      <path
        d="M38 74 C90 73, 145 70, 185 58 C215 48, 228 22, 244 20 C260 18, 275 50, 310 62 C350 74, 395 73, 438 72 L438 82 L38 82 Z"
        fill={`url(#cov-fill-${uid})`}
      />
      <path
        d="M38 74 C90 73, 145 70, 185 58 C215 48, 228 22, 244 20 C260 18, 275 50, 310 62 C350 74, 395 73, 438 72"
        fill="none"
        stroke={`url(#cov-grad-${uid})`}
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <line x1="38" y1="36" x2="438" y2="36" stroke={p.spark} strokeWidth="1.1" strokeDasharray="4 3" opacity="0.7" />
      <circle cx="244" cy="20" r="3.6" fill={p.spark} />

      {/* 坐标标尺 */}
      <line x1="36" y1="90" x2="440" y2="90" stroke={textCol} strokeWidth="1" />
      {[
        { x: 40, t: '9.0 Mb' },
        { x: 140, t: '9.8 Mb' },
        { x: 244, t: '10.38 Mb' },
        { x: 345, t: '11.2 Mb' },
        { x: 426, t: '12.0 Mb' },
      ].map((tk) => (
        <g key={tk.t}>
          <line x1={tk.x} y1="87" x2={tk.x} y2="93" stroke={textCol} strokeWidth="1" />
          <text x={tk.x} y="85" textAnchor="middle" fontSize="8" fill={textCol}>
            {tk.t}
          </text>
        </g>
      ))}

      {/* 轨道 1: GFF3 基因结构 */}
      <text x="32" y="110" textAnchor="end" fontSize="8" fill={textCol}>GFF3</text>
      <line x1="64" y1="107" x2="148" y2="107" stroke={p.accentB} strokeWidth="1.4" />
      <rect x="64" y="103" width="24" height="8" rx="2" fill={p.accentB} />
      <rect x="108" y="103" width="40" height="8" rx="2" fill={p.accentB} />

      <line x1="210" y1="107" x2="294" y2="107" stroke={p.accentA} strokeWidth="1.5" />
      <rect x="210" y="103" width="20" height="8" rx="2" fill={p.accentA} />
      <rect x="238" y="103" width="24" height="8" rx="2" fill={p.accentA} />
      <rect x="272" y="103" width="22" height="8" rx="2" fill={p.accentA} />

      {/* 轨道 2: bedGraph 信号轨 */}
      <text x="32" y="133" textAnchor="end" fontSize="8" fill={textCol}>Signal</text>
      <rect x="82" y="128" width="48" height="8" rx="1.5" fill={p.accentB} opacity="0.6" />
      <rect x="196" y="120" width="96" height="16" rx="1.5" fill={p.accentB} opacity="0.82" />
      <rect x="310" y="126" width="66" height="10" rx="1.5" fill={p.accentB} opacity="0.65" />

      {/* 轨道 3: narrowPeak 峰轨 */}
      <text x="32" y="152" textAnchor="end" fontSize="8" fill={textCol}>Peak</text>
      <rect x="228" y="145" width="34" height="8" rx="2" fill={p.spark} opacity="0.85" />
      <rect x="336" y="145" width="26" height="8" rx="2" fill={p.spark} opacity="0.65" />
    </svg>
  );
}
