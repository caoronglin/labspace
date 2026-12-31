/**
 * 生信导航中心（集成 LabSpace 原生科研工作台 + Awesome-Bioinformatics-CN 精选开源目录）
 */

import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  App,
  Badge,
  Button,
  Card,
  Col,
  Empty,
  Flex,
  Input,
  Row,
  Space,
  Switch,
  Tag,
  Typography,
} from 'antd';
import {
  CopyOutlined,
  DownOutlined,
  ExportOutlined,
  RobotOutlined,
  SearchOutlined,
  StarFilled,
  UpOutlined,
} from '@ant-design/icons';
import { DatabaseOutlined } from '@ant-design/icons';
import PageShell from '../components/PageShell';
import { palette } from '../theme/palette';
import {
  AgentAssistantIcon,
  BioNavIcon,
  BioToolsIcon,
  GenomeBrowserIcon,
  GenomesIcon,
  PlotStudioIcon,
} from '../components/BrandIcons';
import { GenomeBrowserCoverSvg } from '../components/ThemeIllustrations';
import {
  AWESOME_BIOINFO_CATEGORIES,
  AWESOME_BIOINFO_SOURCE,
  type BioNavItem,
} from '../data/awesomeBioinfoCn';

const { Paragraph, Text } = Typography;

const PLATFORM_NATIVE_MODULES = [
  {
    title: '基因组与 SNP-index 浏览器',
    path: '/genome-browser',
    desc: '原生重写融合 SNPindexViewer（MutMap/QTL-seq 实时滑窗）与 JBrowse 2 线性多轨道 GFF3/BED/VCF 视图。',
    tag: 'NEW · 原生引擎',
    Icon: GenomeBrowserIcon,
  },
  {
    title: '生信工具箱（TBtools / BioXMD）',
    path: '/bio-tools',
    desc: '序列统计、FASTA 批处理、ORF/引物设计、双序列比对、蛋白结构分析与多组学联动。',
    tag: '核心工作台',
    Icon: BioToolsIcon,
  },
  {
    title: '科研绘图 PlotStudio',
    path: '/plot',
    desc: '出版级图表渲染、火山图/热图/滑窗曲线一键联动与矢量图导出。',
    tag: '可视化',
    Icon: PlotStudioIcon,
  },
  {
    title: '公共基因组库',
    path: '/genomes',
    desc: '参考基因组索引管理、快速检索与生信分析一键跳转。',
    tag: '数据资产',
    Icon: GenomesIcon,
  },
  {
    title: '生物信息学习平台',
    path: '/bioinfo',
    desc: '内置《Bioinformatics (3123214)》全 8 章 746 页原版课件、随堂自测、算法演算与 PTY 实训终端。',
    tag: '8 章全套课程',
    Icon: BioNavIcon,
  },
  {
    title: 'AI 科研个人助手',
    path: '/agent',
    desc: '内置 5 项科研工作流预设，支持生信命令排错、候选基因解读与实验笔记导出。',
    tag: 'AgentScope',
    Icon: AgentAssistantIcon,
  },
];

