/**
 * 导航注册表 —— 站点导航的单一数据源
 *
 * 之前同一个页面的信息在四个地方各写一份：侧栏菜单、面包屑文案、命令面板分组、
 * 首页快捷入口。加一个页面要改四处，漏一处就出现「菜单里有、面包屑显示 /xxx」。
 *
 * 这里只描述「页面是什么」，至于长什么样交给各个消费方：
 * - 侧栏：AppLayout 按 group 渲染
 * - 面包屑：直接查 path
 * - 命令面板：每个页面都是一条可直接跳转的命令（权重高于语料命中）
 *
 * 新增页面 = 在 NAV_ITEMS 里加一条 + 在 routes/index.tsx 里加一条路由。
 */
import type { ReactNode } from 'react';
import {
  AimOutlined,
  BarChartOutlined,
  BookOutlined,
  CloudOutlined,
  CodeOutlined,
  ConsoleSqlOutlined,
  DashboardOutlined,
  DatabaseOutlined,
  CompassOutlined,
  ExperimentOutlined,
  FilePdfOutlined,
  FileTextOutlined,
  FolderOpenOutlined,
  GlobalOutlined,
  HomeOutlined,
  PartitionOutlined,
  ProfileOutlined,
  QuestionCircleOutlined,
  RobotOutlined,
  ScheduleOutlined,
  ShareAltOutlined,
  TableOutlined,
  ThunderboltOutlined,
  ToolOutlined,
  CloudServerOutlined,
} from '@ant-design/icons';

// 只保留 NAV_GROUPS 里真实存在的一级组：写死一个没有条目的组 key 会让页面
// 在侧栏里彻底消失（sidebarSections 按 NAV_GROUPS 遍历），排查时很难发现。
export type NavGroupKey = 'work' | 'files' | 'analysis' | 'tools' | 'admin';

/** 二级入口：折叠态下侧栏只显示这些图标，点击展开子菜单。 */
export interface NavSub {
  key: string;
  label: string;
  icon: ReactNode;
}

export interface NavItem {
  /** 路由路径，同时作为唯一标识 */
  path: string;
  label: string;
  /** 侧栏与命令面板共用的图标 */
  icon: ReactNode;
  group: NavGroupKey;
  /** 二级入口：同一 group 内 sub 相同的条目归到一个子菜单 */
  sub?: string;
  /** 命令面板里的补充说明 */
  hint?: string;
  /** 检索用的额外关键词（中文 + 英文，覆盖用户会打的各种叫法） */
  keywords?: string[];
  /** 仅管理员可见 */
  adminOnly?: boolean;
  /** 仅教师/管理员可见（学生看不到；直接访问路径仍会被后端 ACL 拒绝） */
  teacherOnly?: boolean;
  /** 不进命令面板（登录页之类的过场路由） */
  noCommand?: boolean;
  /** 面包屑里隐藏（比如重定向路径） */
  hideInBreadcrumb?: boolean;
  /** 已并入其他入口：保留路径用于面包屑与直达，不再出现在侧栏/命令面板 */
  hidden?: boolean;
}

export interface NavGroup {
  key: NavGroupKey;
  label: string;
  /** 侧栏中展示的位置：管理组排在最后并单独分组 */
  adminOnly?: boolean;
}

export const NAV_GROUPS: NavGroup[] = [
  { key: 'work', label: '工作区' },
  { key: 'files', label: '文件与课题' },
  { key: 'analysis', label: '分析与写作' },
  { key: 'tools', label: '科研工具' },
  { key: 'admin', label: '系统', adminOnly: true },
];

/**
 * 二级入口注册表。
 *
 * 为什么要二级：种子台账、课题资料、组会汇报、多维表格…… 科研类页面有十几个，
 * 平铺在折叠态侧栏里就是 20+ 个没字的小图标，越用越找不到东西。
 * 现在折叠态只留「工作台 / 助手 / 文件 / 文献」这几个高频入口，
 * 其余按用途收进子菜单（悬浮即展开），入口一眼能数完。
 */
