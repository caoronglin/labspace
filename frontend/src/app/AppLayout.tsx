import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, Navigate, useLocation, useNavigate, type Location } from 'react-router-dom';
import {
  BellOutlined,
  CloudServerOutlined,
  CompassOutlined,
  HomeOutlined,
  LogoutOutlined,
  MenuFoldOutlined,
  MenuUnfoldOutlined,
  QuestionCircleOutlined,
  RobotOutlined,
  SearchOutlined,
  SettingOutlined,
  ThunderboltOutlined,
  UserOutlined,
} from '@ant-design/icons';
import { Avatar, Breadcrumb, Button, Descriptions, Drawer, Flex, Grid, Layout, Menu, Modal, Popover, Space, Spin, Tag, Tooltip, Typography } from 'antd';
import { api, loginUrl } from '../services/api';
import { useAuth } from './AuthContext';
import { useThemeMode } from '../theme/ThemeContext';
import { LabSpaceBrandIcon } from '../components/BrandIcons';
import { navBreadcrumb, resolveNavPath, sidebarSections, subKeyOfPath } from './navigation';
import CommandPalette from '../components/CommandPalette';
import LabMessagePopover from '../components/LabMessagePopover';
import HelpOnboarding from '../components/HelpOnboarding';
import OnboardingTour from '../components/OnboardingTour';
import { requestTour } from '../components/onboardingState';
import GlobalAgentDrawer from '../components/GlobalAgentDrawer';
import { openGlobalAgentCopilot } from '../utils/agentPageContext';
import ForcePasswordChange from '../components/ForcePasswordChange';
import {useWorkspacePanels,WorkspacePanels,WorkspaceTabBar} from './WorkspacePanels';


const { Header, Sider, Content } = Layout;
const { Text } = Typography;


const AppearanceDialog=lazy(()=>import('../components/AppearanceDialog'));

