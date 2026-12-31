import { isHexColor, readableBrand } from './contrast';
import { DEFAULT_APPEARANCE, mixPageTint, normalizeAppearance, persistAppearance, readAppearance, type Appearance, type ThemeMode } from './appearance';
import { useAuth } from '../app/AuthContext';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ConfigProvider } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import { darkTheme, lightTheme, tokens } from './tokens';
import { buildBrandFaviconDataUrl } from '../components/BrandIcons';

export type { ThemeMode } from './appearance';

interface ThemeCtx {
  mode: ThemeMode;
  resolved: 'light' | 'dark';
  setMode: (m: ThemeMode) => void;
  /** 品牌主色（Ant Design ColorPicker 可调） */
  primary: string;
  setPrimary: (color: string) => void;
  resetPrimary: () => void;
  appearance: Appearance;
  updateAppearance: (patch:Partial<Appearance>)=>boolean;
  resetAppearance: ()=>boolean;
}

const Ctx = createContext<ThemeCtx>({
  mode: 'auto',
  resolved: 'light',
  setMode: () => {},
  primary: tokens.colorPrimary,
  setPrimary: () => {},
  resetPrimary: () => {},
  appearance:DEFAULT_APPEARANCE,updateAppearance:()=>false,resetAppearance:()=>false,
});


/** 与 styles.css 的 --d509-font-sans 保持同一字体栈，供 AntD 组件继承 */
export const FONT_FAMILY = "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', 'Noto Sans CJK SC', 'Hiragino Sans GB', 'HONOR Sans CN', Arial, sans-serif";
const HONOR_FONT = "'HONOR Sans', 'HONOR Sans CN', "+FONT_FAMILY;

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

export function ThemeProvider({ children }: { children: ReactNode }) {
  const {me}=useAuth();
  const account=me?.authenticated?(me.id||me.email||''):'';
  const [stored,setStored]=useState(()=>({account,prefs:readAppearance(account)}));
  const appearance=useMemo(()=>stored.account===account?stored.prefs:readAppearance(account),[stored,account]);
  const current=useRef({account,prefs:appearance});
  current.current={account,prefs:appearance};
  const {mode,primary,accent,surface,font,fontSize,image}=appearance;
  const fontFamily=font==='honor'?HONOR_FONT:FONT_FAMILY;
  const updateAppearance=useCallback((patch:Partial<Appearance>)=>{
    if(current.current.account!==account)return false;
    const next=normalizeAppearance({...current.current.prefs,...patch});
    if(!account)next.image=null;
    const saved=persistAppearance(account,next);
    if(!saved&&patch.image)return false;
    current.current={account,prefs:next};
    setStored({account,prefs:next});
    return saved;
  },[appearance,account]);
  const resetAppearance=useCallback(()=>updateAppearance({...DEFAULT_APPEARANCE}),[updateAppearance]);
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
  const accentColor=useMemo(()=>readableBrand(accent,resolved==='dark'?'#202d3b':'#ffffff'),[accent,resolved]);

  // 供非 antd 样式引用（--d509-brand 以此为基准）；默认色时不写入，
// 让深色主题的明亮蓝 fallback 生效。
  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty('--d509-primary', linkPrimary);
    root.style.setProperty('--d509-action-primary', actionPrimary);
    root.style.setProperty('--d509-accent',accentColor);
    root.style.setProperty('--d509-page-tint',mixPageTint(surface,resolved==='dark'));
    root.style.setProperty('--d509-font-sans',fontFamily);
    root.style.setProperty('--d509-font-size',fontSize+'px');
    if(account&&image){root.style.setProperty('--d509-user-wallpaper','url("'+image+'")');root.dataset.wallpaper='true';}
    else{root.style.removeProperty('--d509-user-wallpaper');delete root.dataset.wallpaper;}
  }, [linkPrimary,actionPrimary,accentColor,surface,fontFamily,fontSize,account,image,resolved]);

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

  const setMode = useCallback((m:ThemeMode)=>{updateAppearance({mode:m});},[updateAppearance]);
  const setPrimary=useCallback((color:string)=>{if(isHexColor(color))updateAppearance({primary:color});},[updateAppearance]);
  const resetPrimary=useCallback(()=>{updateAppearance({primary:tokens.colorPrimary});},[updateAppearance]);

  const themeConfig = useMemo(() => {
    const isDark = resolved === 'dark';
    const base = isDark ? darkTheme : lightTheme;
    return {
      ...base,
      token: {
        ...base.token,
        fontFamily,
        fontSize,
        colorBgLayout: mixPageTint(surface,isDark),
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
        Progress: { ...base.components?.Progress, defaultColor: accentColor },
      },
    };
  }, [resolved, primary, actionPrimary, linkPrimary, accentColor, fontFamily,fontSize,surface,reducedMotion]);

  const value = useMemo(
    () => ({ mode, resolved, setMode, primary, setPrimary, resetPrimary,appearance,updateAppearance,resetAppearance }),
    [mode,resolved,setMode,primary,setPrimary,resetPrimary,appearance,updateAppearance,resetAppearance],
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