export const NAV_SUBS: Record<string, NavSub> = {
  data: { key: 'data', label: '文件与数据', icon: <DatabaseOutlined /> },
  // 写作与分析：LaTeX、翻译、流程图、绘图都归这里。
  writing: { key: 'writing', label: '分析与写作', icon: <FileTextOutlined /> },
  // 文档处理独立成组，避免在「分析」「工具」两个一级组里重复出现「实用工具」。
  docTools: { key: 'docTools', label: '文档工具', icon: <FilePdfOutlined /> },
  // 生信类资源统一收口，不再让「科研工具」下出现意义不明的「文件与数据」。
  bioResources: { key: 'bioResources', label: '生信资源', icon: <ExperimentOutlined /> },
  utility: { key: 'utility', label: '实用工具', icon: <ToolOutlined /> },
  admin: { key: 'admin', label: '后台管理', icon: <CloudServerOutlined /> },
};

export const NAV_ITEMS: NavItem[] = [
  // ---------------------------------------------------------------- 工作台
  { path: '/', label: '首页', icon: <HomeOutlined />, group: 'work', hint: '站点入口与总览', keywords: ['home', 'index', '首页'] },
  {
    path: '/workbench',
    label: '个人工作台',
    icon: <DashboardOutlined />,
    group: 'work',
    hint: '待办 · 计划 · 实验记录',
    keywords: ['workbench', 'todo', '待办', '计划', '任务', 'eln', '实验记录', '实验'],
  },
  {
    path: '/latex',
    label: 'LaTeX 写作',
    icon: <FileTextOutlined />,
    group: 'analysis',
    sub: 'writing',
    hint: '选刊 · 撰写 · 编译 · 投稿',
    keywords: ['latex', 'tex', 'xelatex', 'paper', '论文', '写作', '投稿', '期刊', 'manuscript'],
  },
  {
    path: '/agent',
    label: 'Agent 个人助手',
    icon: <RobotOutlined />,
    group: 'work',
    hint: '对话 · 知识与记忆 · 能力中心',
    keywords: ['agent', 'ai', 'chat', '助手', '对话', '知识库', 'kb', 'rag',
      'agentscope', '能力中心', 'IM', '渠道', '定时', 'SOP', '工作区', 'MCP', '技能'],
  },
  {
    path: '/ssh',
    label: 'SSH 工作台',
    icon: <CodeOutlined />,
    group: 'work',
    hint: '内网 SSH/SFTP · 终端与文件目录 · 账号隔离',
    keywords: ['ssh', 'sftp', 'terminal', '服务器', '内网主机', '远程终端', '文件目录'],
  },
  {
    path: '/knowledge',
    label: '知识库',
    icon: <BookOutlined />,
    group: 'work',
    hint: '已并入 AI 助手知识库',
    keywords: ['knowledge', 'kb', 'rag', '知识库'],
    hidden: true,
  },

  // ---------------------------------------------------------------- 科研工作
  {
    path: '/files',
    label: '文件空间',
    icon: <FolderOpenOutlined />,
    group: 'files',
    hint: '个人/公共文件 · 在线预览',
    // 旧叫法「文件存储」留在关键词里：用户习惯一个月内改不过来，
    // 搜旧名也得能命中同一个页面。
    keywords: ['files', 'file', '文件', '文件空间', '文件存储', '网盘', '共享', '质粒', 'genome', '基因组'],
  },
  {
    path: '/seeds',
    label: '种子管理',
    icon: <ExperimentOutlined />,
    group: 'files',
    sub: 'data',
    hint: '种子入库 · 出库 · 存放 · 备份台账',
    keywords: ['seed', 'seeds', '种子', '种质', '入库', '出库', '库存', '台账', 'seed store'],
  },
  {
    path: '/shared',
    label: '组员共享',
    icon: <ShareAltOutlined />,
    group: 'files',
    hidden: true,
    hint: '已并入账号管理',
    keywords: ['shared', '组员', '共享文件', '共享', '组员共享', '学号', '目录'],
  },
  {
    path: '/research-hub',
    label: '科研课题',
    icon: <ProfileOutlined />,
    group: 'files',
    sub: 'data',
    hint: '共享课题 · 样本 · 数据与记录 · 成果',
    keywords: ['research hub','课题中心','LIMS','ELN','科研管理','数据溯源'],
  },
  {
    path: '/research',
    label: '课题资料',
    icon: <ProfileOutlined />,
    group: 'files',
    sub: 'data',
    hint: '个人资料目录 · 进组时间-姓名',
    keywords: ['research', '课题', '资料', '档案', '目录', '文件夹'],
  },
  {
    path: '/meetings',
    label: '组会汇报',
    icon: <ScheduleOutlined />,
    group: 'files',
    sub: 'data',
    hint: '按周归档 · 逐周授权',
    keywords: ['meeting', 'meetings', '组会', '汇报', '周报', '周目录', 'presentation'],
  },
  {
    path: '/lab-management',
    label: '实验室运营',
    icon: <ScheduleOutlined />,
    group: 'files',
    sub: 'data',
    hint: '预约 · 物资 · 经费 · 日历',
    keywords: ['lab management','仪器','预约','耗材','经费','事务','日历'],
  },
  {
    path: '/lab',
    label: '多维表格空间',
    icon: <TableOutlined />,
    group: 'files',
    sub: 'data',
    hint: '多维表格 · 数据收集 · 库存台账',
    keywords: ['lab', 'table', 'sheet', '多维表格', '表格', '数据', '库存', 'inventory', 'baserow'],
  },
  {
    path: '/databases',
    label: '数据库速查',
    icon: <DatabaseOutlined />,
    group: 'tools',
    sub: 'bioResources',
    hidden: true,
    hint: '已收口至生信资源导航入口',
    keywords: ['databases', 'plant', '数据库', '植物库'],
  },
  // 科研工具拆成三个独立页面：以前 `/tools` 用 Tabs 把三件事塞在一个路由里，
  // 收藏、分享、面包屑都只能指到 `?tool=` 参数上，谁也无法记住地址。
  {
    path: '/drawio',
    label: '流程图设计',
    icon: <PartitionOutlined />,
    group: 'analysis',
    sub: 'writing',
    hint: 'draw.io 画布 · 我的图形',
    keywords: ['drawio', 'diagram', '流程图', '绘图', 'drawings', '图形', '草稿', '我的图形'],
  },
  {
    path: '/plot',
    label: '绘图工作台',
    icon: <BarChartOutlined />,
    group: 'analysis',
    sub: 'writing',
    hint: '预设出图 · 出版级渲染',
    keywords: ['plot', 'chart', '绘图', '画图', 'seaborn', 'antv', 'gsea', 'venn', 'circos', '火山图', '热图'],
  },
  {
    path: '/primer',
    label: '引物设计',
    icon: <AimOutlined />,
    group: 'tools',
    hint: 'Primer3 Workbench · qPCR 与克隆引物设计',
    keywords: ['primer', 'primer3', '引物', '引物设计', 'qpcr', 'pcr', '克隆', 'tm', '扩增'],
  },
  {
    path: '/bio-tools',
    label: '生信工具',
    icon: <ExperimentOutlined />,
    group: 'tools',
    sub: 'bioResources',
    hint: '序列 · 克隆 · 引物 · 比对建树',
    keywords: [
      'bio', 'biotools', '生信', '序列', 'gc', 'orf', '翻译', '酶切', '质粒', '引物', 'tm',
      '比对', '进化树', 'blast', 'entrez', 'abi', 'fasta', 'genbank', 'primer', 'pcoa',
    ],
  },
  {
    path: '/genome-browser',
    label: '基因组工作台',
    icon: <CompassOutlined />,
    group: 'tools',
    sub: 'bioResources',
    hint: '参考序列 · SNP-index · 注释轨道',
    keywords: ['genome', 'jbrowse', 'snpindex', 'qtlseq', 'mutmap', 'gff3', 'bed', 'vcf', '基因组浏览器', '滑窗'],
  },
  {
    path: '/bio-nav',
    label: '生信资源导航',
    icon: <CompassOutlined />,
    group: 'tools',
    sub: 'bioResources',
    hint: 'Awesome-Bioinformatics-CN · 212+ 开源工具',
    keywords: ['awesome', 'bioinformatics', 'navigation', '生信导航', '导航', '工具库', '资源'],
  },
  {
    path: '/genomes',
    label: '公共基因组',
    icon: <ExperimentOutlined />,
    group: 'tools',
    sub: 'bioResources',
    hidden: true,
    hint: '已收口至基因组与 SNP-index 入口',
    keywords: ['genomes', 'genome', 'jbrowse', 'fasta', '基因组', '序列', 'orf', 'gc', 'rust-bio'],
  },

  {
    path: '/translate',
    label: '翻译中心',
    icon: <FilePdfOutlined />,
    group: 'analysis',
    sub: 'writing',
    hint: '论文全文 · 段落文本',
    keywords: ['translate', 'pdf', '论文', '翻译', 'pdf2zh', 'text', '段落', '摘要'],
  },
  {
    path: '/literature',
    label: '科研文献检索',
    icon: <BookOutlined />,
    group: 'analysis',
    hint: '统一检索 · 每日论文 · 引用',
    keywords: ['literature', 'pubmed', '文献', '检索', 'openalex', 'arxiv', 'crossref'],
  },


  // ------------------------------------------------------- 实用工具（子菜单）
  // 「实验工具」与「学习与小工具」合并成一个子菜单后，这里按**用途**排序：
  // 处理材料（PDF、文件工坊）→ 查资料（命令、全站搜索）→ 上手与帮助（实训、帮助中心）。
  // 侧栏子菜单按本文件的条目顺序渲染，「按用途」就落在这一段的先后上。
  {
    path: '/pdf',
    label: 'PDF 工具箱',
    icon: <FilePdfOutlined />,
    group: 'analysis',
    sub: 'docTools',
    hint: '合并 · 拆分 · 压缩 · 旋转 · 删页',
    keywords: ['pdf', '合并', '拆分', '压缩', '水印', 'stirling', '论文'],
  },
  {
    path: '/snapotter',
    label: '文件工坊',
    icon: <ThunderboltOutlined />,
    group: 'analysis',
    sub: 'docTools',
    hint: '文件与媒体处理',
    keywords: ['snapotter', 'media', '转换', '文件'],
  },
  {
    path: '/commands',
    label: 'Linux 命令速查',
    icon: <ConsoleSqlOutlined />,
    group: 'tools',
    sub: 'utility',
    hint: 'Linux 命令速查手册',
    keywords: ['command', 'linux', 'shell', '命令'],
  },
  {
    path: '/search',
    label: '统一搜索',
    icon: <GlobalOutlined />,
    group: 'work',
    hidden: true,
    hint: '已整合至顶栏 ⌘K 命令面板与首页搜索',
    keywords: ['search', '搜索'],
  },
  {
    path: '/bioinfo',
    label: '生物信息学习平台',
    icon: <CodeOutlined />,
    group: 'tools',
    sub: 'bioResources',
    hint: 'Bioinformatics (3123214) 全 8 章课程、课件与 PTY 实训',
    keywords: ['bioinfo', 'bioinformatics', '3123214', '生信', '生物信息', '学习平台', '实训', '课程', 'blast', 'psa', 'msa', 'gwas', 'rna-seq', '转录组', '系统发育', '终端', 'terminal', 'pty'],
  },
  {
    path: '/help',
    label: '帮助中心',
    icon: <QuestionCircleOutlined />,
    group: 'tools',
    sub: 'utility',
    hint: '上手 / FAQ / 诊断',
    keywords: ['help', 'faq', '帮助', '文档', '更新日志', 'release'],
  },
  {
    path: '/weather',
    label: '天气',
    icon: <CloudOutlined />,
    // 天气与工作台这种日常页面同类，不是科研资料；仍隐藏，只是归位。
    group: 'tools',
    hint: '实验室所在地区天气',
    hidden: true,
    keywords: ['weather', '天气'],
  },

  {
    path: '/start',
    label: '起始页',
    icon: <FolderOpenOutlined />,
    // 起始页是浏览器主页级别的跳转，不是科研工具；
    // 原来写在不存在的 'tools' 组里，sidebarSections 遍历不到就等于被默默隐藏。
    group: 'work',
    hint: '浏览器主页',
    hidden: true,
    keywords: ['start', 'home', '起始页'],
    noCommand: true,
  },

  // ---------------------------------------------------------------- 系统管理
  {
    path: '/admin/status',
    label: '服务状态',
    icon: <CloudServerOutlined />,
    group: 'admin',
    sub: 'admin',
    adminOnly: true,
    hint: '服务健康与容器状态',
    keywords: ['admin', 'status', 'health', '状态'],
  },
  {
    path: '/admin/users',
    label: '用户和权限',
    icon: <RobotOutlined />,
    group: 'admin',
    sub: 'admin',
    adminOnly: true,
    hint: '账号 · 角色 · 权限配置',
    keywords: ['admin', 'users', '用户', '权限'],
  },
  {
    path: '/admin/settings',
    label: '配置与日志',
    icon: <ToolOutlined />,
    group: 'admin',
    sub: 'admin',
    adminOnly: true,
    hint: '系统配置与运行日志',
    keywords: ['admin', 'settings', 'logs', '配置', '日志'],
  },
  {
    path: '/admin/backups',
    label: '备份与恢复',
    icon: <DatabaseOutlined />,
    group: 'admin',
    sub: 'admin',
    adminOnly: true,
    hint: '备份快照与恢复',
    keywords: ['admin', 'backup', 'restic', '备份', '恢复'],
  },
];

