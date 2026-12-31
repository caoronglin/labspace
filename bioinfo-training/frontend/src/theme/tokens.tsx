import { readableBrand, readPreference, writePreference } from './contrast';
import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { ConfigProvider, theme as antdTheme } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import type { ThemeConfig } from 'antd';

/**
 * 设计令牌 —— 与 D509 工作台（/opt/labspace/frontend/src/theme/tokens.ts）保持一致。
 * 平台既可从门户 iframe 内嵌打开，也可独立访问；内嵌时由门户通过
 * postMessage({ type: 'labspace:theme' }) 注入主题模式与品牌主色。
 */
export type ThemeMode = 'light' | 'dark' | 'auto';

export const designTokens = {
  colorPrimary: '#2B5CE6',
  colorAccent: '#12A594',
  colorBgLayout: '#F2F5F8',
  colorBgContainer: '#FFFFFF',
  colorText: '#182333',
  colorTextSecondary: '#48586A',
  colorBorder: '#DCE3EA',
  colorSuccess: '#15803D',
  colorWarning: '#A85210',
  colorError: '#DC2626',
  colorInfo: '#2B5CE6',
  borderRadius: 10,
  borderRadiusLG: 14,
  borderRadiusSM: 8,
  controlHeight: 34,
  fontSize: 14,
  wireframe: false,
  motion: true,
  focusOutline: true,
  motionDurationFast: '0.12s',
  motionDurationMid: '0.2s',
  motionDurationSlow: '0.34s',
  motionEaseOut: 'cubic-bezier(0.16, 1, 0.3, 1)',
  motionEaseInOut: 'cubic-bezier(0.22, 0.61, 0.36, 1)',
} as const;

export const layoutTokens = {
  siderWidth: 232,
  siderCollapsedWidth: 68,
  headerHeight: 60,
  contentPadding: 24,
  gutter: 16,
} as const;

export const brandGradient = 'linear-gradient(135deg, #2B5CE6 0%, #12A594 100%)';

const fontStack =
  '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Helvetica Neue", Arial, sans-serif';

const baseToken = {
  colorPrimary: designTokens.colorPrimary,
  colorInfo: designTokens.colorPrimary,
  colorSuccess: designTokens.colorSuccess,
  colorWarning: designTokens.colorWarning,
  colorError: designTokens.colorError,
  colorLink: designTokens.colorPrimary,
  borderRadius: designTokens.borderRadius,
  borderRadiusLG: designTokens.borderRadiusLG,
  borderRadiusSM: designTokens.borderRadiusSM,
  fontSize: designTokens.fontSize,
  controlHeight: designTokens.controlHeight,
  fontFamily: fontStack,
  wireframe: false,
  motionDurationFast: designTokens.motionDurationFast,
  motionDurationMid: designTokens.motionDurationMid,
  motionDurationSlow: designTokens.motionDurationSlow,
  motionEaseOut: designTokens.motionEaseOut,
  motionEaseInOut: designTokens.motionEaseInOut,
};

const componentToken: ThemeConfig['components'] = {
  Layout: {
    headerHeight: layoutTokens.headerHeight,
    headerPadding: '0 20px',
    bodyBg: designTokens.colorBgLayout,
    siderBg: designTokens.colorBgContainer,
  },
  Menu: {
    itemHeight: 38,
    itemBorderRadius: 8,
    collapsedWidth: layoutTokens.siderCollapsedWidth,
    groupTitleFontSize: 12,
    itemMarginInline: 6,
    iconMarginInlineEnd: 10,
  },
  Card: {
    borderRadiusLG: designTokens.borderRadiusLG,
    paddingLG: 20,
    headerHeight: 48,
    headerFontSize: 15,
  },
  Button: {
    controlHeight: designTokens.controlHeight,
    fontWeight: 500,
  },
  Input: {
    controlHeight: designTokens.controlHeight,
    activeShadow: '0 0 0 3px rgba(43, 92, 230, 0.18)',
  },
  Select: { controlHeight: designTokens.controlHeight },
  Segmented: {
    itemSelectedBg: designTokens.colorBgContainer,
    trackBg: 'rgba(20, 26, 34, 0.04)',
  },
  Table: {
    headerBg: '#FAFBFC',
    headerColor: '#48586A',
    headerSplitColor: 'transparent',
    rowHoverBg: '#F5F8FF',
    cellPaddingBlock: 12,
  },
  Tag: {
    defaultBg: 'rgba(20, 26, 34, 0.045)',
    borderRadiusSM: 6,
  },
  Statistic: {
    titleFontSize: 13,
    contentFontSize: 26,
  },
  Tooltip: { borderRadius: 8 },
  Modal: { borderRadiusLG: designTokens.borderRadiusLG },
  Drawer: { borderRadiusLG: 0 },
  Descriptions: {
    titleMarginBottom: 12,
    labelBg: '#FAFBFC',
  },
  Progress: { defaultColor: designTokens.colorPrimary },
  Empty: { colorTextDescription: designTokens.colorTextSecondary },
  Skeleton: {
    gradientFromColor: 'rgba(20, 26, 34, 0.04)',
    gradientToColor: 'rgba(20, 26, 34, 0.08)',
  },
};

