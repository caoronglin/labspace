import {
  Alert,
  Badge,
  Breadcrumb,
  Button,
  Card,
  Flex,
  Input,
  Progress,
  Segmented,
  Select,
  Space,
  Tag,
  Tooltip,
  Typography,
  Upload,
} from 'antd';
import {
  AppstoreOutlined,
  ArrowLeftOutlined,
  ClockCircleOutlined,
  CloudUploadOutlined,
  DatabaseOutlined,
  FileAddOutlined,
  FolderAddOutlined,
  HistoryOutlined,
  ProfileOutlined,
  ReloadOutlined,
  RestOutlined,
  ShareAltOutlined,
  TeamOutlined,
  UnorderedListOutlined,
  UploadOutlined,
} from '@ant-design/icons';
import { formatSize } from '../../components/files/fileMeta';
import { fileErrorText, TIMELINE_FIRST_SOURCES } from './presenters';
import type { FilesDeps } from './actions';

/** Files 页顶部工具栏与筛选卡（从 pages/Files.tsx 原样搬出，JSX 逐字未改）。 */
export function renderToolbar(deps: FilesDeps) {
  const {
    writableHere, mkdirHere, setDialog, setDialogName,
    setNewFileOpen, setNewFileName, setNewFileBody,
    message, uploading, uploadOne, uploadTree,
    isPersonal, isSharedView, personalShares, setManageOpen,
    isAdmin, setAuditOpen, trashItems, setTrashOpen, list,
  } = deps;
  return (
        <Space wrap className="d509-files-toolbar">
          {writableHere ? (
            <>
              {mkdirHere ? (
                <Button
                  icon={<FolderAddOutlined />}
                  aria-label="新建文件夹"
                  title="新建文件夹"
                  onClick={() => {
                    setDialog({ mode: 'mkdir' });
                    setDialogName('');
                  }}
                >
                  新建文件夹
                </Button>
              ) : null}
              {/* 新建文件：手机上是刚需（不能先在本地建好再传） */}
              <Button
                icon={<FileAddOutlined />}
                aria-label="新建文件"
                title="新建文件"
                onClick={() => {
                  setNewFileOpen(true);
                  setNewFileName('');
                  setNewFileBody('');
                }}
              >
                新建文件
              </Button>
              <Upload
                multiple
                showUploadList={false}
                customRequest={async ({ file, onSuccess, onError }) => {
                  const uploadFile = file as File;
                  try {
                    const uploaded = await uploadOne(uploadFile);
                    if (uploaded) message.success(`已上传「${uploadFile.name}」`);
                    onSuccess?.({});
                  } catch (e) {
                    message.error(`上传失败：${fileErrorText((e as Error).message)}`);
                    onError?.(e as Error);
                  }
                }}
              >
                <Button type="primary" icon={<UploadOutlined />} aria-label="上传文件" loading={Boolean(uploading)}>
                  上传文件
                </Button>
              </Upload>
              {/* 文件夹上传：按 webkitRelativePath 还原目录结构（见 uploadTree）。
                  只准上传、不准建子目录的共享目录不显示这个入口，避免点了必 403。 */}
              {mkdirHere ? (
                <Upload
                  multiple
                  directory
                  showUploadList={false}
                  customRequest={({ file, onSuccess, onError }) => {
                    // directory 模式下 antd 仍然逐文件回调；这里只做单文件兜底，
                    // 真正的树状上传由下方的 onBatch 统一处理。
                    onSuccess?.({});
                    void file;
                    void onError;
                  }}
                  beforeUpload={(file, fileList) => {
                    // 只在最后一个文件时触发一次批量处理，避免每文件重复建目录。
                    if (file === fileList[fileList.length - 1]) {
                      void uploadTree(fileList as File[]);
                    }
                    return Upload.LIST_IGNORE;
                  }}
                >
                  <Button icon={<FolderAddOutlined />} aria-label="上传文件夹" title="上传文件夹" loading={Boolean(uploading)}>
                    上传文件夹
                  </Button>
                </Upload>
              ) : null}
            </>
          ) : null}
          {isPersonal && !isSharedView && personalShares.length ? (
            <Badge count={personalShares.length} size="small" offset={[-2, 2]}>
              <Button icon={<TeamOutlined />} aria-label="共享管理" title="共享管理" onClick={() => setManageOpen(true)}>
                共享管理
              </Button>
            </Badge>
          ) : null}
          {isAdmin ? (
            <Button icon={<HistoryOutlined />} aria-label="访问记录" title="访问记录" onClick={() => setAuditOpen(true)}>
              访问记录
            </Button>
          ) : null}
          <Badge count={trashItems.length} size="small" offset={[-2, 2]}>
            <Button icon={<RestOutlined />} aria-label="回收站" title="回收站" onClick={() => setTrashOpen(true)}>
              回收站
            </Button>
          </Badge>
          <Button icon={<ReloadOutlined />} aria-label="刷新" title="刷新" onClick={() => list.refetch()} loading={list.isFetching}>
            刷新
          </Button>
        </Space>
  );
}

