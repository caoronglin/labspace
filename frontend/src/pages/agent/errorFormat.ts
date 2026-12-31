/**
 * 将上游模型/网关返回的原始英文报错映射为可理解的中文诊断与恢复建议，
 * 避免用户在对话气泡里只看到生硬的 "The request to the model was rejected as invalid."。
 */

interface FriendlyError {
  matched: boolean;
  title: string;
  detail: string;
}

const KNOWN_PATTERNS: Array<{ re: RegExp; title: string; detail: string }> = [
  {
    re: /request to the model was rejected as invalid|invalid_request_error|invalid argument/i,
    title: '模型拒绝了本次请求（参数或上下文校验未通过）',
    detail:
      '常见原因：输入内容过短或语义不完整、上一轮工具调用上下文不完整、当前模型不支持该请求格式，或上游模型账户余额不足（402）。建议补充具体问题后点击「重新生成」，或切换右上角模型后重试。',
  },
  {
    re: /insufficient[_ ]balance|insufficient_balance_error|payment required|402|余额不足/i,
    title: '模型账号余额不足（上游返回 402）',
    detail: '平台当前使用的模型供应商账户余额不足，需要管理员充值或在管理端切换可用供应商；该问题不影响平台网关连通性。',
  },
  {
    re: /rate[_\s-]?limit|too many requests|429/i,
    title: '模型调用频率已达上限',
    detail: '当前请求过于频繁，请等待 10–30 秒后点击「重新生成」，或切换备用模型。',
  },
  {
    re: /context[_\s-]?length|maximum context|token limit|too long/i,
    title: '当前会话上下文超出模型长度限制',
    detail: '建议点击左上角「新建会话」开启新对话，或将关键结论「记住」后再继续。',
  },
  {
    re: /unauthorized|invalid api key|authentication|401/i,
    title: '模型鉴权失效或会话过期',
    detail: '上游模型凭证或登录状态可能已失效，请刷新页面重新登录或联系管理员检查模型配置。',
  },
  {
    re: /timeout|timed out|gateway timeout|504|502|503|service unavailable/i,
    title: '模型服务响应超时或暂时不可用',
    detail: '上游模型节点当前繁忙，请稍等片刻后点击「重新生成」。',
  },
];

export function matchFriendlyAgentError(raw?: string | null): FriendlyError {
  const text = (raw ?? '').trim();
  if (!text) return { matched: false, title: '', detail: '' };
  for (const entry of KNOWN_PATTERNS) {
    if (entry.re.test(text)) {
      return { matched: true, title: entry.title, detail: entry.detail };
    }
  }
  return { matched: false, title: text, detail: '' };
}

export function formatAgentErrorText(raw?: string | null, fallback = '生成出错，请稍后重试'): string {
  const text = (raw ?? '').trim();
  if (!text) return fallback;
  const hit = matchFriendlyAgentError(text);
  return hit.matched ? `${hit.title}：${hit.detail}` : text;
}