export const lightTheme: ThemeConfig = {
  algorithm: antdTheme.defaultAlgorithm,
  token: {
    ...baseToken,
    colorBgLayout: designTokens.colorBgLayout,
    colorBgContainer: designTokens.colorBgContainer,
    colorBgElevated: '#FFFFFF',
    colorText: designTokens.colorText,
    colorTextSecondary: designTokens.colorTextSecondary,
    colorTextTertiary: '#636D7B',
    colorBorder: designTokens.colorBorder,
    colorBorderSecondary: '#E7EDF2',
    colorFillQuaternary: 'rgba(20, 26, 34, 0.04)',
    colorFillTertiary: 'rgba(20, 26, 34, 0.06)',
    boxShadow: '0 1px 2px rgba(16, 24, 40, 0.06)',
    boxShadowSecondary: '0 4px 14px rgba(16, 24, 40, 0.08)',
  },
  components: componentToken,
};

export const darkTheme: ThemeConfig = {
  algorithm: antdTheme.darkAlgorithm,
  token: {
    ...baseToken,
    colorBgLayout: '#101821',
    colorBgContainer: '#17212C',
    colorBgElevated: '#202D3B',
    colorText: '#E8ECF2',
    colorTextSecondary: '#A9B9CA',
    colorTextTertiary: '#8E99AA',
    colorBorder: '#242C38',
    colorBorderSecondary: '#1E2530',
    colorFillQuaternary: 'rgba(255, 255, 255, 0.04)',
    colorFillTertiary: 'rgba(255, 255, 255, 0.07)',
    boxShadow: '0 1px 2px rgba(0, 0, 0, 0.4)',
    boxShadowSecondary: '0 10px 30px rgba(0, 0, 0, 0.5)',
  },
  components: {
    ...componentToken,
    Layout: { ...componentToken.Layout, bodyBg: '#101821', siderBg: '#17212C' },
    Menu: {
      ...componentToken.Menu,
      darkItemBg: 'transparent',
      darkSubMenuItemBg: 'transparent',
      darkItemColor: '#A9B9CA',
      darkItemSelectedBg: 'rgba(91, 139, 255, 0.18)',
      darkItemSelectedColor: '#E8ECF2',
      darkItemHoverBg: 'rgba(255, 255, 255, 0.06)',
    },
    Segmented: {
      ...componentToken.Segmented,
      itemSelectedBg: 'rgba(91, 139, 255, 0.24)',
      trackBg: 'rgba(255, 255, 255, 0.06)',
    },
    Table: { ...componentToken.Table, headerBg: '#202D3B' },
    Tag: { ...componentToken.Tag, defaultBg: 'rgba(255, 255, 255, 0.07)' },
    Descriptions: { ...componentToken.Descriptions, labelBg: '#202D3B' },
    Skeleton: {
      ...componentToken.Skeleton,
      gradientFromColor: 'rgba(255, 255, 255, 0.05)',
      gradientToColor: 'rgba(255, 255, 255, 0.1)',
    },
    Empty: { ...componentToken.Empty, colorTextDescription: '#A9B9CA' },
  },
};

const MODE_KEY = 'labspace.theme';
const PRIMARY_KEY = 'labspace.primary';
const HEX = /^#[0-9a-f]{6}$/i;