export function renderFilterCard(deps: FilesDeps, showSourceTabs = false) {
  const {
    source, setSource, setDir, setQ, setPersonalScope, listableSources,
    isPersonal, personalScope, homePath, sharedWith,
    stats, activeSource, isSharedView, sourceWritable, writable,
    viewMode, setViewMode, q, focus, clearFocus, breadcrumb, parentDir, canGoUp,
  } = deps;
  return (
      <Card size="small">
        <Flex vertical gap={12}>
          {focus && <Alert type="info" showIcon title="按完整路径定位" description={focus} action={<Button size="small" onClick={clearFocus}>显示目录</Button>}/> }
          <Flex justify="space-between" align="center" wrap gap={12}>
            <Space size={8} wrap>
              {showSourceTabs ? <Space wrap role="group" aria-label="文件空间">
                {listableSources.map(s => <Button key={s.id}
                  type={s.id === source ? 'primary' : 'default'}
                  aria-pressed={s.id === source}
                  onClick={() => { if(s.id === source) return; setSource(s.id); setDir(''); setQ(''); setPersonalScope('mine'); }}
                >{s.label}</Button>)}
              </Space> : <Select
                aria-label="选择文件空间"
                virtual={false}
                style={{width:"min(240px, 100%)",minWidth:140}}
                value={source}
                onChange={(v) => {
                  setSource(String(v)); setDir(''); setQ(''); setPersonalScope('mine');
                }}
                options={listableSources.map((s) => ({value: s.id, label: s.label}))}
              />}
              {isPersonal ? (
                <Segmented
                  size="small"
                  value={personalScope}
                  onChange={(v) => {
                    const next = v as 'mine' | 'shared';
                    setPersonalScope(next);
                    setQ('');
                    setDir(next === 'mine' ? homePath : '');
                  }}
                  options={[
                    { value: 'mine', label: '我的文件' },
                    { value: 'shared', label: `共享给我${sharedWith.length ? ` (${sharedWith.length})` : ''}` },
                  ]}
                />
              ) : null}
            </Space>
            <Space size={8} wrap>
              <Tooltip title="当前目录及其子目录内的文件数与占用；整源用量见下一项">
                <Tag icon={<ShareAltOutlined />} color="default">
                  当前目录 {stats.files} 个文件 · {formatSize(stats.size)}
                </Tag>
              </Tooltip>
              <Tooltip
                title={
                  isPersonal
                    ? isSharedView
                      ? '他人共享给我的文件数与占用'
                      : '我的个人空间文件数与占用'
                    : `整个「${activeSource?.label ?? source}」可见范围内的文件数与占用`
                }
              >
                <Tag icon={<DatabaseOutlined />} color="default">
                  共 {stats.totalFiles} 个文件 · {formatSize(stats.totalSize)}
                </Tag>
              </Tooltip>
              {!isSharedView ? (
                activeSource?.shared ? <Tag color="green">共享空间</Tag> : <Tag>私人空间</Tag>
              ) : null}
              {isSharedView ? (
                <Tag color="blue">
                  他人共享
                  {sharedWith.some((s) => s.writable)
                    ? ' · 可编辑（不含删除）'
                    : writable
                      ? ' · 可上传'
                      : ' · 只读'}
                </Tag>
              ) : null}
              {!isSharedView && activeSource && activeSource.listable && !writable ? (
                <Tag color="default">{sourceWritable ? '当前目录只读' : '只读'}</Tag>
              ) : null}
            </Space>
          </Flex>
          <Flex justify="space-between" align="center" wrap gap={12}>
            <Space size={8} wrap>
              {canGoUp ? (
                <Button
                  size="small"
                  icon={<ArrowLeftOutlined />}
                  onClick={() => setDir(parentDir)}
                >
                  上级
                </Button>
              ) : null}
              <Breadcrumb items={breadcrumb} />
            </Space>
            <Space size={8} wrap>
              <Tooltip
                title={
                  TIMELINE_FIRST_SOURCES.has(source)
                    ? '公共资料/基因组按“加入时间”浏览更顺手，已默认时间线视图'
                    : '个人文件按名称检索更快，已默认列表视图'
                }
              >
                <Segmented
                  size="small"
                  value={viewMode}
                  onChange={(v) => {
                    setViewMode(v as typeof viewMode);
                  }}
                  options={[
                    { value: 'list', icon: <UnorderedListOutlined />, label: '列表', title: '列表视图' },
                    { value: 'grid', icon: <AppstoreOutlined />, label: '网格',title: '网格视图' },
                    { value: 'details', icon: <ProfileOutlined />, label: '详情',title: '详情视图' },
                    { value: 'timeline', icon: <ClockCircleOutlined />, label: '时间线',title: '时间线视图' },
                  ]}
                />
              </Tooltip>
              <Input.Search
                allowClear
                placeholder="在文件源中搜索名称或路径"
                style={{ width: "min(280px, 100%)" }}
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </Space>
          </Flex>
        </Flex>
      </Card>
  );
}