export default function AppLayout({renderPage,loadingPage}:{renderPage:(location:Location)=>ReactNode;loadingPage:ReactNode}) {
  // Desktop labels are visible by default. No hover-triggered whole-menu remount.
  const [collapsed, setCollapsed] = useState(()=>window.innerWidth<1200);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [cmdkOpen, setCmdkOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [appearanceOpen,setAppearanceOpen]=useState(false);
  const [accountOpen,setAccountOpen]=useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const workspace=useWorkspacePanels();
  const scrollByWorkspace=useRef(new Map<string,number>());
  const mainScroll=useRef<string>('');
  useLayoutEffect(()=>{
    mainScroll.current=workspace.activeKey;
    const el=document.getElementById('d509-main');
    if(el)el.scrollTop=scrollByWorkspace.current.get(workspace.activeKey)??0;
  },[workspace.activeKey]);
  const { me, isAdmin, isTeacher, labOperationsEnabled, loading, mustChangePassword, refetch: refetchMe } = useAuth();
  const { resolved, setMode } = useThemeMode();
  const screens = Grid.useBreakpoint();
  const isMobile = !screens.lg;
  /** 实际呈现形态：桌面折叠且未悬浮时收起；移动端 Drawer 始终按展开菜单处理。 */
  const siderCollapsed = !isMobile && collapsed;
  /** 折叠态悬浮展开：使用 vertical 弹层，子菜单 hover 即可打开。 */
  const siderFlyout = siderCollapsed;

  // 全局 ⌘K / Ctrl+K 唤起命令面板；首页按钮通过事件触发
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdkOpen(true);
      }
    };
    const onEvent = () => setCmdkOpen(true);
    window.addEventListener('keydown', onKey);
    window.addEventListener('d509:cmdk', onEvent);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('d509:cmdk', onEvent);
    };
  }, []);

  // 移动端子菜单跳转后统一关闭抽屉；不能只依赖 Menu.onClick，
  // 链接点击在部分 AntD 嵌套场景下不会冒泡到 Menu。
  useEffect(() => {
    if (isMobile) setMobileOpen(false);
  }, [isMobile, location.pathname]);

  const menuItems = useMemo(() => {
    // 侧栏直接由 navigation.tsx 注册表生成，避免菜单、面包屑、命令面板各写一份。
    // 高频页面平铺，低频页面进子菜单：折叠态只留十几个入口，一眼能数完。
    return sidebarSections(isAdmin, isTeacher, labOperationsEnabled).map((group) => ({
      key: group.key,
      type: 'group' as const,
      label: group.label,
      children: (group.children ?? []).map((entry) =>
        entry.children
          ? {
              key: entry.key,
              icon: entry.icon,
              label: entry.label,
              children: entry.children.map((child) => ({
                key: child.key,
                icon: child.icon,
                label: (
                  <Link to={child.key} onClick={(event)=>{if(!event.metaKey&&!event.ctrlKey&&!event.shiftKey&&!event.altKey){event.preventDefault();workspace.open(child.key);if(isMobile)setMobileOpen(false)}}}>
                    {child.label}
                  </Link>
                ),
              })),
            }
          : {
              key: entry.key,
              icon: entry.icon,
              label: (
                <Link to={entry.key} onClick={(event)=>{if(!event.metaKey&&!event.ctrlKey&&!event.shiftKey&&!event.altKey){event.preventDefault();workspace.open(entry.key);if(isMobile)setMobileOpen(false)}}}>
                  {entry.label}
                </Link>
              ),
            },
      ),
    }));
  }, [isAdmin, isTeacher, labOperationsEnabled, isMobile,workspace.open]);

  // 高亮项由导航注册表派生：手工映射一份会与注册表漂移（曾经把
  // /docparse 指向 /agent、/drawings 指向 /tools，结果进页面高亮的是别的菜单项）。
  const selectedKey = useMemo(() => resolveNavPath(location.pathname), [location.pathname]);

  // 子菜单默认收起；当前页在某个子菜单里时自动展开它，
  // 否则「课题资料」这种藏得深的页面在侧栏里看不到自己被选中了。
  const [openKeys, setOpenKeys] = useState<string[]>([]);
  const [popupKeys,setPopupKeys]=useState<string[]>([]);
  useEffect(() => {
    const sub = subKeyOfPath(location.pathname);
    if (!sub) return;
    setOpenKeys([sub]);
  }, [location.pathname]);

  // 面包屑同样取自注册表；多级路径（/admin/users）拼出可读层级。
  const breadcrumbItems = useMemo(
    () => [
      { title: <Link to="/">D509 工作台</Link> },
      ...navBreadcrumb(location.pathname).map((c) =>
        c.path === location.pathname ? { title: c.label } : { title: <Link to={c.path}>{c.label}</Link> },
      ),
    ],
    [location.pathname],
  );

  const userMenu = {
    items: [
      ...(isMobile
        ? [
            { key: 'agent-page', icon: <RobotOutlined />, label: '让 Agent 分析当前页' },
            { key: 'cmdk', icon: <ThunderboltOutlined />, label: '命令面板' },
            { key: 'start', icon: <HomeOutlined />, label: '起始页' },
            { type: 'divider' as const },
          ]
        : []),
      { key: 'profile', icon: <UserOutlined />, label: '个人资料' },
      { key:'appearance',icon:<SettingOutlined/>,label:'外观与字体' },
      {
        key: 'theme',
        icon: <CloudServerOutlined />,
        label: resolved === 'dark' ? '切换浅色主题' : '切换深色主题',
      },
      { key: 'help', icon: <QuestionCircleOutlined />, label: <Link to="/help">帮助中心</Link> },
      // 引导的「重看」入口：移动端顶栏按钮被隐藏，头像菜单是唯一稳定入口
      { key: 'tour', icon: <CompassOutlined />, label: '新手引导' },
      ...(isAdmin
        ? [{ key: 'settings', icon: <SettingOutlined />, label: <Link to="/admin/settings">系统设置</Link> }]
        : []),
      { type: 'divider' as const },
      { key: 'logout', icon: <LogoutOutlined />, label: '退出登录' },
    ],
    onClick: async ({ key }: { key: string }) => {
      setAccountOpen(false);
      if (key === 'profile') setProfileOpen(true);
      if (key === 'appearance') setAppearanceOpen(true);
      if (key === 'tour') requestTour();
      if (key === 'agent-page') {
        openGlobalAgentCopilot();
      }
      if (key === 'cmdk') setCmdkOpen(true);
      if (key === 'start') navigate('/start');
      if (key === 'help') navigate('/help');
      if (key === 'theme') setMode(resolved === 'dark' ? 'light' : 'dark');
      if (key === 'logout') {
        // Casdoor 已下线：登出只清理门户会话，不再信任服务端返回的外部 URL。
        // POST 成功回本地登录页；若 CSRF/网络异常，走兼容 GET 清 Cookie 后回登录页。
        let target = '/login';
        try {
          await api.logout();
        } catch {
          target = '/api/auth/logout-redirect';
        }
        window.location.replace(target);
      }
    },
  };



  if (loading) {
    return (
      <Flex align="center" justify="center" style={{ minHeight: '60vh' }}>
        <Spin size="large" />
      </Flex>
    );
  }
  if (!me?.authenticated) {
    return <Navigate to="/login" replace />;
  }

  const menu = (
    <div style={{ padding: '10px 8px 4px' }}>
      <Menu
        mode="inline"
        className="d509-navigation-menu"
        classNames={{popup:{root:'d509-navigation-flyout'},subMenu:{list:'d509-navigation-sublist'}}}
        inlineCollapsed={siderCollapsed}
        triggerSubMenuAction={siderFlyout ? 'hover' : 'click'}
        theme={resolved === 'dark' ? 'dark' : 'light'}
        selectedKeys={[selectedKey]}
        items={menuItems}
        style={{ borderInlineEnd: 'none' }}
        // 必须始终「受控」：之前传 siderCollapsed ? undefined : openKeys，
        // 折叠↔悬浮展开之间在「非受控/受控」来回切换，AntD 会在切到
        // undefined 时丢掉内部展开状态——用户展开子菜单、鼠标离开再回来，
        // 子菜单就莫名其妙全收起了。传空数组而非 undefined 即可始终受控，
        // 折叠态没有可见子菜单（inlineCollapsed 自动转成悬浮弹层），
        // openKeys 的值不会造成视觉异常，回来时状态还在。
        openKeys={siderCollapsed ? popupKeys : openKeys}
        // 桌面折叠态的子菜单弹层挂到侧栏外壳内：鼠标从图标移到弹层时
        // 不会触发外壳 mouseleave 并把 Sider 重新折叠，子弹菜单才点得进去。
        getPopupContainer={(node) =>
          siderCollapsed?document.body:(node.closest('.d509-sider-shell') as HTMLElement | null) ?? document.body
        }
        onOpenChange={(keys) => {
          // 折叠态（鼠标必在侧栏外，用户不可能在点子菜单）期间，AntD 在
          // inline ↔ vertical 模式切换时会回灌空数组甚至部分 key 的快照——
          // 都不是用户意图。一律忽略，openKeys 只信展开态下的真实操作。
          if (siderCollapsed){setPopupKeys(keys as string[]);return}
          setOpenKeys((keys as string[]).slice(-1));
        }}
        onClick={() => isMobile && setMobileOpen(false)}
      />
    </div>
  );

  const mobileSider = (
    <Sider theme={resolved === 'dark' ? 'dark' : 'light'} width={232} collapsed={false} trigger={null} style={{ height: '100%', overflow: 'auto' }}>
      {menu}
    </Sider>
  );

  // 折叠时侧栏外壳只占 68px；悬浮展开的侧栏绝对定位覆盖在内容上，避免页面跳动
  const desktopSider = (
    <div
      className="d509-sider-shell"
      data-tour="sider"
      style={{ width: collapsed ? 68 : 232, flex: `0 0 ${collapsed ? 68 : 232}px` }}
    >
      <Sider
        theme={resolved === 'dark' ? 'dark' : 'light'}
        width={232}
        collapsedWidth={68}
        collapsed={siderCollapsed}
        trigger={null}
        style={{
          borderRight: '1px solid var(--ant-color-border-secondary, #eef0f4)',
          position: 'absolute',
          insetInlineStart: 0,
          top: 0,
          height: '100%',
          overflow: 'auto',
          // 低于 header(20)：悬浮展开时阴影不再染脏 header 底带；
          // 高于内容区（无定位/低 z-index），浮层仍能盖住页面内容。
          zIndex: 15,
          boxShadow:'none',
        }}
      >
        {menu}
      </Sider>
    </div>
  );

  return (
    <Layout className="d509-app-shell">
      {/* 键盘用户可直接跳过 30+ 项导航 */}
      <a className="d509-skip-link" href="#d509-main">
        跳到主要内容
      </a>
      <Header
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 12,
          background: 'color-mix(in srgb, var(--d509-surface) 88%, transparent)',
          backdropFilter: 'blur(12px) saturate(1.25)',
          borderBottom: '1px solid var(--ant-color-border-secondary, #eef0f4)',
          position: 'sticky',
          top: 0,
          zIndex: 20,
          paddingInline: 16,
        }}
      >
        {isMobile ? (
          <Button
            type="text"
            icon={<MenuUnfoldOutlined />}
            aria-label="打开导航菜单"
            onClick={() => setMobileOpen(true)}
          />
        ) : (
          <Button
            type="text"
            icon={collapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
            aria-label={collapsed ? '展开侧栏' : '折叠侧栏'}
            onClick={() => setCollapsed(!collapsed)}
          />
        )}

        {/* 页头只保留品牌图形：文字块（工作台名 + 副标题）在宽屏占用三段高度，
            使左侧导航与搜索框基线上下错位；页面标题已由 Breadcrumb 承担。 */}
        <Link to="/" className="d509-brand" aria-label="D509 工作台首页">
          <LabSpaceBrandIcon size={32} className="d509-logo" />
        </Link>

        {!isMobile && (
          <Breadcrumb items={breadcrumbItems} style={{ marginInlineStart: 8, minWidth: 180 }} />
        )}

        <div style={{ flex: 1, display: 'flex', justifyContent: 'center' }}>
          {!isMobile && (
            <Button
              type="default"
              data-tour="cmdk"
              onClick={() => setCmdkOpen(true)}
              style={{
                width: '100%',
                maxWidth: 420,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                color: 'var(--ant-color-text-tertiary)',
                background: 'var(--ant-color-fill-quaternary)',
                borderColor: 'var(--ant-color-border-secondary)',
                borderRadius: 10,
                height: 36,
                paddingInline: 12,
              }}
            >
              <Space size={8}>
                <SearchOutlined />
                <span style={{ fontSize: 13 }}>直达功能、文件、命令或文献…</span>
              </Space>
              <Tag style={{ margin: 0, fontSize: 11, lineHeight: '18px' }}>⌘K</Tag>
            </Button>
          )}
        </div>

        <Space size={6}>
          {location.pathname !== '/agent' && (
            <Tooltip title="打开全站 AI 助手（⌘J / Ctrl+J），结合当前页面与选中内容直接提问">
              <Button
                type="text"
                icon={<RobotOutlined />}
                aria-label="打开全站 AI 助手"
                onClick={() => openGlobalAgentCopilot()}
              >
                {!isMobile ? 'AI 助手' : null}
              </Button>
            </Tooltip>
          )}
          <Popover
            content={<LabMessagePopover />}
            trigger="click"
            placement="bottomRight"
            arrow={false}
          >
            <Tooltip title="公告与通知">
              <Button type="text" icon={<BellOutlined />} aria-label="公告" />
            </Tooltip>
          </Popover>
          {me?.authenticated ? (
            <Button type="text" aria-label="账户菜单" aria-haspopup="dialog" aria-expanded={accountOpen} onClick={()=>setAccountOpen(true)} style={{height:40,paddingInline:4,maxWidth:isMobile?48:180}}>
              <Space size={6}>
                <Avatar size={30} icon={<UserOutlined />} style={{ background: 'var(--d509-brand)' }} />
                {!isMobile && (
                  <Text strong ellipsis style={{ fontSize: 13,maxWidth:115 }}>
                    {me.name || me.email}
                  </Text>
                )}
              </Space>
            </Button>
          ) : (
            <Button type="primary" href={loginUrl}>
              登录
            </Button>
          )}
        </Space>
      </Header>

      <Layout className="d509-app-body">
        {isMobile ? (
          <Drawer
            open={mobileOpen}
            onClose={() => setMobileOpen(false)}
            placement="left"
            size={240}
            styles={{ body: { padding: 0 } }}
          >
            <div
              onClickCapture={(event) => {
                if ((event.target as HTMLElement).closest('a')) setMobileOpen(false);
              }}
            >
              {mobileSider}
            </div>
          </Drawer>
        ) : (
          desktopSider
        )}

        <Layout className="d509-workspace-column">
          <WorkspaceTabBar workspace={workspace} onNew={()=>setCmdkOpen(true)}/>
          <Content id="d509-main" onScroll={event=>{scrollByWorkspace.current.set(mainScroll.current,event.currentTarget.scrollTop)}} style={{ padding: isMobile ? 12 : 20, overflow: 'auto' }}>
            <WorkspacePanels key={me.id||me.email} workspace={workspace} renderPage={renderPage} fallback={loadingPage}/>
          </Content>
        </Layout>
      </Layout>

      {/* 初始口令未改：全站不可关闭的改密框（服务端同时用 428 挡住其它接口） */}
      <ForcePasswordChange mustChange={mustChangePassword} onChanged={refetchMe} />

      {accountOpen&&<Drawer title="账户菜单" open onClose={()=>setAccountOpen(false)} size={isMobile?'100%':320} styles={{body:{padding:8}}}>
        <Menu mode="inline" selectable={false} items={userMenu.items} onClick={userMenu.onClick} style={{borderInlineEnd:0}}/>
      </Drawer>}
      {appearanceOpen&&<Suspense fallback={null}><AppearanceDialog key={me?.id||me?.email} open={appearanceOpen} onClose={()=>setAppearanceOpen(false)}/></Suspense>}
      <Modal
        open={profileOpen}
        onCancel={() => setProfileOpen(false)}
        onOk={() => setProfileOpen(false)}
        okText="关闭"
        cancelButtonProps={{ style: { display: 'none' }} }
        title="个人资料"
      >
        <Descriptions column={1} size="small" style={{ marginTop: 12 }}>
          <Descriptions.Item label="姓名">{me?.name || '—'}</Descriptions.Item>
          <Descriptions.Item label="邮箱">{me?.email || '—'}</Descriptions.Item>
          <Descriptions.Item label="账号标识">{me?.id || '—'}</Descriptions.Item>
          <Descriptions.Item label="身份">
            <Space size={4} wrap>
              {me?.isAdmin ? <Tag color="purple">管理员</Tag> : null}
              {!me?.isAdmin && me?.isTeacher ? <Tag color="blue">教师</Tag> : null}
              {!me?.isAdmin && !me?.isTeacher ? <Tag>学生</Tag> : null}
            </Space>
          </Descriptions.Item>
          <Descriptions.Item label="角色">
            <Space size={4} wrap>
              {(me?.roles ?? []).length
                ? (me?.roles ?? []).map((r) => <Tag key={r}>{r}</Tag>)
                : '—'}
            </Space>
          </Descriptions.Item>
        </Descriptions>
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          支持自助修改登录密码（个人设置 / 强制改密入口）；角色权限组与存储配额如需调整请联系平台管理员。
        </Typography.Text>
      </Modal>

      <CommandPalette open={cmdkOpen} onClose={() => setCmdkOpen(false)} />
      <GlobalAgentDrawer />
      {/* 强制改密期间不再弹新手引导：两个弹窗叠在一起只会挡住改密框 */}
      {mustChangePassword ? null : <HelpOnboarding />}
      {mustChangePassword ? null : <OnboardingTour />}
    </Layout>
  );
}
