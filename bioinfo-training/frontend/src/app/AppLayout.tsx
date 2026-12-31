import { useEffect, useMemo, useState } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  App,
  Avatar,
  Badge,
  Breadcrumb,
  Button,
  Dropdown,
  Drawer,
  Segmented,
  Grid,
  Layout,
  Menu,
  Space,
  Spin,
  Tag,
  Tooltip,
  Typography,
  theme,
} from 'antd';
import type { MenuProps } from 'antd';
import {
  AuditOutlined,
  BookOutlined,
  CloudServerOutlined,
  CodeOutlined,
  ControlOutlined,
  DashboardOutlined,
  DatabaseOutlined,
  ExperimentOutlined,
  FileProtectOutlined,
  FileTextOutlined,
  HomeOutlined,
  LogoutOutlined,
  MenuFoldOutlined,
  MenuUnfoldOutlined,
  NotificationOutlined,
  SettingOutlined,
  TeamOutlined,
  ThunderboltOutlined,
  UserOutlined,
} from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { api } from '../services/api';
import { useAuth, roleLabel } from './AuthContext';
import { brandGradient, layoutTokens, useTrainingTheme } from '../theme/tokens';

const { Header, Sider, Content } = Layout;

interface NavEntry {
  key: string;
  label: string;
  icon: React.ReactNode;
  path: string;
}

interface NavGroup {
  title: string;
  entries: NavEntry[];
}

const studentNav: NavEntry[] = [
  { key: 'dashboard', label: '工作台', icon: <DashboardOutlined />, path: '/dashboard' },
  { key: 'courses', label: '课程中心', icon: <BookOutlined />, path: '/courses' },
  { key: 'labs', label: '实践实验', icon: <ExperimentOutlined />, path: '/labs' },
  { key: 'datasets', label: '数据集中心', icon: <DatabaseOutlined />, path: '/datasets' },
  { key: 'workspace', label: '我的工作区', icon: <CodeOutlined />, path: '/workspace' },
  { key: 'submissions', label: '提交中心', icon: <FileProtectOutlined />, path: '/submissions' },
  { key: 'records', label: '学习记录', icon: <FileTextOutlined />, path: '/records' },
  { key: 'profile', label: '个人中心', icon: <UserOutlined />, path: '/profile' },
];

const teacherNav: NavEntry[] = [
  { key: 'teaching-overview', label: '教学概览', icon: <DashboardOutlined />, path: '/teaching/overview' },
  { key: 'teaching-courses', label: '课程管理', icon: <BookOutlined />, path: '/teaching/courses' },
  { key: 'teaching-assignments', label: '作业管理', icon: <FileTextOutlined />, path: '/teaching/assignments' },
  { key: 'teaching-students', label: '学生管理', icon: <TeamOutlined />, path: '/teaching/students' },
  { key: 'teaching-reviews', label: '作业批阅', icon: <AuditOutlined />, path: '/teaching/reviews' },
  { key: 'teaching-datasets', label: '数据集管理', icon: <DatabaseOutlined />, path: '/teaching/datasets' },
];

const adminNav: NavEntry[] = [
  { key: 'admin-overview', label: '系统概览', icon: <ControlOutlined />, path: '/admin/overview' },
  { key: 'admin-users', label: '用户管理', icon: <TeamOutlined />, path: '/admin/users' },
  { key: 'admin-environments', label: 'Mamba 环境', icon: <CloudServerOutlined />, path: '/admin/environments' },
  { key: 'admin-terminals', label: '终端会话', icon: <ThunderboltOutlined />, path: '/admin/terminals' },
  { key: 'admin-audit', label: '审计日志', icon: <AuditOutlined />, path: '/admin/audit' },
  { key: 'admin-settings', label: '系统设置', icon: <SettingOutlined />, path: '/admin/settings' },
];

const pathTitles: Record<string, string> = {
  dashboard: '工作台',
  courses: '课程中心',
  labs: '实践实验',
  datasets: '数据集中心',
  workspace: '我的工作区',
  submissions: '提交中心',
  records: '学习记录',
  profile: '个人中心',
  teaching: '教学管理',
  admin: '系统管理',
  login: '登录',
};