function readInitial(): { mode: ThemeMode; primary: string } {
  if (typeof window === 'undefined') return { mode: 'auto', primary: designTokens.colorPrimary };
  const params = new URLSearchParams(window.location.search);
  const qMode = params.get('theme');
  const qPrimary = params.get('primary');
  const savedMode = readPreference(MODE_KEY);
  const savedPrimary = readPreference(PRIMARY_KEY);
  const mode: ThemeMode =
    qMode === 'light' || qMode === 'dark' || qMode === 'auto'
      ? qMode
      : savedMode === 'light' || savedMode === 'dark' || savedMode === 'auto'
        ? savedMode
        : 'auto';
  const primary = qPrimary && HEX.test(qPrimary)
    ? qPrimary
    : savedPrimary && HEX.test(savedPrimary)
      ? savedPrimary
      : designTokens.colorPrimary;
  return { mode, primary };
}

/** 监听系统「减少动态效果」偏好，动态切换（用户可在系统设置中随时修改）。 */
export function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mql = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (event: MediaQueryListEvent) => setReduced(event.matches);
    setReduced(mql.matches);
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, []);

  return reduced;
}

/** 仅接受同主机（门户 iframe 不同端口）发来的主题消息 */
function fromSameHost(origin: string): boolean {
  try {
    return new URL(origin).hostname === window.location.hostname;
  } catch {
    return false;
  }
}

const TrainingThemeContext = createContext<{mode: ThemeMode; resolved: "dark" | "light"; setMode: (mode: ThemeMode) => void}>({mode: 'auto', resolved: "light", setMode: () => {}});
export const useTrainingTheme = () => useContext(TrainingThemeContext);

export const ConfigProviderWrapper = ({ children }: { children: React.ReactNode }) => {
  const reducedMotion = usePrefersReducedMotion();
  const initial = useMemo(readInitial, []);
  const [mode, setMode] = useState<ThemeMode>(initial.mode);
  const [primary, setPrimary] = useState(initial.primary);
  const [systemDark, setSystemDark] = useState(
    () => window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false,
  );

  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!mq) return;
    const handler = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);

  // 内嵌在门户 iframe 时主动请求一次主题，避免门户首次注入早于监听挂载。
  useEffect(() => {
    if (window.parent !== window) {
      window.parent.postMessage({ type: 'labspace:request-theme' }, '*');
    }
  }, []);

  // 门户内嵌时通过 postMessage 注入主题；独立访问时沿用本地/系统设置。
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; mode?: string; primary?: string } | null;
      if (!data || data.type !== 'labspace:theme' || window.parent === window || event.source !== window.parent || !fromSameHost(event.origin)) return;
      if (data.mode === 'light' || data.mode === 'dark' || data.mode === 'auto') {
        setMode(data.mode);
        writePreference(MODE_KEY, data.mode);
      }
      if (typeof data.primary === 'string' && HEX.test(data.primary)) {
        setPrimary(data.primary);
        writePreference(PRIMARY_KEY, data.primary);
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  const resolved: 'light' | 'dark' = mode === 'auto' ? (systemDark ? 'dark' : 'light') : mode;

  const actionPrimary = useMemo(() => readableBrand(primary, '#ffffff'), [primary]);
  const linkPrimary = useMemo(() => readableBrand(primary, resolved === 'dark' ? '#202d3b' : '#ffffff'), [primary, resolved]);
  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', resolved);
    root.style.colorScheme = resolved;
    root.style.setProperty('--bio-brand', linkPrimary);
    root.style.setProperty('--bio-action-primary', actionPrimary);
  }, [resolved, linkPrimary, actionPrimary]);

  const theme = useMemo<ThemeConfig>(() => {
    const base = resolved === 'dark' ? darkTheme : lightTheme;
    return {
      ...base,
      token: {
        ...base.token,
        colorPrimary: actionPrimary,
        colorInfo: linkPrimary,
        colorLink: linkPrimary,
        motion: reducedMotion ? false : true,
        focusOutline: true,
      },
      components: {
        ...base.components,
        Menu: {
          ...(base.components?.Menu ?? {}),
          itemColor: resolved === 'dark' ? '#A9B9CA' : '#48586A',
          itemSelectedColor: linkPrimary,
          darkItemColor: '#A9B9CA',
          darkItemSelectedColor: linkPrimary,
        },
        Progress: { ...(base.components?.Progress ?? {}), defaultColor: linkPrimary },
      },
    };
  }, [resolved, actionPrimary, linkPrimary, reducedMotion]);

  return (
    <TrainingThemeContext.Provider value={{mode, resolved, setMode: (next) => { setMode(next); writePreference(MODE_KEY, next); }}}>
      <ConfigProvider locale={zhCN} theme={theme} componentSize="middle" wave={{disabled: reducedMotion}}>
        {children}
      </ConfigProvider>
    </TrainingThemeContext.Provider>
  );
};