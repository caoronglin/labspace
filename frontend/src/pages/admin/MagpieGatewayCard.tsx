import { useState } from 'react';
import {
  Alert,
  App,
  Button,
  Card,
  Col,
  Flex,
  Input,
  Modal,
  Row,
  Select,
  Space,
  Switch,
  Table,
  Tag,
  Tooltip,
  Typography,
} from 'antd';
import type { TableColumnsType } from 'antd';
import {
  ApiOutlined,
  CheckCircleOutlined,
  CopyOutlined,
  DownloadOutlined,
  ExperimentOutlined,
  SafetyCertificateOutlined,
} from '@ant-design/icons';
import { useMutation } from '@tanstack/react-query';
import { api } from '../../services/api';
import type {
  MagpieGatewayConfig,
  MagpieGatewayStatus,
  MagpieMaskRedaction,
  MagpieMaskTestResult,
  MagpieSettingsExport,
} from '../../services/api-types-agent';
import { tokens } from '../../theme/tokens';

export const DEFAULT_MAGPIE_CONFIG: MagpieGatewayConfig = {
  enabled: true,
  gateway_url: 'http://magpie:3425/v1',
  web_ui_url: 'http://127.0.0.1:3430',
  gateway_key: '',
  gateway_key_set: false,
  clear_gateway_key: false,
  routing_group: '',
  privacy_masking: {
    enabled: true,
    fail_closed: true,
    mask_secrets: true,
    mask_pii: true,
    mask_custom_patterns: [],
    never_mask: ['example.com', '.test', '.invalid', 'portal.lab.example'],
    local_unmasked_providers: ['ollama', 'local-vllm'],
    inject_agent_hint: true,
  },
  telemetry_opt_out: true,
};

export function normalizeMagpieForm(cfg?: MagpieGatewayConfig | null): MagpieGatewayConfig {
  const pm = cfg?.privacy_masking;
  return {
    enabled: cfg?.enabled ?? DEFAULT_MAGPIE_CONFIG.enabled,
    gateway_url: cfg?.gateway_url ?? DEFAULT_MAGPIE_CONFIG.gateway_url,
    web_ui_url: cfg?.web_ui_url ?? DEFAULT_MAGPIE_CONFIG.web_ui_url,
    gateway_key: '',
    gateway_key_set: Boolean(cfg?.gateway_key_set),
    clear_gateway_key: false,
    routing_group: cfg?.routing_group ?? '',
    privacy_masking: {
      enabled: pm?.enabled ?? true,
      fail_closed: pm?.fail_closed ?? true,
      mask_secrets: pm?.mask_secrets ?? true,
      mask_pii: pm?.mask_pii ?? true,
      mask_custom_patterns: (pm?.mask_custom_patterns ?? []).map((r) => ({ ...r })),
      never_mask: [...(pm?.never_mask ?? DEFAULT_MAGPIE_CONFIG.privacy_masking.never_mask)],
      local_unmasked_providers: [
        ...(pm?.local_unmasked_providers ?? DEFAULT_MAGPIE_CONFIG.privacy_masking.local_unmasked_providers),
      ],
      inject_agent_hint: pm?.inject_agent_hint ?? true,
    },
    telemetry_opt_out: cfg?.telemetry_opt_out ?? true,
    repo_url: cfg?.repo_url,
    image: cfg?.image,
  };
}

const SAMPLE_MASK_TEXT = [
  '请帮我排查以下实验室配置问题：',
  '1) OpenAI Key: sk-proj-98a7bc65de43fg21hi09jk87lm65no43',
  '2) 数据库连接串: postgresql://labspace:LabSecret#2026@192.168.10.25:5432/labspace',
  '3) 联系人: researcher@d509lab.cn / 13812345678（测试域名 demo@example.com 应保留）',
].join('\n');

interface Props {
  value: MagpieGatewayConfig;
  onChange: (next: MagpieGatewayConfig) => void;
}

