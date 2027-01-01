import {
  useEffect,
  useMemo,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  Alert,
  Modal,
  Button,
  Card,
  Col,
  Empty,
  Flex,
  Input,
  Popover,
  Row,
  Skeleton,
  Tag,
  Tooltip,
  Typography,
} from "antd";
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";

import {
  AimOutlined,
  AppstoreOutlined,
  ArrowRightOutlined,
  BookOutlined,
  ClockCircleOutlined,
  CloudServerOutlined,
  CodeOutlined,
  ConsoleSqlOutlined,
  DatabaseOutlined,
  ExperimentOutlined,
  FilePdfOutlined,
  FileSearchOutlined,
  FolderOpenOutlined,
  GlobalOutlined,
  NotificationOutlined,
  PartitionOutlined,
  RobotOutlined,
  ScanOutlined,
  SearchOutlined,
  StarFilled,
  StarOutlined,
  ToolOutlined,
} from "@ant-design/icons";
import { api, type ServiceItem } from "../services/api";
import { CATEGORY_LABEL } from "../components/ServiceCard";
import { serviceTarget } from "../utils/serviceRoute";
import { useAuth } from "../app/AuthContext";
import { LabSpaceHeroSvg } from "../components/ThemeIllustrations";
import { tokens } from '../theme/tokens';
import { palette } from '../theme/palette';

/* ------------------------------------------------------------ 常量 */

/** WMO 天气代码 → 图标，用于 Hero 标题旁的今日天气胶囊。 */
function weatherGlyph(code: number | null | undefined): string {
  if (code == null) return "🌡️";
  if (code === 0) return "☀️";
  if (code === 1) return "🌤️";
  if (code === 2) return "⛅";
  if (code === 3) return "☁️";
  if (code === 45 || code === 48) return "🌫️";
  if (code >= 51 && code <= 57) return "🌦️";
  if (code >= 61 && code <= 67) return "🌧️";
  if (code >= 71 && code <= 77) return "❄️";
  if (code >= 80 && code <= 82) return "🌦️";
  if (code >= 85 && code <= 86) return "🌨️";
  if (code >= 95) return "⛈️";
  return "🌤️";
}

const SERVICE_ICONS: Record<string, ReactNode> = {
  RobotOutlined: <RobotOutlined />,
  FolderOpenOutlined: <FolderOpenOutlined />,
  PartitionOutlined: <PartitionOutlined />,
  ConsoleSqlOutlined: <ConsoleSqlOutlined />,
  ToolOutlined: <ToolOutlined />,
  BookOutlined: <BookOutlined />,
  FilePdfOutlined: <FilePdfOutlined />,
  FileSearchOutlined: <FileSearchOutlined />,
  GlobalOutlined: <GlobalOutlined />,
  CodeOutlined: <CodeOutlined />,
  AppstoreOutlined: <AppstoreOutlined />,
  CloudServerOutlined: <CloudServerOutlined />,
  ScanOutlined: <ScanOutlined />,
  DatabaseOutlined: <DatabaseOutlined />,
};

const CATEGORY_ACCENT: Record<string, string> = {
  ai: tokens.colorPrimary,
  files: tokens.colorAccent,
  research: palette.brand.cyan700,
  learn: tokens.colorWarning,
  draw: palette.brand.orange700,
  dev: tokens.colorPrimary,
};

/** 首页优先展示的常用服务（按 id），其余服务自动补位 */
const PINNED = [
  "bioinfo-training",
  "drawio",
  "linux-command",
  "literature-search",
  "jbrowse",
];
const HOME_SERVICE_COUNT = 6;

/**
 * 首页快捷入口：只放**每天真会用到**的六个。
 *
 * 按“今天要干什么”排：AI 助手 → 文件 → 数据 → 生信/引物 → 工作台。
 * 六项在桌面正好排满一行，避免右侧留下空位。
 */
const QUICK_ENTRIES: Array<{
  key: string;
  label: string;
  desc: string;
  icon: ReactNode;
  path: string;
  color: string;
}> = [
  {
    key: "agent",
    label: "AI 科研助手",
    desc: "深度调研 · 知识库 · 技能",
    icon: <RobotOutlined />,
    path: "/agent",
    color: tokens.colorPrimary,
  },
  {
    key: "files",
    label: "文件与共享",
    desc: "个人空间 · 课题共享",
    icon: <FolderOpenOutlined />,
    path: "/files",
    color: tokens.colorAccent,
  },
  {
    key: "datatable",
    label: "多维表格",
    desc: "实验台账 · 样本与库存",
    icon: <DatabaseOutlined />,
    path: "/lab",
    color: palette.brand.cyan700,
  },
  {
    key: "biotools",
    label: "生信分析",
    desc: "序列 · 引物 · 实训平台",
    icon: <ExperimentOutlined />,
    path: "/bio-tools?mode=catalog",
    color: tokens.colorSuccess,
  },
  {
    key: "workbench",
    label: "个人工作台",
    desc: "今日待办 · 实验记录",
    icon: <AppstoreOutlined />,
    path: "/workbench",
    color: tokens.colorWarning,
  },
  {
    key: "primer",
    label: "引物设计",
    desc: "Primer3 · qPCR · 克隆",
    icon: <AimOutlined />,
    path: "/primer",
    color: palette.brand.violet600,
  },
];

