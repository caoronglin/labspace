import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Alert,
  Button,
  Card,
  Checkbox,
  Descriptions,
  Empty,
  Progress,
  Skeleton,
  Space,
  Splitter,
  Tabs,
  Tag,
  Tooltip,
  Typography,
} from 'antd';
import {
  ExperimentOutlined,
  FileTextOutlined,
  FolderOpenOutlined,
  RightOutlined,
  UnorderedListOutlined,
  UploadOutlined,
  CloudServerOutlined,
  MenuFoldOutlined,
  MenuUnfoldOutlined,
} from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { api } from '../services/api';
import type { TerminalSession } from '../services/api';
import TerminalPanel from '../components/workspace/TerminalPanel';
import WorkspaceFileBrowser from '../components/workspace/WorkspaceFileBrowser';

const SHARED_LABELS: Record<string, string> = {
  raw: '原始数据 (raw)',
  reference: '参考基因组 (reference)',
  annotation: '注释 (annotation)',
  databases: '数据库 (databases)',
};

const RIGHT_TAB_KEY = 'bio.workspace.right.tab';
const RIGHT_COLLAPSED_KEY = 'bio.workspace.right.collapsed';
const CHECKLIST_KEY_PREFIX = 'bio.workspace.checklist.';

function readLocal(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeLocal(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* 隐私模式下写入失败时忽略，不影响主流程 */
  }
}