export default function BioNav() {
  const navigate = useNavigate();
  const { message } = App.useApp();
  const [activeCat, setActiveCat] = useState<string>('all');
  const [keyword, setKeyword] = useState('');
  const [onlyRecommended, setOnlyRecommended] = useState(false);
  // 窄屏默认只展开第一类，其余收成目录；搜索/筛选时全部展开。
  const isNarrow = useMemo(
    () => typeof window !== 'undefined' && window.matchMedia('(max-width: 767px)').matches,
    [],
  );
  const [collapsedCats, setCollapsedCats] = useState<Set<string>>(
    () => new Set(isNarrow ? AWESOME_BIOINFO_CATEGORIES.slice(1).map((c) => c.id) : []),
  );
  const hasFilter = activeCat !== 'all' || Boolean(keyword.trim()) || onlyRecommended;
  const toggleCategory = (id: string) => {
    setCollapsedCats((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const totalCount = useMemo(
    () => AWESOME_BIOINFO_CATEGORIES.reduce((acc, c) => acc + c.items.length, 0),
    [],
  );

  const filteredSections = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    return AWESOME_BIOINFO_CATEGORIES.filter((c) => activeCat === 'all' || c.id === activeCat)
      .map((cat) => ({
        ...cat,
        items: cat.items.filter((it) => {
          if (onlyRecommended && !it.recommended) return false;
          if (!q) return true;
          const hay = `${it.name} ${it.description} ${it.subCategory} ${cat.title}`.toLowerCase();
          return hay.includes(q);
        }),
      }))
      .filter((cat) => cat.items.length > 0);
  }, [activeCat, keyword, onlyRecommended]);

  const matchedCount = useMemo(
    () => filteredSections.reduce((acc, c) => acc + c.items.length, 0),
    [filteredSections],
  );

  const copyLink = async (item: BioNavItem) => {
    try {
      await navigator.clipboard.writeText(item.url);
      message.success(`已复制 ${item.name} 链接`);
    } catch {
      message.info(item.url);
    }
  };

  const askAgentAboutTool = (item: BioNavItem) => {
    try {
      sessionStorage.setItem(
        'd509_agent_handoff',
        JSON.stringify({
          prompt: `请介绍一下生信工具 ${item.name}（${item.url}）的核心用途、典型命令行用法与注意事项：${item.description}`,
          source: '/bio-nav',
        }),
      );
    } catch {
      // ignore
    }
    navigate('/agent');
  };

  return (
    <PageShell
      title="生信资源导航"
        extra={
          <Space wrap>
            <Button icon={<DatabaseOutlined />} onClick={() => navigate('/databases')}>
              生物数据库速查
            </Button>
            <Button
              icon={<ExportOutlined />}
              href={AWESOME_BIOINFO_SOURCE}
              target="_blank"
              rel="noopener noreferrer"
            >
              Awesome-Bioinformatics-CN 源仓库
            </Button>
          </Space>
        }
    >

      {/* 顶部视觉导览卡 */}
      <Card
        size="small"
        style={{ marginBottom: 16, overflow: 'hidden' }}
        styles={{ body: { padding: 0 } }}
      >
        <Row align="middle">
          <Col xs={24} md={15} style={{ padding: '18px 22px' }}>
            <Space size={10} align="center" style={{ marginBottom: 8 }}>
              <BioNavIcon size={32} />
              <Text strong style={{ fontSize: 16 }}>D509 植物基因组与生信一站式导航</Text>
              <Tag color="blue">212 项开源工具</Tag>
            </Space>
            <Paragraph type="secondary" style={{ marginBottom: 12, fontSize: 13 }}>
              无缝衔接原生重写的 SNP-index / JBrowse 线性浏览器、TBtools / BioXMD 工具箱与 Awesome-Bioinformatics-CN 精选开源生态。
            </Paragraph>
            <Space wrap>
              <Button type="primary" size="small" onClick={() => navigate('/genome-browser')}>
                进入基因组与 SNP-index 浏览器
              </Button>
              <Button size="small" onClick={() => navigate('/bio-tools')}>
                打开生信工具箱
              </Button>
            </Space>
          </Col>
          <Col xs={0} md={9}>
            <div style={{ padding: 12 }}>
              <GenomeBrowserCoverSvg height={152} />
            </div>
          </Col>
        </Row>
      </Card>

      {/* 第一区：本平台原生生信工作台快捷入口 */}
      <Card size="small" title="本平台原生生信工作台" style={{ marginBottom: 16 }}>
        <Row gutter={[12, 12]}>
          {PLATFORM_NATIVE_MODULES.map((m) => (
            <Col xs={24} sm={12} lg={8} key={m.path}>
              <Card
                size="small"
                hoverable
                onClick={() => navigate(m.path)}
                style={{ height: '100%' }}
              >
                <Flex justify="space-between" align="center" gap={8} style={{ marginBottom: 6 }}>
                  <Flex align="center" gap={8} style={{ minWidth: 0, flex: 1, overflow: 'hidden' }}>
                    <m.Icon size={28} />
                    <Text strong ellipsis style={{ minWidth: 0 }}>{m.title}</Text>
                  </Flex>
                  <Tag color={m.path === '/genome-browser' ? 'blue' : 'default'} style={{ flexShrink: 0, marginInlineEnd: 0 }}>{m.tag}</Tag>
                </Flex>
                <Paragraph type="secondary" ellipsis={{ rows: 2 }} style={{ marginBottom: 0, fontSize: 13 }}>
                  {m.desc}
                </Paragraph>
              </Card>
            </Col>
          ))}
        </Row>
      </Card>

      {/* 第二区：Awesome-Bioinformatics-CN 检索与分类目录 */}
      <Card size="small" style={{ marginBottom: 16 }}>
        <Flex wrap gap={12} justify="space-between" align="center">
          <Input
            allowClear
            style={{ maxWidth: 360 }}
            prefix={<SearchOutlined />}
            placeholder="搜索工具名、中文简介或子分类（如 fastp、GATK、Circos、RNA-seq）"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
          />
          <Space wrap size={12}>
            <Space size={6}>
              <StarFilled style={{ color: palette.brand.amber500 }} />
              <Text>仅看精选推荐</Text>
              <Switch size="small" checked={onlyRecommended} onChange={setOnlyRecommended} aria-label="仅看精选推荐" />
            </Space>
            <Badge count={matchedCount} overflowCount={999} color={palette.brand.antBlue} />
          </Space>
        </Flex>
        <Flex wrap gap={8} style={{ marginTop: 12 }}>
          <Button
            size="small"
            type={activeCat === 'all' ? 'primary' : 'default'}
            onClick={() => setActiveCat('all')}
          >
            全部 ({totalCount})
          </Button>
          {AWESOME_BIOINFO_CATEGORIES.map((c) => (
            <Button
              key={c.id}
              size="small"
              type={activeCat === c.id ? 'primary' : 'default'}
              onClick={() => setActiveCat(c.id)}
            >
              {c.title} ({c.items.length})
            </Button>
          ))}
        </Flex>
      </Card>

      {filteredSections.length === 0 ? (
        <Card size="small">
          <Empty description="未匹配到相关生信工具，可尝试清空关键词或关闭仅看精选" />
        </Card>
      ) : (
        <Flex vertical gap={16}>
          {filteredSections.map((cat) => {
            const collapsed = isNarrow && !hasFilter && collapsedCats.has(cat.id);
            return (
            <Card
              key={cat.id}
              size="small"
              title={
                <Space>
                  <h2 className="bio-nav-category-title">{cat.title}</h2>
                  <Tag>{cat.items.length}</Tag>
                </Space>
              }
              extra={
                isNarrow ? (
                  <Button
                    size="small"
                    type="text"
                    aria-expanded={!collapsed}
                    icon={collapsed ? <DownOutlined /> : <UpOutlined />}
                    onClick={() => toggleCategory(cat.id)}
                  >
                    {collapsed ? '展开' : '收起'}
                  </Button>
                ) : null
              }
            >
              {collapsed ? null : (
              <Row gutter={[12, 12]}>
                {cat.items.map((item) => (
                  <Col xs={24} md={12} xl={8} key={`${cat.id}-${item.name}-${item.url}`}>
                    <Card
                      size="small"
                      style={{ height: '100%' }}
                      styles={{ body: { display: 'flex', flexDirection: 'column', height: '100%' } }}
                    >
                      <Flex justify="space-between" align="flex-start" gap={8} style={{ marginBottom: 4 }}>
                        <a
                          href={item.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          style={{ fontWeight: 600, fontSize: 14 }}
                        >
                          {item.name}
                        </a>
                        <Space size={4} wrap>
                          {item.recommended && (
                            <Tag color="gold" style={{ marginInlineEnd: 0 }}>
                              精选
                            </Tag>
                          )}
                          {item.subCategory && (
                            <Tag style={{ marginInlineEnd: 0 }}>{item.subCategory}</Tag>
                          )}
                        </Space>
                      </Flex>

                      <Paragraph
                        type="secondary"
                        ellipsis={{ rows: 2 }}
                        style={{ fontSize: 12.5, marginBottom: 10, flex: 1 }}
                      >
                        {item.description}
                      </Paragraph>

                      <Flex justify="space-between" align="center" wrap gap={6}>
                        <Space size={4} wrap>
                          {item.extraLinks.map((ex) => (
                            <Button
                              key={ex.url}
                              type="link"
                              size="small"
                              style={{ padding: 0, height: 'auto', fontSize: 12 }}
                              href={ex.url}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              {ex.label}
                            </Button>
                          ))}
                        </Space>
                        <Space size={4}>
                          <Button
                            size="small"
                            type="text"
                            icon={<CopyOutlined />}
                            onClick={() => void copyLink(item)}
                          >
                            复制
                          </Button>
                          <Button
                            size="small"
                            type="text"
                            icon={<RobotOutlined />}
                            onClick={() => askAgentAboutTool(item)}
                          >
                            问 AI
                          </Button>
                        </Space>
                      </Flex>
                    </Card>
                  </Col>
                ))}
              </Row>
              )}
            </Card>
            );
          })}
        </Flex>
      )}
    </PageShell>
  );
}