const NAV_BY_PATH = new Map(NAV_ITEMS.map((it) => [it.path, it]));

/** 子路径 → 归属路径：/admin/users 归自身 */
export function resolveNavPath(pathname: string): string {
  if (pathname === '/' || pathname === '') return '/';
  if (NAV_BY_PATH.has(pathname)) return pathname;
  if (pathname.startsWith('/admin')) {
    // /admin 本身没有页面，落到第一个管理页
    if (pathname === '/admin' || pathname === '/admin/') return '/admin/status';
    return pathname;
  }
  const hit = NAV_ITEMS.find((it) => it.path !== '/' && pathname.startsWith(`${it.path}/`));
  return hit ? hit.path : pathname;
}

export function navLabel(pathname: string): string {
  const path = resolveNavPath(pathname);
  return NAV_BY_PATH.get(path)?.label ?? path.replace(/^\//, '');
}

/** 面包屑：一段路径可能是多级（/admin/users），尽量拼出可读层级 */
export function navBreadcrumb(pathname: string): { label: string; path: string }[] {
  const path = resolveNavPath(pathname);
  const base = NAV_BY_PATH.get(path);
  const crumbs: { label: string; path: string }[] = [];
  if (base && !base.hideInBreadcrumb) crumbs.push({ label: base.label, path: base.path });
  if (path !== pathname && pathname.length > path.length) {
    // 详情页：挂一段「详情」，不猜具体名称，避免显得像 bug
    crumbs.push({ label: '详情', path: pathname });
  }
  return crumbs;
}

/**
 * 侧栏/命令面板可见的条目。
 *
 * `teacherOnly` 的页面（课题资料、组会汇报）是**教师视角的管理页**：
 * 学生看到的是自己那棵目录（在「组员共享」与个人空间里），
 * 不需要也不该看到这两个"管理全部学生"的入口。
 */
export function visibleNavItems(isAdmin: boolean, isTeacher = false, labOperationsEnabled = false): NavItem[] {
  return NAV_ITEMS.filter((it) => {
    if (it.hidden || (it.path==='/lab-management' && !labOperationsEnabled)) return false;
    if (it.adminOnly && !isAdmin) return false;
    // teacherOnly 只认教师用户组：管理员也不显示。
    // 理由：「课题资料」是教师视角的学生目录管理，管理员职责是平台运维，
    // 两者权限不应互相穿透；管理员若确实需要，由管理员另加 lab-teacher 组。
    if (it.teacherOnly && !isTeacher) return false;
    return true;
  });
}

/**
 * 侧栏结构：一级组 → （平铺页面 | 二级子菜单）。
 *
 * 折叠状态下 antd 只画一级项，所以**高频页面平铺、低频页面进子菜单**，
 * 一眼能数完入口；子菜单在折叠态悬浮展开，展开态则是正常的嵌套列表。
 */
export interface SidebarLeaf {
  /** 一级项 key（子菜单用 `sub:<subkey>`） */
  key: string;
  label: ReactNode;
  icon?: ReactNode;
}

export interface SidebarBranch extends SidebarLeaf {
  /** 有 children 就是子菜单，没有就是平铺页面 */
  children?: SidebarLeaf[];
}

export interface SidebarGroup extends SidebarLeaf {
  children: SidebarBranch[];
}

export function sidebarSections(isAdmin: boolean, isTeacher = false, labOperationsEnabled = false): SidebarGroup[] {
  const entries = visibleNavItems(isAdmin, isTeacher, labOperationsEnabled);
  const out: SidebarGroup[] = [];
  for (const group of NAV_GROUPS) {
    if (group.adminOnly && !isAdmin) continue;
    const inGroup = entries.filter((it) => it.group === group.key);
    if (!inGroup.length) continue;
    // 子菜单按 NAV_SUBS 的声明顺序排（不按页面出现顺序），平铺项在前。
    const subKeys = [...new Set(inGroup.map((it) => it.sub).filter((s): s is string => Boolean(s)))]
      .sort((a, b) => {
        const order = Object.keys(NAV_SUBS);
        return order.indexOf(a) - order.indexOf(b);
      });
    const flat = inGroup.filter((it) => !it.sub);
    const groupChildren: SidebarBranch[] = [
      ...flat.map((it) => ({ key: it.path, label: it.label, icon: it.icon })),
      ...subKeys.map((sk) => {
        const meta = NAV_SUBS[sk];
        const children = inGroup
          .filter((it) => it.sub === sk)
          .map((it) => ({ key: it.path, label: it.label, icon: it.icon }));
        return {
          // key 必须按分组唯一：sub 标签（如「实用工具」）会在多个分组里同名出现，
          // 若全局共用 `sub:${sk}`，AntD 会把它们当同一逻辑子菜单——点开一个，
          // 其他分组里的同名子菜单会同时展开（实测点一个联动开三个）。
          key: `${group.key}:sub:${sk}`,
          label: meta?.label ?? sk,
          icon: meta?.icon,
          children,
        };
      }),
    ];
    out.push({
      key: group.key,
      label: group.label,
      children: groupChildren,
    });
  }
  return out;
}

/** 侧栏子菜单 key → 其下的页面路径，用于「选中项自动展开所属子菜单」。 */
export function subKeyOfPath(pathname: string): string | undefined {
  const path = resolveNavPath(pathname);
  const item = NAV_BY_PATH.get(path);
  // 与 sidebarSections 的子菜单 key 同构（分组前缀），选中页自动展开所属子菜单。
  return item?.sub && item?.group ? `${item.group}:sub:${item.sub}` : undefined;
}

/** 命令面板用的子集：管理员页面与过场路由都不进面板 */
export function commandableNavItems(isAdmin: boolean, isTeacher = false, labOperationsEnabled = false): NavItem[] {
  return visibleNavItems(isAdmin, isTeacher, labOperationsEnabled).filter((it) => !it.noCommand);
}

/** 命令面板用的关键词命中打分（0 表示不命中） */
export function matchNav(item: NavItem, q: string): number {
  const needle = q.trim().toLowerCase();
  if (!needle) return 0;
  const label = item.label.toLowerCase();
  if (label === needle) return 100;
  if (label.startsWith(needle)) return 80;
  if (label.includes(needle)) return 60;
  if (item.path.toLowerCase().includes(needle)) return 45;
  if ((item.keywords ?? []).some((k) => k.toLowerCase().includes(needle))) return 35;
  if ((item.hint ?? '').toLowerCase().includes(needle)) return 20;
  return 0;
}