function formatMb(bytes?: number): string {
  if (!bytes || bytes <= 0) return '0 MB';
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export default function WorkspacePage() {
  const [searchParams] = useSearchParams();
  const labId = searchParams.get('labId');
  const [session, setSession] = useState<TerminalSession | null>(null);
  const [rightTab, setRightTab] = useState<string>(() => readLocal(RIGHT_TAB_KEY) ?? 'files');
  const [rightCollapsed, setRightCollapsed] = useState<boolean>(
    () => readLocal(RIGHT_COLLAPSED_KEY) === '1',
  );
  const [checkedSteps, setCheckedSteps] = useState<Record<string, boolean>>(() => {
    const raw = readLocal(CHECKLIST_KEY_PREFIX + (labId ?? 'none'));
    if (!raw) return {};
    try {
      return JSON.parse(raw) as Record<string, boolean>;
    } catch {
      return {};
    }
  });

  useEffect(() => {
    writeLocal(RIGHT_TAB_KEY, rightTab);
  }, [rightTab]);

  useEffect(() => {
    writeLocal(RIGHT_COLLAPSED_KEY, rightCollapsed ? '1' : '0');
  }, [rightCollapsed]);

  useEffect(() => {
    writeLocal(CHECKLIST_KEY_PREFIX + (labId ?? 'none'), JSON.stringify(checkedSteps));
  }, [checkedSteps, labId]);

  const workspaceQuery = useQuery({
    queryKey: ['workspace'],
    queryFn: api.workspace,
  });

  const capacityQuery = useQuery({
    queryKey: ['terminal', 'capacity'],
    queryFn: api.terminalCapacity,
    refetchInterval: 30_000,
  });

  const labQuery = useQuery({
    queryKey: ['lab', labId],
    queryFn: () => api.lab(labId as string),
    enabled: Boolean(labId),
  });

  const assignmentsQuery = useQuery({
    queryKey: ['assignments', 'lab', labId],
    queryFn: () => api.assignments({ labId: labId as string }),
    enabled: Boolean(labId),
  });

  const workspace = workspaceQuery.data;
  const capacity = capacityQuery.data;

  const sharedDirs = useMemo(() => {
    const dirs = workspace?.sharedDirs ?? {};
    return Object.entries(dirs).map(([key, value]) => ({
      key,
      label: SHARED_LABELS[key] ?? key,
      value,
    }));
  }, [workspace?.sharedDirs]);

  const leftPanel = (
    <div className="bio-split-panel" style={{ paddingRight: 8 }}>
      {labId ? (
        labQuery.isPending ? (
          <Skeleton active paragraph={{ rows: 6 }} />
        ) : labQuery.isError ? (
          <Alert
            type="error"
            showIcon
            title={labQuery.error instanceof Error ? labQuery.error.message : '实验信息加载失败'}
            description="实验详情暂时无法读取，请检查网络后重试，或返回实验列表重新进入。"
            action={
              <Button size="small" onClick={() => void labQuery.refetch()}>
                重新加载
              </Button>
            }
          />
        ) : labQuery.data ? (
          <Card size="small" title={<Space><ExperimentOutlined />{labQuery.data.title}</Space>}>
            <Space orientation="vertical" size={10} style={{ width: '100%' }}>
              <Space size={4} wrap>
                <Tag color="blue">{labQuery.data.category}</Tag>
                <Tag>资源档 {labQuery.data.resourceProfile}</Tag>
                <Tag>
                  环境 {labQuery.data.environment?.id} / {labQuery.data.environment?.version}
                </Tag>
                {labQuery.data.durationMinutes ? (
                  <Tag>建议用时 {labQuery.data.durationMinutes} 分钟</Tag>
                ) : null}
              </Space>
              {labQuery.data.summary ? (
                <Typography.Paragraph style={{ marginBottom: 0 }} type="secondary">
                  {labQuery.data.summary}
                </Typography.Paragraph>
              ) : null}
              {labQuery.data.objectives?.length ? (
                <>
                  <Typography.Text strong style={{ fontSize: 13 }}>
                    实验目标
                  </Typography.Text>
                  <ul style={{ paddingLeft: 18, margin: 0 }}>
                    {labQuery.data.objectives.map((objective) => (
                      <li key={objective}>{objective}</li>
                    ))}
                  </ul>
                </>
              ) : null}
              {labQuery.data.expectedOutput ? (
                <div>
                  <Typography.Text strong style={{ fontSize: 13 }}>
                    预期产出
                  </Typography.Text>
                  <div className="bio-code-block">{labQuery.data.expectedOutput}</div>
                </div>
              ) : null}
              {labQuery.data.datasets?.length ? (
                <div>
                  <Typography.Text strong style={{ fontSize: 13 }}>
                    关联数据集
                  </Typography.Text>
                  <Space size={4} wrap>
                    {labQuery.data.datasets.map((slug) => (
                      <Link key={slug} to={`/datasets?keyword=${encodeURIComponent(slug)}`}>
                        <Tag color="cyan" style={{ cursor: 'pointer' }}>
                          {slug}
                        </Tag>
                      </Link>
                    ))}
                  </Space>
                </div>
              ) : null}
              <Space orientation="vertical" size={8} style={{ width: '100%' }}>
                <Link to={`/submissions?labId=${labQuery.data.id}`}>
                  <Button type="primary" icon={<FileTextOutlined />} block>
                    前往提交作业
                  </Button>
                </Link>
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  实验步骤与命令在右侧「实验清单」页签中，可逐条勾选完成情况。
                </Typography.Text>
              </Space>
            </Space>
          </Card>
        ) : null
      ) : (
        <Card size="small" title="工作区总览">
          {workspaceQuery.isPending ? (
            <Skeleton active paragraph={{ rows: 5 }} />
          ) : workspaceQuery.isError ? (
            <Alert
              type="error"
              showIcon
              title={workspaceQuery.error instanceof Error ? workspaceQuery.error.message : '加载失败'}
              description="工作区信息暂时无法读取，请检查网络后重试。"
              action={
                <Button size="small" onClick={() => void workspaceQuery.refetch()}>
                  重新加载
                </Button>
              }
            />
          ) : workspace ? (
            <Space orientation="vertical" size={10} style={{ width: '100%' }}>
              <Descriptions size="small" column={1}>
                <Descriptions.Item label="工作区标识">
                  <span className="bio-mono">{workspace.slug}</span>
                </Descriptions.Item>
                <Descriptions.Item label="工作区路径">
                  <span className="bio-mono">{workspace.path}</span>
                </Descriptions.Item>
                <Descriptions.Item label="已用空间">
                  {workspace.sizeText} / {workspace.quotaText}
                </Descriptions.Item>
                <Descriptions.Item label="文件数">{workspace.fileCount}</Descriptions.Item>
              </Descriptions>
              <Progress
                percent={Math.min(100, Math.round(workspace.usagePercent))}
                size="small"
                status={workspace.usagePercent > 90 ? 'exception' : 'normal'}
              />
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                左侧显示当前实验说明；在终端中运行真实命令即可完成分析，产出文件保存在工作区内。
              </Typography.Text>
            </Space>
          ) : (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description="暂无工作区数据"
              style={{ margin: '24px 0' }}
            />
          )}
        </Card>
      )}
    </div>
  );

  const checklistContent = (
    <Space orientation="vertical" size={10} style={{ width: '100%' }}>
      {labQuery.isPending ? (
        <Skeleton active paragraph={{ rows: 5 }} />
      ) : labQuery.isError ? (
        <Alert
          type="error"
          showIcon
          title={labQuery.error instanceof Error ? labQuery.error.message : '实验清单加载失败'}
          action={
            <Button size="small" onClick={() => void labQuery.refetch()}>
              重新加载
            </Button>
          }
        />
      ) : !labQuery.data?.steps?.length ? (
        <Empty
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          description="当前实验没有步骤清单，可先按实验说明在终端中执行命令。"
        />
      ) : (
        <>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            勾选记录会保存在本机浏览器中，下次进入同一实验可继续使用。
          </Typography.Text>
          <div className="bio-stagger">
            {labQuery.data.steps.map((step, index) => {
              const key = String(step.id ?? index);
              return (
                <div key={key} style={{ marginBottom: 12 }}>
                  <Checkbox
                    checked={Boolean(checkedSteps[key])}
                    onChange={(event) =>
                      setCheckedSteps((prev) => ({ ...prev, [key]: event.target.checked }))
                    }
                  >
                    <Typography.Text strong style={{ fontSize: 13 }}>
                      {index + 1}. {step.title}
                    </Typography.Text>
                  </Checkbox>
                  {step.command ? <div className="bio-code-block">{step.command}</div> : null}
                  {step.description ? (
                    <Typography.Paragraph
                      type="secondary"
                      style={{ fontSize: 12, marginBottom: 0, marginTop: 4 }}
                    >
                      {step.description}
                    </Typography.Paragraph>
                  ) : null}
                </div>
              );
            })}
          </div>
        </>
      )}
    </Space>
  );

  const submitContent = (
    <Space orientation="vertical" size={12} style={{ width: '100%' }}>
      {!labId ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="进入某个实验后可在此查看需要提交的作业。" />
      ) : assignmentsQuery.isPending ? (
        <Skeleton active paragraph={{ rows: 4 }} />
      ) : assignmentsQuery.isError ? (
        <Alert
          type="error"
          showIcon
          title={assignmentsQuery.error instanceof Error ? assignmentsQuery.error.message : '加载失败'}
          action={
            <Button size="small" onClick={() => void assignmentsQuery.refetch()}>
              重新加载
            </Button>
          }
        />
      ) : (assignmentsQuery.data?.items.length ?? 0) === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="本实验暂无可提交的作业。" />
      ) : (
        <div className="bio-stagger">
          {assignmentsQuery.data?.items.map((assignment) => (
            <Card size="small" key={assignment.id}>
              <Space orientation="vertical" size={6} style={{ width: '100%' }}>
                <Typography.Text strong>{assignment.title}</Typography.Text>
                {assignment.description ? (
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    {assignment.description}
                  </Typography.Text>
                ) : null}
                {assignment.requiredFiles?.length ? (
                  <Space size={4} wrap>
                    <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                      必交文件：
                    </Typography.Text>
                    {assignment.requiredFiles.map((file) => (
                      <Tag key={file} color="orange">
                        {file}
                      </Tag>
                    ))}
                  </Space>
                ) : null}
                {assignment.dueAt ? (
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    截止时间：{new Date(assignment.dueAt).toLocaleString('zh-CN')}
                  </Typography.Text>
                ) : null}
                <Link to={`/submissions?labId=${labId}`}>
                  <Button size="small" type="primary" icon={<UploadOutlined />}>
                    前往提交作业
                  </Button>
                </Link>
              </Space>
            </Card>
          ))}
        </div>
      )}
    </Space>
  );

  const resourceContent = (
    <Space orientation="vertical" size={16} style={{ width: '100%' }}>
      <Card size="small" title="工作区与资源">
        {workspaceQuery.isPending ? (
          <Skeleton active paragraph={{ rows: 6 }} />
        ) : workspaceQuery.isError ? (
          <Alert
            type="error"
            showIcon
            title={workspaceQuery.error instanceof Error ? workspaceQuery.error.message : '加载失败'}
            action={
              <Button size="small" onClick={() => void workspaceQuery.refetch()}>
                重新加载
              </Button>
            }
          />
        ) : workspace ? (
          <Space orientation="vertical" size={12} style={{ width: '100%' }}>
            <Descriptions size="small" column={1}>
              <Descriptions.Item label="标识">
                <span className="bio-mono">{workspace.slug}</span>
              </Descriptions.Item>
              <Descriptions.Item label="路径">
                <span className="bio-mono">{workspace.path}</span>
              </Descriptions.Item>
              <Descriptions.Item label="文件数">{workspace.fileCount}</Descriptions.Item>
              <Descriptions.Item label="配额">
                {workspace.quotaText}（已用 {workspace.sizeText}）
              </Descriptions.Item>
            </Descriptions>
            <div>
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                配额用量
              </Typography.Text>
              <Progress
                percent={Math.min(100, Math.round(workspace.usagePercent))}
                size="small"
                status={workspace.usagePercent > 90 ? 'exception' : 'normal'}
              />
            </div>
            <div>
              <Typography.Text strong style={{ fontSize: 13 }}>
                共享数据目录（只读）
              </Typography.Text>
              <Space orientation="vertical" size={2} style={{ width: '100%', marginTop: 4 }}>
                {sharedDirs.map((dir) => (
                  <div key={dir.key} style={{ fontSize: 12 }}>
                    <Typography.Text type="secondary">{dir.label}：</Typography.Text>
                    <span className="bio-mono">{dir.value}</span>
                  </div>
                ))}
              </Space>
            </div>
            <div>
              <Typography.Text strong style={{ fontSize: 13 }}>
                Mamba 环境
              </Typography.Text>
              <div style={{ fontSize: 12 }}>
                <Typography.Text type="secondary">名称：</Typography.Text>
                {workspace.mambaEnv.name}
              </div>
              <div className="bio-mono">{workspace.mambaEnv.path}</div>
            </div>
          </Space>
        ) : (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无工作区数据" />
        )}
      </Card>

      <Card size="small" title="终端容量">
        {capacityQuery.isPending ? (
          <Skeleton active paragraph={{ rows: 4 }} />
        ) : capacityQuery.isError ? (
          <Alert
            type="error"
            showIcon
            title={capacityQuery.error instanceof Error ? capacityQuery.error.message : '加载失败'}
            action={
              <Button size="small" onClick={() => void capacityQuery.refetch()}>
                重新加载
              </Button>
            }
          />
        ) : capacity ? (
          <Descriptions size="small" column={1}>
            <Descriptions.Item label="CPU 总数">{capacity.totalCpus}</Descriptions.Item>
            <Descriptions.Item label="内存总量">{capacity.totalMemoryMb} MB</Descriptions.Item>
            <Descriptions.Item label="已用内存">{formatMb(capacity.memoryBytes)}</Descriptions.Item>
            <Descriptions.Item label="保留内存">{capacity.reservedMemoryMb} MB</Descriptions.Item>
            <Descriptions.Item label="最大并发会话">
              {capacity.activeSessions} / {capacity.maxSessions}
            </Descriptions.Item>
            <Descriptions.Item label="单人会话上限">{capacity.maxSessionsPerUser}</Descriptions.Item>
            <Descriptions.Item label="空闲超时">{capacity.idleTimeoutMinutes} 分钟</Descriptions.Item>
          </Descriptions>
        ) : (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无容量数据" />
        )}
      </Card>
    </Space>
  );

  const rightPanel = rightCollapsed ? (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 12,
        paddingLeft: 8,
        height: '100%',
      }}
    >
      <Tooltip title="展开右侧面板" placement="left">
        <Button
          size="small"
          type="text"
          icon={<MenuUnfoldOutlined style={{ transform: 'rotate(180deg)' }} />}
          onClick={() => setRightCollapsed(false)}
        />
      </Tooltip>
      <Typography.Text type="secondary" style={{ fontSize: 12, writingMode: 'vertical-rl' }}>
        侧边面板
      </Typography.Text>
    </div>
  ) : (
    <div className="bio-split-panel" style={{ paddingLeft: 8 }}>
      <Tabs
        activeKey={rightTab}
        onChange={setRightTab}
        size="small"
        items={[
          {
            key: 'files',
            label: (
              <Space size={4}>
                <FolderOpenOutlined />
                工作区文件
              </Space>
            ),
            children: <WorkspaceFileBrowser />,
          },
          {
            key: 'checklist',
            label: (
              <Space size={4}>
                <UnorderedListOutlined />
                实验清单
              </Space>
            ),
            children: checklistContent,
          },
          {
            key: 'submit',
            label: (
              <Space size={4}>
                <UploadOutlined />
                提交
              </Space>
            ),
            children: submitContent,
          },
          {
            key: 'resource',
            label: (
              <Space size={4}>
                <CloudServerOutlined />
                资源
              </Space>
            ),
            children: resourceContent,
          },
        ]}
      />
    </div>
  );

  return (
    <div className="bio-page" style={{ height: '100%' }}>
      <div className="bio-page-header">
        <div>
          <h1 className="bio-page-title">我的工作区</h1>
          <p className="bio-page-subtitle">
            浏览器内运行的是服务器上的真实 bash 会话（原生 PTY + cgroup 限额），不是模拟终端。
          </p>
        </div>
        <Space size={8} wrap>
          {session ? (
            <>
              <Tag color="blue">会话 {session.id.slice(0, 8)}</Tag>
              <Tag>资源档 {session.resourceProfile}</Tag>
            </>
          ) : null}
          <Tooltip title={rightCollapsed ? '展开右侧面板' : '收起右侧面板'}>
            <Button
              size="small"
              icon={rightCollapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
              onClick={() => setRightCollapsed((v) => !v)}
            >
              {rightCollapsed ? '展开面板' : '收起面板'}
            </Button>
          </Tooltip>
        </Space>
      </div>

      <Alert
        type="warning"
        showIcon
        title="安全提示：所有学生的 shell 运行在同一个系统账号（bioinfo）下"
        description={
          <div style={{ fontSize: 13 }}>
            目录隔离属于组织性约定，并非操作系统级安全隔离：同一账号下的进程在技术上可以访问彼此的文件。
            请勿尝试访问他人工作区，也不要在共享目录写入文件。共享数据目录（raw / reference / annotation /
            databases）为只读挂载，共享目录之外的所有操作仅限在自己的工作区内进行。
          </div>
        }
      />

      <div style={{ height: 'calc(100vh - 250px)', minHeight: 520 }}>
        <Splitter style={{ height: '100%' }}>
          <Splitter.Panel defaultSize="22%" min="220px" max="36%">
            {leftPanel}
          </Splitter.Panel>
          <Splitter.Panel min="380px">
            <TerminalPanel onSessionChange={setSession} />
          </Splitter.Panel>
          <Splitter.Panel defaultSize="26%" min="240px" max="40%">
            {rightPanel}
          </Splitter.Panel>
        </Splitter>
      </div>

      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
        <RightOutlined /> 提示：在终端中可用 <span className="bio-mono">pwd</span> 查看工作区路径，
        <span className="bio-mono">ls</span> 浏览文件；上传的结果文件可直接在提交中心附上。
      </Typography.Text>
    </div>
  );
}