export default function MagpieGatewayCard({ value, onChange }: Props) {
  const { message } = App.useApp();
  const [probeResult, setProbeResult] = useState<MagpieGatewayStatus | null>(null);
  const [tryOpen, setTryOpen] = useState(false);
  const [tryText, setTryText] = useState(SAMPLE_MASK_TEXT);
  const [tryResult, setTryResult] = useState<MagpieMaskTestResult | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportData, setExportData] = useState<MagpieSettingsExport | null>(null);

  const pm = value.privacy_masking;

  const updateField = <K extends keyof MagpieGatewayConfig>(key: K, val: MagpieGatewayConfig[K]) => {
    onChange({ ...value, [key]: val });
  };

  const updatePrivacy = <K extends keyof MagpieGatewayConfig['privacy_masking']>(
    key: K,
    val: MagpieGatewayConfig['privacy_masking'][K],
  ) => {
    onChange({
      ...value,
      privacy_masking: { ...pm, [key]: val },
    });
  };

  const probeMut = useMutation({
    mutationFn: api.agentAdminMagpieStatus,
    onSuccess: (data) => {
      setProbeResult(data);
      if (data.reachable) {
        message.success(`Magpie 网关连通正常（${data.latency_ms} ms，${data.model_count} 个可用模型）`);
      } else {
        message.warning(data.error || 'Magpie 网关暂不可达');
      }
    },
    onError: (err: unknown) => {
      message.error(err instanceof Error ? err.message : '探测 Magpie 网关失败');
    },
  });

  const testMaskMut = useMutation({
    mutationFn: () =>
      api.agentAdminMagpieTestMask({
        text: tryText,
        privacy_masking: pm,
      }),
    onSuccess: (data) => {
      setTryResult(data);
    },
    onError: (err: unknown) => {
      message.error(err instanceof Error ? err.message : '隐私过滤演练失败');
    },
  });

  const exportMut = useMutation({
    mutationFn: api.agentAdminMagpieSettingsExport,
    onSuccess: (data) => {
      setExportData(data);
      setExportOpen(true);
    },
    onError: (err: unknown) => {
      message.error(err instanceof Error ? err.message : '导出 settings.json 失败');
    },
  });

  const redactionCols: TableColumnsType<MagpieMaskRedaction> = [
    {
      title: '敏感类型',
      dataIndex: 'kind',
      width: 120,
      render: (k: string) => <Tag color="purple">{k}</Tag>,
    },
    {
      title: '替换占位符',
      dataIndex: 'placeholder',
      render: (p: string) => (
        <Typography.Text code style={{ fontSize: 12 }}>
          {p}
        </Typography.Text>
      ),
    },
    {
      title: '脱敏预览',
      dataIndex: 'preview',
      width: 140,
      render: (p: string) => <Typography.Text type="secondary">{p}</Typography.Text>,
    },
    {
      title: '原文长度',
      dataIndex: 'length',
      width: 90,
      render: (n: number) => `${n} 字符`,
    },
  ];

  const exportJsonText = exportData ? JSON.stringify(exportData.settings, null, 2) : '';

  const copyExportJson = async () => {
    if (!exportJsonText) return;
    try {
      await navigator.clipboard.writeText(exportJsonText);
      message.success('已复制 settings.json');
    } catch {
      message.error('复制失败，请手动选中复制');
    }
  };

  const downloadExportJson = () => {
    if (!exportJsonText) return;
    const blob = new Blob([exportJsonText + '\n'], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'settings.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <>
      <Card
        size="small"
        title={
          <Space size={8} wrap>
            <SafetyCertificateOutlined style={{ color: tokens.colorPrimary }} />
            <span>Magpie 模型转发网关与隐私过滤</span>
            <Tag color={value.enabled ? 'processing' : 'default'}>
              {value.enabled ? '转发已启用' : '转发未启用'}
            </Tag>
            <Tag color={pm.enabled ? 'success' : 'warning'}>
              {pm.enabled ? '隐私过滤已开启' : '隐私过滤已关闭'}
            </Tag>
            {pm.enabled && pm.fail_closed ? <Tag color="geekblue">Fail-Closed</Tag> : null}
          </Space>
        }
        extra={
          <Space size={8} wrap>
            <Button
              size="small"
              icon={<ExperimentOutlined />}
              onClick={() => {
                setTryOpen(true);
                setTryResult(null);
              }}
            >
              隐私过滤演练
            </Button>
            <Button
              size="small"
              icon={<DownloadOutlined />}
              loading={exportMut.isPending}
              onClick={() => exportMut.mutate()}
            >
              导出 settings.json
            </Button>
            <Button
              size="small"
              type="primary"
              ghost
              icon={<ApiOutlined />}
              loading={probeMut.isPending}
              onClick={() => probeMut.mutate()}
            >
              探测网关
            </Button>
          </Space>
        }
      >
        <Flex vertical gap={16}>
          <Alert
            type={pm.enabled ? 'success' : 'warning'}
            showIcon
            title={
              pm.enabled
                ? '已集成 yetone/magpie 本地模型转发与隐私过滤模式（Privacy Masking）'
                : '当前未开启隐私过滤模式，请求将原文转发至上游模型供应商'
            }
            description="所有 Agent 模型请求统一经内网 Magpie 网关池化转发（支持多供应商订阅/API Key 自动故障转移）；请求出站前在本地将密钥、口令、数据库连接串、邮箱与手机号替换为 {{KIND_xxxxxxxx}} 确定性占位符并在回复时自动还原，异常时 Fail-Closed 返回 503 阻断外发。"
          />

          <Row gutter={[16, 12]}>
            <Col xs={24} md={8}>
              <Flex
                justify="space-between"
                align="center"
                style={{
                  padding: '10px 12px',
                  border: `1px solid ${tokens.colorBorder}`,
                  borderRadius: 10,
                }}
              >
                <Flex vertical gap={2}>
                  <Typography.Text strong style={{ fontSize: 13 }}>
                    启用 Magpie 模型转发
                  </Typography.Text>
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    AgentScope 模型请求统一经由 Magpie 网关
                  </Typography.Text>
                </Flex>
                <Switch
                  aria-label="启用 Magpie 模型转发"
                  checked={value.enabled}
                  onChange={(checked) => updateField('enabled', checked)}
                />
              </Flex>
            </Col>

            <Col xs={24} md={8}>
              <Flex
                justify="space-between"
                align="center"
                style={{
                  padding: '10px 12px',
                  border: `1px solid ${tokens.colorBorder}`,
                  borderRadius: 10,
                }}
              >
                <Flex vertical gap={2}>
                  <Typography.Text strong style={{ fontSize: 13 }}>
                    隐私过滤模式（Privacy Masking）
                  </Typography.Text>
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    出站前本地脱敏密钥与个人敏感信息
                  </Typography.Text>
                </Flex>
                <Switch
                  aria-label="隐私过滤模式（Privacy Masking）"
                  checked={pm.enabled}
                  onChange={(checked) => updatePrivacy('enabled', checked)}
                />
              </Flex>
            </Col>

            <Col xs={24} md={8}>
              <Flex
                justify="space-between"
                align="center"
                style={{
                  padding: '10px 12px',
                  border: `1px solid ${tokens.colorBorder}`,
                  borderRadius: 10,
                }}
              >
                <Flex vertical gap={2}>
                  <Typography.Text strong style={{ fontSize: 13 }}>
                    Fail-Closed 阻断保护
                  </Typography.Text>
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    脱敏失败返回 503，绝不裸奔外发
                  </Typography.Text>
                </Flex>
                <Switch
                  aria-label="Fail-Closed 阻断保护"
                  checked={pm.fail_closed}
                  disabled={!pm.enabled}
                  onChange={(checked) => updatePrivacy('fail_closed', checked)}
                />
              </Flex>
            </Col>
          </Row>

          <Row gutter={[16, 12]}>
            <Col xs={24} md={12}>
              <Flex vertical gap={6}>
                <Typography.Text style={{ fontSize: 13 }}>Magpie 网关地址（OpenAI 兼容 /v1）</Typography.Text>
                <Input
                  value={value.gateway_url}
                  placeholder="http://magpie:3425/v1"
                  onChange={(e) => updateField('gateway_url', e.target.value)}
                />
              </Flex>
            </Col>
            <Col xs={24} md={12}>
              <Flex vertical gap={6}>
                <Typography.Text style={{ fontSize: 13 }}>Magpie Web UI 地址（建议仅回环/SSH 隧道访问）</Typography.Text>
                <Input
                  value={value.web_ui_url}
                  placeholder="http://127.0.0.1:3430"
                  onChange={(e) => updateField('web_ui_url', e.target.value)}
                />
              </Flex>
            </Col>
            <Col xs={24} md={12}>
              <Flex vertical gap={6}>
                <Space size={8}>
                  <Typography.Text style={{ fontSize: 13 }}>Magpie Gateway Key</Typography.Text>
                  {value.gateway_key_set && !value.clear_gateway_key ? (
                    <Tag color="success">已保存（不回显）</Tag>
                  ) : null}
                </Space>
                <Input.Password
                  value={value.gateway_key || ''}
                  placeholder={value.gateway_key_set ? '留空保持原密钥；输入新值则覆盖' : 'sk-magpie-key-...'}
                  onChange={(e) =>
                    onChange({
                      ...value,
                      gateway_key: e.target.value,
                      clear_gateway_key: false,
                    })
                  }
                />
              </Flex>
            </Col>
            <Col xs={24} md={12}>
              <Flex vertical gap={6}>
                <Tooltip title="填写 Magpie 路由组（如 group/lab-coding）可自动跨账号与供应商故障转移；留空则沿用上方默认模型">
                  <Typography.Text style={{ fontSize: 13 }}>路由组 / 目标模型（可选）</Typography.Text>
                </Tooltip>
                <Input
                  value={value.routing_group}
                  placeholder="例如 group/lab-default 或 provider/model（留空沿用默认模型）"
                  onChange={(e) => updateField('routing_group', e.target.value)}
                />
              </Flex>
            </Col>
          </Row>

          <Row gutter={[16, 12]}>
            <Col xs={24} md={12}>
              <Flex vertical gap={6}>
                <Typography.Text style={{ fontSize: 13 }}>免脱敏白名单（Never Mask）</Typography.Text>
                <Select
                  mode="tags"
                  style={{ width: '100%' }}
                  value={pm.never_mask}
                  placeholder="输入域名或关键词后回车"
                  onChange={(vals: string[]) => updatePrivacy('never_mask', vals)}
                />
              </Flex>
            </Col>
            <Col xs={24} md={12}>
              <Flex vertical gap={6}>
                <Typography.Text style={{ fontSize: 13 }}>本地直通供应商（可跳过脱敏）</Typography.Text>
                <Select
                  mode="tags"
                  style={{ width: '100%' }}
                  value={pm.local_unmasked_providers}
                  placeholder="例如 ollama、local-vllm"
                  onChange={(vals: string[]) => updatePrivacy('local_unmasked_providers', vals)}
                />
              </Flex>
            </Col>
          </Row>

          <Flex wrap gap={16} align="center">
            <Space size={6}>
              <Switch
                size="small"
                aria-label="过滤密钥/口令/DSN"
                checked={pm.mask_secrets}
                disabled={!pm.enabled}
                onChange={(checked) => updatePrivacy('mask_secrets', checked)}
              />
              <Typography.Text style={{ fontSize: 12.5 }}>过滤密钥/口令/DSN</Typography.Text>
            </Space>
            <Space size={6}>
              <Switch
                size="small"
                aria-label="过滤邮箱/手机/证件/IP"
                checked={pm.mask_pii}
                disabled={!pm.enabled}
                onChange={(checked) => updatePrivacy('mask_pii', checked)}
              />
              <Typography.Text style={{ fontSize: 12.5 }}>过滤邮箱/手机/证件/IP</Typography.Text>
            </Space>
            <Space size={6}>
              <Switch
                size="small"
                aria-label="自动注入占位符保留提示词"
                checked={pm.inject_agent_hint}
                disabled={!pm.enabled}
                onChange={(checked) => updatePrivacy('inject_agent_hint', checked)}
              />
              <Typography.Text style={{ fontSize: 12.5 }}>自动注入占位符保留提示词</Typography.Text>
            </Space>
            <Space size={6}>
              <Switch
                size="small"
                aria-label="关闭 Magpie 遥测与自动更新"
                checked={value.telemetry_opt_out}
                onChange={(checked) => updateField('telemetry_opt_out', checked)}
              />
              <Typography.Text style={{ fontSize: 12.5 }}>关闭 Magpie 遥测与自动更新</Typography.Text>
            </Space>
          </Flex>

          {probeResult ? (
            <Alert
              type={probeResult.reachable ? 'success' : 'warning'}
              showIcon
              title={
                probeResult.reachable
                  ? `Magpie 网关在线（${probeResult.latency_ms} ms，发现 ${probeResult.model_count} 个模型）`
                  : `Magpie 网关未连通（${probeResult.error || '请检查容器 lab-magpie 是否已启动'}）`
              }
              description={
                probeResult.models.length > 0
                  ? `已发现模型：${probeResult.models.slice(0, 8).join('、')}${probeResult.models.length > 8 ? ' 等' : ''}`
                  : `探测地址：${probeResult.gateway_url}/models`
              }
            />
          ) : null}
        </Flex>
      </Card>

      {/* 隐私过滤演练 Modal */}
      <Modal
        title="Magpie 隐私过滤演练（Try it）"
        open={tryOpen}
        onCancel={() => setTryOpen(false)}
        width={760}
        footer={[
          <Button key="sample" onClick={() => setTryText(SAMPLE_MASK_TEXT)}>
            填入实验室测试样例
          </Button>,
          <Button key="close" onClick={() => setTryOpen(false)}>
            关闭
          </Button>,
          <Button
            key="run"
            type="primary"
            icon={<SafetyCertificateOutlined />}
            loading={testMaskMut.isPending}
            onClick={() => testMaskMut.mutate()}
          >
            执行本地脱敏演练
          </Button>,
        ]}
      >
        <Flex vertical gap={12}>
          <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
            演练内容仅在内存中测试脱敏与还原，不落盘、不外发任何上游供应商。
          </Typography.Text>
          <Input.TextArea
            rows={5}
            value={tryText}
            onChange={(e) => setTryText(e.target.value)}
            placeholder="粘贴包含 API Key、数据库连接串、邮箱或手机号的文本..."
          />
          {tryResult ? (
            <Flex vertical gap={12}>
              <Alert
                type={tryResult.roundtrip_ok ? 'success' : 'error'}
                showIcon
                icon={<CheckCircleOutlined />}
                title={`已拦截并替换 ${tryResult.redaction_count} 处敏感信息（往返还原校验：${tryResult.roundtrip_ok ? '通过' : '失败'}）`}
              />
              <Flex vertical gap={4}>
                <Typography.Text strong style={{ fontSize: 13 }}>
                  上游模型实际收到的脱敏文本：
                </Typography.Text>
                <Input.TextArea rows={5} readOnly value={tryResult.masked_text} />
              </Flex>
              {tryResult.redactions.length > 0 ? (
                <Table<MagpieMaskRedaction>
                  size="small"
                  rowKey="placeholder"
                  columns={redactionCols}
                  dataSource={tryResult.redactions}
                  pagination={false}
                />
              ) : null}
            </Flex>
          ) : null}
        </Flex>
      </Modal>

      {/* 导出 settings.json Modal */}
      <Modal
        title="导出 Magpie 容器隐私配置（settings.json）"
        open={exportOpen}
        onCancel={() => setExportOpen(false)}
        width={680}
        footer={[
          <Button key="copy" icon={<CopyOutlined />} onClick={() => void copyExportJson()}>
            复制 JSON
          </Button>,
          <Button key="dl" type="primary" icon={<DownloadOutlined />} onClick={downloadExportJson}>
            下载 settings.json
          </Button>,
        ]}
      >
        <Flex vertical gap={10}>
          <Alert
            type="info"
            showIcon
            title={`目标路径：${exportData?.target_path || '/config/magpie/settings.json'}`}
            description="放入宿主机 /srv/labdata/magpie/magpie/settings.json 或 deploy/magpie/settings.json 后重启 lab-magpie 容器即可生效。"
          />
          <Input.TextArea
            rows={14}
            readOnly
            value={exportJsonText}
            style={{ fontFamily: 'monospace', fontSize: 12 }}
          />
        </Flex>
      </Modal>
    </>
  );
}
