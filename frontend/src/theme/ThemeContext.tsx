import { isHexColor, readableBrand, readPreference, writePreference } from './contrast';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ConfigProvider } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import { darkTheme, lightTheme, tokens } from './tokens';
import { buildBrandFaviconDataUrl } from '../components/BrandIcons';

export type ThemeMode = 'light' | 'dark' | 'auto';

interface ThemeCtx {
  mode: ThemeMode;
  resolved: 'light' | 'dark';
  setMode: (m: ThemeMode) => void;
  /** 品牌主色（Ant Design ColorPicker 可调） */
  primary: string;
  setPrimary: (color: string) => void;
  resetPrimary: () => void;
}

const Ctx = createContext<ThemeCtx>({
  mode: 'auto',
  resolved: 'light',
  setMode: () => {},
  primary: tokens.colorPrimary,
  setPrimary: () => {},
  resetPrimary: () => {},
});

const STORAGE_KEY = 'labspace.theme';
const PRIMARY_KEY = 'labspace.primary';

/** 与 styles.css 的 --d509-font-sans 保持同一字体栈，供 AntD 组件继承 */
export const FONT_FAMILY =
  "'HONOR Sans', 'HONOR Sans CN', -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', 'Helvetica Neue', Arial, sans-serif";

/** ColorPicker 的预设色板：常用品牌色 + 科研图表色 */
export const PRIMARY_PRESETS: { label: string; colors: string[] }[] = [
  {
    label: '推荐',
    colors: [
      '#2B5CE6',
      '#1677FF',
      '#12A594',
      '#13C2C2',
      '#52C41A',
      '#FA8C16',
      '#FAAD14',
      '#EB2F96',
      '#722ED1',
      '#D4380D',
      '#1F2937',
    ],
  },
];

function hexToRgba(hex: string, alpha: number): string {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex.trim());
  if (!m) return `rgba(43, 92, 230, ${alpha})`;
  return `rgba(${parseInt(m[1], 16)}, ${parseInt(m[2], 16)}, ${parseInt(m[3], 16)}, ${alpha})`;
}

function readPrimary(): string {
  const saved = readPreference(PRIMARY_KEY);
  return isHexColor(saved) ? saved : tokens.colorPrimary;
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [mode, setModeState] = useState<ThemeMode>(
    () => {
      const saved = readPreference(STORAGE_KEY);
      return saved === 'light' || saved === 'dark' || saved === 'auto' ? saved : 'auto';
    },
  );
  const [primary, setPrimaryState] = useState(readPrimary);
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

  const resolved: 'light' | 'dark' = mode === 'auto' ? (systemDark ? 'dark' : 'light') : mode;

  // 站点自定义 CSS 变量依赖 html[data-theme]；不同步会导致 AntD 深色而页面底色/滚动条仍是浅色。
  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', resolved);
    root.style.colorScheme = resolved;
  }, [resolved]);

  const [reducedMotion, setReducedMotion] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReducedMotion(mq.matches);
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);
  const actionPrimary = useMemo(() => readableBrand(primary, '#ffffff'), [primary]);
  const linkPrimary = useMemo(() => readableBrand(primary, resolved === 'dark' ? '#202d3b' : '#ffffff'), [primary, resolved]);

  // 供非 antd 样式引用（--d509-brand 以此为基准）；默认色时不写入，
// 让深色主题的明亮蓝 fallback 生效。
  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty('--d509-primary', linkPrimary);
    root.style.setProperty('--d509-action-primary', actionPrimary);
  }, [linkPrimary, actionPrimary]);

  // 随主题主色与深浅模式实时更新浏览器标签页 Favicon
  useEffect(() => {
    const href = buildBrandFaviconDataUrl(primary, resolved === 'dark');
    let link = document.querySelector<HTMLLinkElement>('link#d509-dynamic-favicon');
    if (!link) {
      link = document.createElement('link');
      link.id = 'd509-dynamic-favicon';
      link.rel = 'icon';
      link.type = 'image/svg+xml';
      document.head.appendChild(link);
    }
    link.href = href;
  }, [primary, resolved]);

  const setMode = useCallback((m: ThemeMode) => {
    setModeState(m);
    writePreference(STORAGE_KEY, m);
  }, []);

  const setPrimary = useCallback((color: string) => {
    if (!isHexColor(color)) return;
    setPrimaryState(color);
    writePreference(PRIMARY_KEY, color);
  }, []);

  const resetPrimary = useCallback(() => {
    setPrimaryState(tokens.colorPrimary);
    writePreference(PRIMARY_KEY, null);
  }, []);

  const themeConfig = useMemo(() => {
    const isDark = resolved === 'dark';
    const base = isDark ? darkTheme : lightTheme;
    return {
      ...base,
      token: {
        ...base.token,
        fontFamily: FONT_FAMILY,
        colorPrimary: actionPrimary,
        colorInfo: linkPrimary,
        colorLink: linkPrimary,
        motion: !reducedMotion,
        controlOutline: hexToRgba(primary, isDark ? 0.24 : 0.18),
      },
      components: {
        ...base.components,
        Menu: {
          ...base.components?.Menu,
          itemSelectedBg: hexToRgba(primary, isDark ? 0.18 : 0.09),
          darkItemSelectedBg: hexToRgba(primary, 0.2),
        },
        Segmented: {
          ...base.components?.Segmented,
          ...(isDark
            ? {
                itemSelectedBg: hexToRgba(primary, 0.26),
                itemSelectedColor: '#F8FAFC',
              }
            : {}),
        },
        Progress: { ...base.components?.Progress, defaultColor: linkPrimary },
      },
    };
  }, [resolved, primary, actionPrimary, linkPrimary, reducedMotion]);

  const value = useMemo(
    () => ({ mode, resolved, setMode, primary, setPrimary, resetPrimary }),
    [mode, resolved, setMode, primary, setPrimary, resetPrimary],
  );

  return (
    <Ctx.Provider value={value}>
      <ConfigProvider
        locale={zhCN}
        theme={themeConfig}
        componentSize="middle"
        wave={{ disabled: reducedMotion }}
        // 所有对话框默认垂直居中：此前 stick 在 top:100px，高分屏上显得贴顶，
        // 长表单配合 70vh 最大高度时下半屏空白过多。单个 Modal 可用 centered={false} 覆盖。
        modal={{ centered: true }}
      >
        {children}
      </ConfigProvider>
    </Ctx.Provider>
  );
}

export const useThemeMode = () => useContext(Ctx);