/**
 * 生物信息学习平台纯 SVG 主题自适应视觉资产与章节图标。
 *
 * 所有图形均响应 ThemeContext 的明暗模式（light / dark）与主题主色（primary），
 * 零位图依赖，保证光明/黑暗主题下均具备高对比度与一致的品牌视觉。
 */

import { useId } from 'react';
import { useThemeMode } from '../../theme/ThemeContext';
import { deriveIconPalette } from '../BrandIcons';

export function BioinfoCourseHeroSvg({ width = 260, height = 132 }: { width?: number; height?: number }) {
  const { resolved, primary } = useThemeMode();
  const p = deriveIconPalette(primary, resolved === 'dark');
  const uid = useId().replace(/:/g, '');

  return (
    <svg
      width={width}
      height={height}
      viewBox="0 0 260 132"
      role="img"
      aria-label="Bioinformatics 3123214 课程双螺旋与多组学图谱"
      style={{ display: 'block', flexShrink: 0, maxWidth: '100%', height: 'auto' }}
    >
      <defs>
        <linearGradient id={`bg-${uid}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={p.bgTop} />
          <stop offset="100%" stopColor={p.bgBottom} />
        </linearGradient>
        <linearGradient id={`helix-${uid}`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor={p.accentA} />
          <stop offset="100%" stopColor={p.accentB} />
        </linearGradient>
      </defs>

      <rect
        x="2"
        y="2"
        width="256"
        height="128"
        rx="16"
        fill={`url(#bg-${uid})`}
        stroke={p.border}
        strokeOpacity={p.dark ? 0.45 : 0.7}
        strokeWidth="1.4"
      />

      {/* 背景坐标网格 */}
      <g stroke={p.mutedStroke} strokeOpacity={p.dark ? 0.22 : 0.25} strokeWidth="0.8">
        <line x1="20" y1="34" x2="240" y2="34" strokeDasharray="3 4" />
        <line x1="20" y1="66" x2="240" y2="66" strokeDasharray="3 4" />
        <line x1="20" y1="98" x2="240" y2="98" strokeDasharray="3 4" />
      </g>

      {/* DNA 双螺旋与碱基配对横梯 */}
      <g stroke={p.mutedStroke} strokeWidth="1.5" strokeLinecap="round" opacity="0.72">
        <line x1="34" y1="42" x2="34" y2="90" />
        <line x1="54" y1="53" x2="54" y2="79" />
        <line x1="94" y1="44" x2="94" y2="88" />
        <line x1="114" y1="52" x2="114" y2="80" />
      </g>
      <path
        d="M18 48 C36 22, 58 22, 74 66 C90 110, 112 110, 130 66"
        fill="none"
        stroke={`url(#helix-${uid})`}
        strokeWidth="3.2"
        strokeLinecap="round"
      />
      <path
        d="M18 84 C36 110, 58 110, 74 66 C90 22, 112 22, 130 66"
        fill="none"
        stroke={p.accentB}
        strokeWidth="2.6"
        strokeLinecap="round"
        opacity="0.85"
      />

      {/* 右侧系统发育树 + Manhattan 显著峰 */}
      <g fill="none" stroke={`url(#helix-${uid})`} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M148 56 H166 V34 H192" />
        <path d="M166 56 V76 H184 V64 H204" />
        <path d="M184 76 V88 H204" />
      </g>
      <circle cx="192" cy="34" r="3.4" fill={p.spark} />
      <circle cx="204" cy="64" r="3" fill={p.accentA} />
      <circle cx="204" cy="88" r="3" fill={p.accentB} />

      {/* 极简曼哈顿柱状信号 */}
      <g fill={p.accentA} opacity="0.78">
        <rect x="218" y="88" width="4" height="16" rx="2" />
        <rect x="226" y="74" width="4" height="30" rx="2" />
        <rect x="234" y="42" width="4.5" height="62" rx="2.2" fill={p.spark} />
        <rect x="242" y="80" width="4" height="24" rx="2" />
      </g>

      {/* 课程角标点 */}
      <circle cx="74" cy="66" r="4.2" fill={p.spark} />
    </svg>
  );
}

export function ChapterBadgeSvg({ chapterNum, size = 36 }: { chapterNum: number; size?: number }) {
  const { resolved, primary } = useThemeMode();
  const p = deriveIconPalette(primary, resolved === 'dark');
  const uid = useId().replace(/:/g, '');

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      role="img"
      aria-label={`Chapter ${chapterNum}`}
      style={{ display: 'block', flexShrink: 0 }}
    >
      <defs>
        <linearGradient id={`cb-${uid}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={p.bgTop} />
          <stop offset="100%" stopColor={p.bgBottom} />
        </linearGradient>
      </defs>
      <rect
        x="1.5"
        y="1.5"
        width="37"
        height="37"
        rx="10"
        fill={`url(#cb-${uid})`}
        stroke={p.border}
        strokeOpacity={p.dark ? 0.55 : 0.78}
        strokeWidth="1.4"
      />
      {chapterNum === 1 && (
        /* DNA + 数据库圆环 */
        <g fill="none" stroke={p.accentA} strokeWidth="2" strokeLinecap="round">
          <path d="M11 14 C16 14, 16 26, 20 26 C24 26, 24 14, 29 14" />
          <path d="M11 26 C16 26, 16 14, 20 14 C24 14, 24 26, 29 26" stroke={p.accentB} />
          <circle cx="20" cy="20" r="2.2" fill={p.spark} stroke="none" />
        </g>
      )}
      {chapterNum === 2 && (
        /* 动态规划比对矩阵与回溯路径 */
        <g fill="none" stroke={p.mutedStroke} strokeWidth="1.3">
          <rect x="10" y="10" width="20" height="20" rx="3" />
          <line x1="16.6" y1="10" x2="16.6" y2="30" />
          <line x1="23.3" y1="10" x2="23.3" y2="30" />
          <line x1="10" y1="16.6" x2="30" y2="16.6" />
          <line x1="10" y1="23.3" x2="30" y2="23.3" />
          <path d="M12 12 L19 19 L27 27" stroke={p.spark} strokeWidth="2.3" strokeLinecap="round" />
        </g>
      )}
      {chapterNum === 3 && (
        /* BLAST 种子扩展雷达 */
        <g fill="none" stroke={p.accentA} strokeWidth="1.9" strokeLinecap="round">
          <circle cx="18" cy="18" r="7" />
          <line x1="23.5" y1="23.5" x2="29" y2="29" strokeWidth="2.4" />
          <circle cx="16" cy="18" r="1.8" fill={p.spark} stroke="none" />
          <circle cx="20.5" cy="18" r="1.8" fill={p.accentB} stroke="none" />
        </g>
      )}
      {chapterNum === 4 && (
        /* 多序列比对条带 + HMM 节点 */
        <g strokeLinecap="round">
          <line x1="10" y1="13" x2="30" y2="13" stroke={p.accentA} strokeWidth="2.6" />
          <line x1="10" y1="20" x2="26" y2="20" stroke={p.accentB} strokeWidth="2.6" />
          <line x1="14" y1="27" x2="30" y2="27" stroke={p.accentA} strokeWidth="2.6" />
          <rect x="18" y="10" width="4" height="20" rx="1.5" fill={p.spark} opacity="0.45" />
        </g>
      )}
      {chapterNum === 5 && (
        /* 系统发育树 */
        <g fill="none" stroke={p.accentA} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M10 20 H16 V13 H28" />
          <path d="M16 20 V27 H22 V23 H28" />
          <path d="M22 27 V30 H28" />
          <circle cx="28" cy="13" r="2.1" fill={p.spark} stroke="none" />
          <circle cx="28" cy="23" r="1.8" fill={p.accentB} stroke="none" />
        </g>
      )}
      {chapterNum === 6 && (
        /* 基因组组装 De Bruijn 环路与 Contigs */
        <g fill="none" stroke={p.accentA} strokeWidth="2" strokeLinecap="round">
          <rect x="9" y="12" width="9" height="5" rx="2" fill={p.accentA} opacity="0.28" />
          <rect x="17" y="18" width="12" height="5" rx="2" fill={p.accentB} opacity="0.32" />
          <rect x="12" y="25" width="17" height="4.5" rx="2" stroke={p.spark} />
        </g>
      )}
      {chapterNum === 7 && (
        /* GWAS 曼哈顿显著峰与阈值虚线 */
        <g>
          <line x1="9" y1="16" x2="31" y2="16" stroke={p.spark} strokeWidth="1.2" strokeDasharray="2.5 2" />
          <circle cx="12" cy="26" r="1.8" fill={p.accentA} />
          <circle cx="16" cy="24" r="1.8" fill={p.accentB} />
          <circle cx="20" cy="12" r="2.6" fill={p.spark} />
          <circle cx="24" cy="23" r="1.8" fill={p.accentA} />
          <circle cx="28" cy="27" r="1.8" fill={p.accentB} />
        </g>
      )}
      {chapterNum === 8 && (
        /* 转录组火山图与表达波形 */
        <g fill="none" stroke={p.mutedStroke} strokeWidth="1.2">
          <line x1="20" y1="10" x2="20" y2="30" strokeDasharray="2 2" />
          <line x1="10" y1="26" x2="30" y2="26" />
          <circle cx="13" cy="14" r="2.4" fill={p.accentB} stroke="none" />
          <circle cx="27" cy="13" r="2.6" fill={p.spark} stroke="none" />
          <circle cx="20" cy="22" r="1.8" fill={p.accentA} stroke="none" />
        </g>
      )}
    </svg>
  );
}