// Keep the six original daily shortcuts. More specialized deep links are one
// explicit menu away rather than replacing the home screen with a tool wall.
const moreEntries = [
  { label: "实验与分析", children: [
    { key: "/bio-tools?mode=plasmid", label: "质粒与克隆" },
    { key: "/genome-browser", label: "基因组工作台" },
    { key: "/plot", label: "科研绘图" },
  ]},
  { label: "协作与写作", children: [
    { key: "/meetings", label: "组会汇报" },
    { key: "/literature?tab=daily", label: "每日论文" },
    { key: "/drawio", label: "流程图设计" },
    { key: "/snapotter", label: "文件工坊" },
  ]},
];
const quickPaths = new Set(QUICK_ENTRIES.map(entry => entry.path.split("?")[0]));

/* ------------------------------------------------------------ 小组件 */

/** Bing 每日图 → Hero 磨砂背景，并从图片中提取主色驱动强调色。 */
function useHeroBackdrop(): CSSProperties {
  const [vars, setVars] = useState<Record<string, string>>({});
  useEffect(() => {
    const img = new Image();
    img.decoding = "async";
    img.fetchPriority = "low";
    img.onload = () => {
      // 显式 string：下面会赋 hsl() 模板串，不能让它锁成字面量类型
      let accent: string = palette.brand.blue200;
      let scrim = 0.66;
      try {
        const size = 32;
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (ctx) {
          ctx.drawImage(img, 0, 0, size, size);
          const { data } = ctx.getImageData(0, 0, size, size);
          const hueWeight = new Array<number>(36).fill(0);
          let lum = 0;
          let n = 0;
          for (let i = 0; i < data.length; i += 4) {
            if (data[i + 3] < 128) continue;
            const r = data[i];
            const g = data[i + 1];
            const b = data[i + 2];
            lum += (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
            n += 1;
            const mx = Math.max(r, g, b);
            const d = mx - Math.min(r, g, b);
            if (d > 20 && mx > 32) {
              let h = 0;
              if (mx === r) h = ((g - b) / d + 6) % 6;
              else if (mx === g) h = (b - r) / d + 2;
              else h = (r - g) / d + 4;
              hueWeight[Math.floor(((h * 60) % 360) / 10) % 36] +=
                (d / 255) * (0.35 + (mx / 255) * 0.65);
            }
          }
          if (n > 0) {
            // 亮图需要更重的压暗层，暗图保留更多画面细节
            scrim = 0.66 + (lum / n) * 0.12;
          }
          let best = -1;
          let bestWeight = 0;
          for (let i = 0; i < hueWeight.length; i += 1) {
            if (hueWeight[i] > bestWeight) {
              bestWeight = hueWeight[i];
              best = i;
            }
          }
          if (best >= 0) {
            const hue = best * 10 + 5;
            accent = `hsl(${hue}, 90%, 74%)`;
            setVars({
              "--hero-accent": accent,
              "--hero-accent-soft": `hsla(${hue}, 90%, 70%, 0.2)`,
              "--hero-scrim": scrim.toFixed(2),
            });
            return;
          }
        }
      } catch {
        /* 取色失败时保留默认强调色，不影响背景图展示 */
      }
      setVars({ "--hero-accent": accent, "--hero-scrim": scrim.toFixed(2) });
    };
    img.src = "/api/background/daily";
    return () => {
      img.onload = null;
      img.onerror = null;
    };
  }, []);
  return vars as CSSProperties;
}

function Metric({
  label,
  value,
  suffix,
  accent,
}: {
  label: string;
  value: number | string;
  suffix?: string;
  accent: string;
}) {
  return (
    <div style={{ minWidth: 0 }}>
      <Flex align="baseline" gap={4}>
        <span
          style={{
            fontSize: 22,
            fontWeight: 700,
            lineHeight: 1.15,
            color: accent,
            fontVariantNumeric: "tabular-nums",
          }}
        >
          {value}
        </span>
        {suffix ? (
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {suffix}
          </Typography.Text>
        ) : null}
      </Flex>
      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
        {label}
      </Typography.Text>
    </div>
  );
}

function serviceDotClass(status?: string): string {
  if (status === "up") return "d509-dot d509-dot-up d509-pulse";
  if (status === "down") return "d509-dot d509-dot-down";
  return "d509-dot d509-dot-unknown";
}

function serviceHealthText(status?: string): string {
  if (status === "up") return "服务正常";
  if (status === "down") return "服务不可用";
  return "状态未知";
}

/** 首页服务卡：两行名称截断 + 分类 Tag + 状态点，悬停上浮 2px */
function ServiceTile({
  service,
  favorited,
  onToggleFavorite,
}: {
  service: ServiceItem;
  favorited: boolean;
  onToggleFavorite: (id: string) => void;
}) {
  const status = service.health?.status;
  const accent = CATEGORY_ACCENT[service.category] ?? tokens.colorPrimary;
  const dotClass = serviceDotClass(status);

  return (
    <div
      className="lab-service-card"
      style={{
        position: "relative",
        overflow: "hidden",
        borderRadius: 14,
        border: "1px solid var(--ant-color-border-secondary)",
        background: "var(--ant-color-bg-container, #fff)",
        height: "100%",
        minHeight: 104,
        cursor: "pointer",
      }}
    >
      <Link
        to={serviceTarget(service)}
        aria-label={`打开${service.name}`}
        onClick={() => {
          void api.touchRecent(service.id).catch(() => {});
        }}
        style={{
          position: "absolute",
          inset: 0,
          zIndex: 1,
          border: 0,
          background: "transparent",
          cursor: "pointer",
        }}
      />
      <span
        style={{
          position: "absolute",
          left: 0,
          top: 0,
          bottom: 0,
          width: 3,
          background: accent,
          opacity: 0.75,
          transition: "opacity 0.2s ease",
        }}
      />
      <div style={{ padding: "14px 14px 12px 17px", position: "relative", zIndex: 2, pointerEvents: "none" }}>
        <Flex gap={10} align="flex-start">
          <span
            className="d509-icon"
            style={{
              width: 34,
              height: 34,
              borderRadius: 10,
              fontSize: 16,
              background: `${accent}14`,
              color: accent,
            }}
          >
            {SERVICE_ICONS[service.icon] ?? <AppstoreOutlined />}
          </span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <Flex align="center" justify="space-between" gap={8}>
              <Typography.Text
                strong
                style={{
                  fontSize: 14.5,
                  display: "-webkit-box",
                  WebkitLineClamp: 2,
                  WebkitBoxOrient: "vertical",
                  overflow: "hidden",
                  lineHeight: 1.3,
                  minHeight: 38,
                }}
              >
                {service.name}
              </Typography.Text>
              <Tooltip title={favorited ? "取消收藏" : "收藏"}>
                <Button
                  type="text"
                  size="small"
                  style={{ position: "relative", zIndex: 3, pointerEvents: "auto" }}
                  icon={
                    favorited ? (
                      <StarFilled style={{ color: tokens.colorWarning }} />
                    ) : (
                      <StarOutlined />
                    )
                  }
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleFavorite(service.id);
                  }}
                  aria-pressed={favorited}
                  aria-label={`${favorited ? "取消收藏" : "收藏"} ${service.name}`}
                />
              </Tooltip>
            </Flex>
            <Flex gap={6} align="center" wrap style={{ marginTop: 8 }}>
              <Tag
                color="blue"
                variant="filled"
                style={{ fontSize: 11.5, margin: 0 }}
              >
                {CATEGORY_LABEL[service.category] ?? service.category}
              </Tag>
              <Tooltip title={serviceHealthText(status)}>
                <span role="img" aria-label={serviceHealthText(status)} className={dotClass} />
              </Tooltip>
            </Flex>
          </div>
        </Flex>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------ 首页 */

export default function Home() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { me, labOperationsEnabled } = useAuth();
  const [directory, setDirectory] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [q, setQ] = useState("");
  const heroVars = useHeroBackdrop();

  const {
    data: servicesData,
    isLoading,
    error,
    refetch,
  } = useQuery({
    queryKey: ["services"],
    queryFn: api.services,
    staleTime: 120_000,
    retry: false,
    placeholderData: keepPreviousData,
  });
  const health = useQuery({
    queryKey: ["services-health"],
    queryFn: api.servicesHealth,
    staleTime: 120_000,
    retry: false,
    enabled: Boolean(servicesData?.services.length),
    placeholderData: keepPreviousData,
  });
  const healthData = health.data;
  const { data: favData } = useQuery({
    queryKey: ["favorites"],
    queryFn: api.favorites,
    staleTime: 30_000,
  });
  const announcements = useQuery({
    queryKey: ["announcements"],
    queryFn: api.announcements,
    staleTime: 120_000,
    retry: false,
  });
  const annData = announcements.data;
  const poem = useQuery({
    queryKey: ["daily-saying"],
    queryFn: api.saying,
    staleTime: 60 * 60_000,
    retry: false,
  });
  const saying = poem.data;
  const work = useQuery({
    queryKey: ["workbench-summary", "home"],
    queryFn: api.workbenchSummary,
    staleTime: 60_000,
    retry: false,
  });
  const wb = work.data;
  const { data: todayWeather } = useQuery({
    queryKey: ["home-weather"],
    queryFn: () => api.weather("", 2),
    staleTime: 10 * 60_000,
    retry: false,
  });

  const term = q.trim();
  const [debounced, setDebounced] = useState("");
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(term), 250);
    return () => window.clearTimeout(timer);
  }, [term]);
  const { data: suggestData, isFetching, isError: suggestError } = useQuery({
    queryKey: ["home-suggest", debounced,labOperationsEnabled],
    queryFn: () => api.suggest(debounced, 6),
    enabled: debounced.length >= 2 && term === debounced,
    staleTime: 60_000,
    retry: false,
  });
  const searching = term !== debounced || isFetching;

  const favMutation = useMutation({
    mutationFn: ({ id, on }: { id: string; on: boolean }) =>
      on ? api.addFavorite(id) : api.removeFavorite(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["favorites"] });
    },
  });

  const services = useMemo(() => {
    const healthMap = new Map(
      (healthData?.services ?? []).map((s) => [s.id, s.health]),
    );
    return (servicesData?.services ?? []).filter(s=>labOperationsEnabled||serviceTarget(s).split("?")[0]!=="/lab-management").map((s) => ({
      ...s,
      health: healthMap.get(s.id) ?? s.health,
    }));
  }, [servicesData, healthData,labOperationsEnabled]);

  const online = services.filter((s) => s.health?.status === "up").length;
  const favorites = useMemo(() => new Set(favData?.favorites ?? []), [favData]);

  // Exclude only actual duplicate routes, not literature/Linux entries by name.
  const homeServices = useMemo(() => {
    const byId = new Map(services.filter(s => !quickPaths.has(serviceTarget(s).split("?")[0])).map(s => [s.id, s]));
    const picked: ServiceItem[] = [];
    for (const id of [...favorites, ...PINNED]) {
      const hit = byId.get(id);
      if (hit) {
        picked.push(hit);
        byId.delete(id);
      }
    }
    for (const s of byId.values()) {
      if (picked.length >= HOME_SERVICE_COUNT) break;
      picked.push(s);
    }
    return picked.slice(0, HOME_SERVICE_COUNT);
  }, [services, favorites]);

  const directoryGroups = useMemo(() => {
    if (!directory) return [];
    const groups = new Map<string, ServiceItem[]>();
    for (const s of services) {
      if (onlyFavorites && !favorites.has(s.id)) continue;
      const category = CATEGORY_LABEL[s.category] ?? "其他服务";
      const items = groups.get(category);
      if (items) items.push(s); else groups.set(category, [s]);
    }
    return [...groups.entries()];
  }, [directory, services, onlyFavorites, favorites]);

  const suggestions = (suggestData?.suggestions ?? []).filter(x=>labOperationsEnabled||x!=="实验室运营").slice(0, 6);

  const dueToday = wb?.today?.dueToday?.length ?? 0;
  const overdue = wb?.today?.overdue?.length ?? 0;
  const activeTasks = wb?.stats?.activeTasks ?? 0;
  const nextTasks = [
    ...(wb?.today?.overdue ?? []),
    ...(wb?.today?.dueToday ?? []),
  ].slice(0, 2);

  const latestAnn = annData?.announcements?.[0];
  const cur = todayWeather?.current;

  const renderSearchSuggestions = () => {
    if (q.trim().length < 2) return null;
    if (searching) {
      return (
        <Flex gap={10} align="center" style={{ marginTop: 6, minHeight: 22, overflow: "hidden" }}>
          <Typography.Text type="secondary" style={{ fontSize: 11.5 }}>检索中…</Typography.Text>
        </Flex>
      );
    }
    if (suggestions.length === 0) {
      return (
        <Flex gap={10} align="center" style={{ marginTop: 6, minHeight: 22, overflow: "hidden" }}>
          <Typography.Text type="secondary" style={{ fontSize: 11.5 }}>{suggestError ? "暂时无法获取建议，仍可按回车搜索" : "没有匹配结果"}</Typography.Text>
        </Flex>
      );
    }
    return (
      <Flex gap={10} align="center" style={{ marginTop: 6, minHeight: 22, overflow: "hidden" }}>
        {suggestions.slice(0, 4).map((item) => (
          <button
            key={item}
            type="button"
            onClick={() => navigate(`/search?q=${encodeURIComponent(item)}`)}
            style={{
              border: 0,
              background: "transparent",
              padding: 0,
              cursor: "pointer",
              fontSize: 12,
              color: "var(--hero-accent)",
              maxWidth: 160,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
              flexShrink: 0,
            }}
          >
            {item}
          </button>
        ))}
        <Typography.Link
          onClick={() => navigate(`/search?q=${encodeURIComponent(q.trim())}`)}
          style={{ fontSize: 11.5, flexShrink: 0, whiteSpace: "nowrap" }}
        >
          查看全部 <ArrowRightOutlined style={{ fontSize: 10 }} />
        </Typography.Link>
      </Flex>
    );
  };

  const renderServices = () => {
    if (error && services.length === 0) {
      return (
        <Alert
          type="error"
          showIcon
          title="服务列表加载失败"
          description={error instanceof Error ? error.message : "请稍后重试"}
          action={<Button size="small" onClick={() => void refetch()}>重试</Button>}
        />
      );
    }
    if (isLoading && services.length === 0) {
      return (
        <Row gutter={[14, 14]}>
          {Array.from({ length: HOME_SERVICE_COUNT }).map((_, i) => (
            <Col key={i} xs={24} sm={12} lg={8}>
              <Card size="small" styles={{ body: { padding: 16 } }}>
                <Skeleton active title={{ width: "52%" }} paragraph={{ rows: 1, width: ["80%", "45%"] }} />
              </Card>
            </Col>
          ))}
        </Row>
      );
    }
    if (homeServices.length === 0) {
      return <Card size="small"><Empty description="暂无可用服务" /></Card>;
    }
    return (
      <Row gutter={[14, 14]}>
        {homeServices.map((s) => (
          <Col key={s.id} xs={24} sm={12} lg={8}>
            <ServiceTile
              service={s}
              favorited={favorites.has(s.id)}
              onToggleFavorite={(id) => favMutation.mutate({ id, on: !favorites.has(id) })}
            />
          </Col>
        ))}
      </Row>
    );
  };

  return (
    <Flex vertical gap={18} className="d509-enter d509-original-home">
      {/* ---------------------------------------------- ① Hero */}
      <div className="d509-hero" style={heroVars}>
        <div className="d509-hero-bg" aria-hidden style={{ overflow: 'hidden' }}>
          <LabSpaceHeroSvg />
        </div>
        <div className="d509-hero-glow" aria-hidden />
        <Row gutter={[18, 16]} align="top">
          <Col xs={24} lg={16}>
            {latestAnn ? (
              <Popover
                trigger="click"
                placement="bottomLeft"
                title={
                  <Flex gap={6} align="center">
                    <span>{latestAnn.title}</span>
                    {latestAnn.level && latestAnn.level !== "info" ? (
                      <Tag
                        color={latestAnn.level === "warning" ? "gold" : "green"}
                        variant="filled"
                        style={{ fontSize: 11, marginInlineEnd: 0 }}
                      >
                        {latestAnn.level === "warning" ? "提醒" : "通知"}
                      </Tag>
                    ) : null}
                  </Flex>
                }
                content={
                  <div
                    style={{
                      overflowWrap: "anywhere",
                      maxWidth: "min(360px, 75vw)",
                      whiteSpace: "pre-wrap",
                      fontSize: 13,
                      lineHeight: 1.7,
                    }}
                  >
                    {latestAnn.content}
                    {latestAnn.created_at ? (
                      <div
                        style={{ marginTop: 8, fontSize: 11.5, opacity: 0.6 }}
                      >
                        {latestAnn.created_at}
                      </div>
                    ) : null}
                  </div>
                }
              >
                <button type="button" className="d509-hero-ann">
                  <NotificationOutlined className="d509-hero-ann-icon" />
                  <span className="d509-hero-ann-tag">
                    {latestAnn.level === "warning" ? "提醒" : "公告"}
                  </span>
                  <span className="d509-hero-ann-title">{latestAnn.title}</span>
                  <span className="d509-hero-ann-text">
                    {latestAnn.content}
                  </span>
                  <ArrowRightOutlined className="d509-hero-ann-arrow" />
                </button>
              </Popover>
            ) : null}

            <Flex gap={8} align="center" wrap style={{ marginBottom: 8 }}>
              <Tag
                color="blue"
                variant="filled"
                style={{ fontSize: 11.5, margin: 0 }}
              >
                D509 实验室工作台
              </Tag>
              {cur ? (
                <Tooltip
                  title={`${todayWeather?.city || "本地"} · ${cur.description} · 体感 ${cur.apparent ?? "—"}°C · 湿度 ${cur.humidity ?? "—"}%`}
                >
                  <span className="d509-hero-weather" role="status">
                    <span className="d509-hero-weather-icon" aria-hidden>
                      {weatherGlyph(cur.code)}
                    </span>
                    {cur.temperature == null ? null : (
                      <span className="d509-hero-weather-temp">
                        {Math.round(cur.temperature)}°C
                      </span>
                    )}
                    <span className="d509-hero-weather-desc">
                      {cur.description}
                    </span>
                  </span>
                </Tooltip>
              ) : null}
            </Flex>
            <Typography.Title
              level={1}
              className="d509-title"
              style={{ margin: 0, fontSize: "clamp(20px, 3.5vw, 26px)", overflowWrap: "anywhere" }}
            >
              你好
              {me?.displayName || me?.name
                ? `，${me.displayName || me.name}`
                : ""}
              ，今天想做什么？
            </Typography.Title>

            <div style={{ marginTop: 14 }}>
              <Input.Search
                size="large"
                aria-label="搜索科研功能"
                allowClear
                enterButton={
                  <span>
                    <SearchOutlined /> 搜索
                  </span>
                }
                placeholder="搜索服务、Linux 命令、植物数据库或课程资料…"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onSearch={(v) => {
                  const s = v.trim();
                  if (s) navigate(`/search?q=${encodeURIComponent(s)}`);
                }}
                style={{ width: "100%", maxWidth: 560 }}
              />
              {/* 实时建议（api.search）：固定单行，避免挤压 Hero 高度 */}
              {renderSearchSuggestions()}
            </div>
          </Col>

          <Col xs={24} lg={8}>
            <div className="d509-hero-side">
              <div>
                <Flex gap={8} align="center">
                  <Tag
                    color="blue"
                    variant="filled"
                    style={{ margin: 0, fontSize: 11 }}
                  >
                    每日诗词
                  </Tag>
                  {saying?.date ? (
                    <Typography.Text type="secondary" style={{ fontSize: 11 }}>
                      {saying.date}
                    </Typography.Text>
                  ) : null}
                </Flex>
                <Typography.Paragraph
                  style={{
                    margin: "8px 0 0",
                    fontSize: 15,
                    lineHeight: 1.75,
                    fontWeight: 500,
                  }}
                  ellipsis={{ rows: 3, tooltip: saying?.text }}
                >
                  {saying?.text ? `“${saying.text}”` : poem.isLoading ? "正在读取诗词…" : "暂时无法读取今日诗词。"}
                </Typography.Paragraph>
                {/* 诗词必须能看出作者与出处：只给一句孤零零的诗，读的人没法核对 */}
                {saying?.author || saying?.origin ? (
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    {[saying.author, saying.origin && `《${saying.origin}》`]
                      .filter(Boolean)
                      .join(" · ")}
                  </Typography.Text>
                ) : null}
              </div>

              <div className="d509-hero-side-section">
                <Flex justify="space-between" align="center">
                  <Typography.Text strong style={{ fontSize: 13 }}>
                    今日任务
                  </Typography.Text>
                  <Typography.Link
                    style={{ fontSize: 12 }}
                    onClick={() => navigate("/workbench")}
                  >
                    打开工作台 <ArrowRightOutlined style={{ fontSize: 10 }} />
                  </Typography.Link>
                </Flex>
                <Flex gap={20} align="baseline" wrap style={{ marginTop: 6 }}>
                  <span
                    style={{ fontSize: 12, color: "rgba(255, 255, 255, 0.68)" }}
                  >
                    <b
                      style={{
                        color: "var(--hero-accent)",
                        fontSize: 19,
                        marginRight: 3,
                      }}
                    >
                      {wb ? dueToday : "—"}
                    </b>
                    今日到期
                  </span>
                  <span
                    style={{ fontSize: 12, color: "rgba(255, 255, 255, 0.68)" }}
                  >
                    <b
                      style={{
                        color: overdue ? palette.brand.coral200 : palette.tint.green200,
                        fontSize: 19,
                        marginRight: 3,
                      }}
                    >
                      {wb ? overdue : "—"}
                    </b>
                    逾期
                  </span>
                  <span
                    style={{ fontSize: 12, color: "rgba(255, 255, 255, 0.68)" }}
                  >
                    <b style={{ color: "#fff", fontSize: 19, marginRight: 3 }}>
                      {wb ? activeTasks : "—"}
                    </b>
                    进行中
                  </span>
                </Flex>
                {nextTasks.length ? (
                  <Flex vertical gap={4} style={{ marginTop: 8 }}>
                    {nextTasks.map((t) => (
                      <Flex key={t.id} gap={6} align="center">
                        <ClockCircleOutlined
                          style={{ fontSize: 11, color: palette.brand.amber200 }}
                        />
                        <Link to="/workbench" style={{fontSize:12, minWidth:0, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap"}}>{t.title}</Link>
                      </Flex>
                    ))}
                  </Flex>
                ) : (
                  <Typography.Text
                    type="secondary"
                    style={{ display: "block", marginTop: 6, fontSize: 12 }}
                  >
                    {work.isError ? "暂时无法读取任务，请打开工作台查看。" : work.isLoading ? "正在读取任务…" : "今天没有到期任务，保持节奏。"}
                  </Typography.Text>
                )}
              </div>

              <div className="d509-hero-side-section">
                <Flex gap={24}>
                  <Metric
                    label="可用服务"
                    value={servicesData ? services.length : "—"}
                    suffix="个"
                    accent="var(--hero-accent)"
                  />
                  <Metric
                    label="当前在线"
                    value={services.length && services.every(s => !s.health) ? "—" : servicesData ? online : "—"}
                    suffix={`/ ${services.length}`}
                    accent={palette.tint.green200}
                  />
                </Flex>
              </div>
            </div>
          </Col>
        </Row>
      </div>

      {/* ---------------------------------------------- ② 快捷入口 */}
      <section>
        <Flex
          align="center"
          justify="space-between"
          style={{ marginBottom: 10 }}
        >
          <Typography.Text className="d509-section-title">
            快捷入口
          </Typography.Text>
          <Button type="link" size="small" aria-haspopup="dialog" onClick={() => setMoreOpen(true)}>更多入口</Button>
        </Flex>
        <div
          className="d509-stagger d509-grid d509-quick-grid"
          data-tour="quick"
        >
          {QUICK_ENTRIES.map((it) => (
            <Link
              key={it.key}
              to={it.path}
              className="d509-tile"
            >
              <span
                className="d509-icon"
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: 10,
                  fontSize: 16,
                  background: `${it.color}14`,
                  color: it.color,
                }}
              >
                {it.icon}
              </span>
              <span style={{ minWidth: 0, textAlign: "left" }}>
                <span style={{ display: "block", fontSize: 13.5, fontWeight: 600, lineHeight: 1.25 }}>
                  {it.label}
                </span>
                <Typography.Text type="secondary" style={{ fontSize: 11.5 }}>
                  {it.desc}
                </Typography.Text>
              </span>
            </Link>
          ))}
        </div>
      </section>

      {/* ---------------------------------------------- ③ 主区：常用服务 + 公告 */}
      <Row gutter={[18, 18]}>
        <Col xs={24} xl={16}>
          <section>
            <Flex
              align="center"
              justify="space-between"
              style={{ marginBottom: 10 }}
            >
              <Typography.Text className="d509-section-title">
                常用服务
              </Typography.Text>
              <Flex gap={10} align="center">
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  {servicesData ? `共 ${services.length} 个` : "—"}
                </Typography.Text>
                <Button type="link" size="small" onClick={() => setDirectory(true)}>全部服务</Button>
              </Flex>
            </Flex>

            {renderServices()}
          </section>
        </Col>

        <Col xs={24} xl={8}>
          {/* 与左侧「常用服务」使用同一套 section 标题 + 内容顶边，保证两栏对齐。 */}
          <section className="d509-sticky-panel">
            <Flex
              align="center"
              justify="space-between"
              style={{ marginBottom: 10 }}
            >
              <Typography.Text className="d509-section-title">
                公告
              </Typography.Text>
              {annData?.announcements?.length ? (
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  共 {annData.announcements.length} 条
                </Typography.Text>
              ) : null}
            </Flex>
            <Card
              size="small"
              className="d509-glass"
              styles={{ body: { padding: "12px 12px 14px" } }}
            >
              {(annData?.announcements?.length ?? 0) > 0 ? (
                <div className="d509-announcement-grid">
                  {annData!.announcements.slice(0, 6).map(a => {
                    return (
                      <div key={a.id}
                        style={{
                          border:
                            "1px solid var(--ant-color-border-secondary)",
                          borderRadius: 10,
                          padding: "10px 12px",
                          background:
                            "var(--ant-color-fill-quaternary, rgba(0,0,0,0.02))",
                        }}
                      >
                        <Flex gap={6} align="center" wrap>
                          <Typography.Text strong style={{ fontSize: 13 }}>
                            {a.title}
                          </Typography.Text>
                          {a.level && a.level !== "info" ? (
                            <Tag
                              variant="filled"
                              color={a.level === "warning" ? "gold" : "green"}
                              style={{ fontSize: 11, margin: 0 }}
                            >
                              {a.level === "warning" ? "提醒" : "通知"}
                            </Tag>
                          ) : null}
                        </Flex>
                        <Typography.Paragraph
                          type="secondary"
                          style={{
                            fontSize: 12.5,
                            margin: "6px 0 0",
                            lineHeight: 1.65,
                            whiteSpace: "pre-wrap",
                          }}
                        >
                          {a.content}
                        </Typography.Paragraph>
                      </div>
                    );
                  })}
                </div>
              ) : announcements.isError ? <Typography.Text type="secondary">公告暂不可用</Typography.Text> : announcements.isLoading ? <Skeleton active paragraph={{rows:1}}/> : (
                <Empty
                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                  description="暂无公告"
                />
              )}
            </Card>
          </section>
        </Col>
      </Row>

      <Flex
        justify="space-between"
        align="center"
        wrap
        gap={8}
        className="d509-home-foot"
      >
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          D509 实验室 · 教学与科研一体化入口
        </Typography.Text>
        <Flex gap={16} wrap>
          <Link to="/help">使用帮助</Link>
          <Typography.Link
            onClick={() => navigate("/workbench")}
            style={{ fontSize: 12.5 }}
          >
            个人工作台
          </Typography.Link>
          <Typography.Link
            onClick={() => navigate("/files")}
            style={{ fontSize: 12.5 }}
          >
            文件空间
          </Typography.Link>
        </Flex>
      </Flex>
      <Modal open={moreOpen} title="更多入口" footer={null} width={540}
        destroyOnHidden onCancel={() => setMoreOpen(false)}>
        {moreEntries.map(group => <section key={group.label}>
          <Typography.Title level={5}>{group.label}</Typography.Title>
          <div className="d509-directory-list">{group.children.map(item => <div key={item.key} className="d509-directory-item">
            <Link to={item.key} onClick={() => setMoreOpen(false)}>{item.label} <ArrowRightOutlined/></Link>
          </div>)}</div>
        </section>)}
      </Modal>
      <Modal open={directory} title="应用服务目录" footer={null} width={740}
        destroyOnHidden onCancel={() => setDirectory(false)}>
        <Flex gap={8} wrap align="center" style={{ marginBottom: 12 }}>
          <Button size="small" type={onlyFavorites ? "default" : "primary"} aria-pressed={!onlyFavorites} onClick={() => setOnlyFavorites(false)}>全部</Button>
          <Button size="small" type={onlyFavorites ? "primary" : "default"} aria-pressed={onlyFavorites} onClick={() => setOnlyFavorites(true)}>我的收藏</Button>
          <Button size="small" type="link" loading={health.isFetching} onClick={() => void health.refetch()}>刷新状态</Button>
        </Flex>
        {directoryGroups.map(([category, items]) => <section key={category}>
          <Typography.Title level={5}>{category}</Typography.Title>
          <div className="d509-directory-list">{items.map(s => <div key={s.id} className="d509-directory-item">
            <Link to={serviceTarget(s)} onClick={() => {setDirectory(false);void api.touchRecent(s.id).catch(() => {});}}>
              <span className={serviceDotClass(s.health?.status)} role="img" aria-label={serviceHealthText(s.health?.status)}/> {s.name}
            </Link>
            <Button type="text" size="small" aria-pressed={favorites.has(s.id)}
              aria-label={`${favorites.has(s.id) ? "取消收藏" : "收藏"} ${s.name}`}
              icon={favorites.has(s.id) ? <StarFilled/> : <StarOutlined/>}
              onClick={() => favMutation.mutate({id:s.id,on:!favorites.has(s.id)})}/>
          </div>)}</div>
        </section>)}
        {!directoryGroups.length && (error ? <Alert type="warning" title="服务目录暂不可用" action={<Button size="small" onClick={() => void refetch()}>重试</Button>}/> : isLoading ? <Skeleton active/> :
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={onlyFavorites ? "尚未收藏服务" : "暂无已配置服务"}/>)}
      </Modal>
    </Flex>
  );
}