export function renderUploadAlerts(deps: FilesDeps) {
  const { uploading, uploadErrors, setUploadErrors } = deps;
  return (
    <>
      {/* 上传进度：批量/文件夹上传时给实时反馈，避免界面像卡死 */}
      {uploading ? (
        <Alert
          type="info"
          showIcon
          icon={<CloudUploadOutlined />}
          title={`正在上传 ${uploading.done} / ${uploading.total}`}
          description={
            <Flex vertical gap={6}>
              <Progress
                percent={uploading.total ? Math.round((uploading.done / uploading.total) * 100) : 0}
                size="small"
                status="active"
              />
              <Typography.Text type="secondary" ellipsis style={{ fontSize: 12 }}>
                {uploading.current}
              </Typography.Text>
            </Flex>
          }
        />
      ) : null}

      {/* 失败明细：把"哪几个失败、为什么"摊开，而不是只弹一条 message */}
      {uploadErrors.length ? (
        <Alert
          type="warning"
          showIcon
          title={`有 ${uploadErrors.length} 个文件没有上传成功`}
          description={
            <Flex vertical gap={2} style={{ maxHeight: 140, overflowY: 'auto' }}>
              {uploadErrors.slice(0, 20).map((e, i) => (
                <Typography.Text key={`${e.name}-${i}`} style={{ fontSize: 12 }}>
                  <Typography.Text strong>{e.name}</Typography.Text>
                  <Typography.Text type="secondary"> — {e.reason}</Typography.Text>
                </Typography.Text>
              ))}
              {uploadErrors.length > 20 ? (
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  …另有 {uploadErrors.length - 20} 个
                </Typography.Text>
              ) : null}
            </Flex>
          }
          action={
            <Button size="small" onClick={() => setUploadErrors([])}>
              知道了
            </Button>
          }
        />
      ) : null}

    </>
  );
}