export default function AppLayout() {
  const { token } = theme.useToken();
  const location = useLocation();
  const navigate = useNavigate();
  const { message } = App.useApp();
  const { user, loading, isAdmin, isReviewer, logout } = useAuth();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileNav, setMobileNav] = useState(false);
  const { mode, resolved, setMode } = useTrainingTheme();
  const screens = Grid.useBreakpoint();
  const isNarrow = !screens.md;
  const portalUrl = useMemo(
    () => `${window.location.protocol}//${window.location.hostname}/`,
    [],
  );

  // Mobile navigation is an overlay rather than permanent lost page width.
  useEffect(() => { setMobileNav(false); }, [location.pathname, isNarrow]);

  const groups = useMemo<NavGroup[]>(() => {
    const list: NavGroup[] = [];
    list.push({ title: '学习', entries: studentNav });
    // 管理员同样需要维护课程与数据集，后端 require_teacher 也放行 administrator
    if (isReviewer || isAdmin) list.push({ title: '教学', entries: teacherNav });
    if (isAdmin) list.push({ title: '运维', entries: adminNav });
    return list;
  }, [isAdmin, isReviewer]);

  const menuItems = useMemo<MenuProps['items']>(
    () =>
      groups.map((group) => ({
        type: 'group',
        label: group.title,
        children: group.entries.map((entry) => ({
          key: entry.key,
          icon: entry.icon,
          label: <Link to={entry.path}>{entry.label}</Link>,
        })),
      })),
    [groups],
  );

  const selectedKey = useMemo(() => {
    const path = location.pathname;
    for (const group of groups) {
      const hit = group.entries.find(
        (entry) => path === entry.path || (entry.path !== '/dashboard' && path.startsWith(`${entry.path}/`)),
      );
      if (hit) return hit.key;
    }
    return 'dashboard';
  }, [groups, location.pathname]);

  const breadcrumbItems = useMemo(() => {
    const segments = location.pathname.split('/').filter(Boolean);
    const items: { title: string; href?: string }[] = [{ title: '首页', href: '/dashboard' }];
    let acc = '';
    segments.forEach((seg, index) => {
      acc += `/${seg}`;
      const previous = segments[index - 1];
      const isOpaqueId = /^[0-9a-f]{8}-[0-9a-f-]{20,}$/i.test(seg);
      const known =
        pathTitles[seg] ??
        (segments[0] === 'teaching' ? segmentLabel(groupLabel(teacherNav, seg)) : segmentLabel(groupLabel(adminNav, seg))) ??
        (isOpaqueId ? (previous === 'courses' ? '课程详情' : previous === 'labs' ? '实验详情' : '详情') : undefined);
      items.push({ title: known ?? seg });
    });
    return items;
  }, [location.pathname]);

  const { data: notifications } = useQuery({
    queryKey: ['notifications'],
    queryFn: api.adminNotifications,
    enabled: isAdmin,
    refetchInterval: 60_000,
  });
  const unread = (notifications?.items ?? []).filter((n) => !n.isRead).length;

  if (loading) {
    return (
      <div style={{ display: 'grid', placeItems: 'center', minHeight: '100vh' }}>
        <Spin size="large" description="正在加载工作台…">
          <div style={{ padding: 40 }} />
        </Spin>
      </div>
    );
  }

  const userMenu: MenuProps['items'] = [
    {
      key: 'profile',
      icon: <UserOutlined />,
      label: '个人中心',
      onClick: () => navigate('/profile'),
    },
    { type: 'divider' },
    {
      key: 'logout',
      icon: <LogoutOutlined />,
      label: '退出登录',
      onClick: () => {
        void logout();
        message.success('已退出登录');
      },
    },
  ];

  return (
    <Layout style={{ minHeight: '100vh' }}>
      {!isNarrow && <Sider
        className="bio-shell-sider"
        width={layoutTokens.siderWidth}
        collapsedWidth={layoutTokens.siderCollapsedWidth}
        collapsed={collapsed}
        theme={resolved}
        style={{
          borderRight: `1px solid ${token.colorBorderSecondary}`,
          position: 'sticky',
          top: 0,
          height: '100vh',
          overflow: 'auto',
        }}
      >
        <div
          style={{
            height: layoutTokens.headerHeight,
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            padding: collapsed ? '0 18px' : '0 16px',
            borderBottom: `1px solid ${token.colorBorderSecondary}`,
            overflow: 'hidden',
          }}
        >
          <span
            aria-hidden
            style={{
              width: 32,
              height: 32,
              flexShrink: 0,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: 9,
              background: brandGradient,
              color: '#fff',
              fontSize: 17,
              boxShadow: '0 4px 12px rgba(43, 92, 230, 0.28)',
            }}
          >
            <ExperimentOutlined />
          </span>
          {!collapsed && (
            <span style={{ display: 'flex', flexDirection: 'column', lineHeight: 1.25, minWidth: 0 }}>
              <Typography.Text strong style={{ whiteSpace: 'nowrap', fontSize: 14 }}>
                D509 生信实训
              </Typography.Text>
              <Typography.Text type="secondary" style={{ whiteSpace: 'nowrap', fontSize: 11 }}>
                课程 · 实验 · 终端
              </Typography.Text>
            </span>
          )}
        </div>
        <Menu
          mode="inline"
          theme={resolved}
          items={menuItems}
          selectedKeys={[selectedKey]}
          style={{ borderInlineEnd: 'none', paddingTop: 8 }}
        />
      </Sider>}
      {isNarrow && <Drawer placement="left" title="D509 生信实训 · 导航" open={mobileNav}
        size="default" styles={{body:{padding: 8}}} onClose={() => setMobileNav(false)}>
        <Menu className="bio-mobile-menu" theme={resolved} mode="inline" items={menuItems} selectedKeys={[selectedKey]} onClick={() => setMobileNav(false)} />
      </Drawer>}

      <Layout>
        <Header
          className="bio-shell-header"
          style={{
            height: layoutTokens.headerHeight,
            padding: '0 20px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: token.colorBgContainer,
            backdropFilter: 'saturate(180%) blur(12px)',
            WebkitBackdropFilter: 'saturate(180%) blur(12px)',
            borderBottom: `1px solid ${token.colorBorderSecondary}`,
            position: 'sticky',
            top: 0,
            zIndex: 10,
          }}
        >
          <Space size={12} className="bio-header-left">
            <Button
              type="text"
              aria-label={isNarrow ? '打开导航' : collapsed ? '展开侧边栏' : '收起侧边栏'}
              icon={collapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
              onClick={() => isNarrow ? setMobileNav(true) : setCollapsed((v) => !v)}
            />
            {!isNarrow && <Breadcrumb items={breadcrumbItems.map((item) => ({ title: item.href ? <Link to={item.href}>{item.title}</Link> : item.title }))} />}
            {isNarrow && <Typography.Text strong>生信实训</Typography.Text>}
          </Space>

          <Space size={isNarrow ? 4 : 12}>
            <Segmented aria-label="实训外观" size="small" value={mode} onChange={setMode}
              options={[{label:'浅',value:'light'},{label:'深',value:'dark'},{label:'自动',value:'auto'}]}/>
            <Tooltip title="返回 D509 工作台">
              <Button
                type="text"
                aria-label="返回 D509 工作台"
                href={portalUrl}
                target="_top"
                icon={<HomeOutlined />}
              />
            </Tooltip>
            {isAdmin && (
              <Tooltip title="通知中心">
                <Badge count={unread} size="small">
                  <NotificationOutlined style={{ fontSize: 16 }} />
                </Badge>
              </Tooltip>
            )}
            <Dropdown menu={{ items: userMenu }} placement="bottomRight">
              <Space size={8} style={{ cursor: 'pointer' }} className="bio-user-menu">
                <Avatar size={28} src={user?.avatar} icon={<UserOutlined />} />
                {!isNarrow && (
                  <Typography.Text className="bio-user-name">
                    {user?.displayName || user?.username || '未登录'}
                  </Typography.Text>
                )}
                {user?.primaryRole && !isNarrow && (
                  <Tag color="blue" style={{ marginInlineEnd: 0 }}>
                    {roleLabel(user.primaryRole)}
                  </Tag>
                )}
              </Space>
            </Dropdown>
          </Space>
        </Header>

        <Content
          style={{ padding: isNarrow ? 14 : layoutTokens.contentPadding, overflowX: 'hidden' }}
          className="bio-content"
        >
          {/* key 绑定路由，进入新页面时重新触发入场动效 */}
          <div key={location.pathname} className="bio-enter">
            <Outlet />
          </div>
        </Content>
      </Layout>
    </Layout>
  );
}

function groupLabel(entries: NavEntry[], key: string): string | undefined {
  // 子路由段（overview/users/...）需匹配 teaching-*/admin-* 形式的菜单键
  return entries.find((e) => e.key === key || e.key.endsWith(`-${key}`))?.label;
}

function segmentLabel(label?: string): string | undefined {
  if (!label) return undefined;
  return label.replace(/管理|中心/g, '') || label;
}
