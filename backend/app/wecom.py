"""企业微信集成：群机器人通知 + 每日任务摘要。

只做“选择性通知”：公告发布同步、每日任务摘要、管理员手动测试。
不拉取通讯录、不同步聊天与文件，也不做企业微信登录——身份仍以门户自建账号库为准。
Webhook 地址含密钥，读取接口始终脱敏，日志里也不出现原文。
"""
from __future__ import annotations

import asyncio
import json
import logging
import re
from datetime import datetime
from typing import Any
from zoneinfo import ZoneInfo

import httpx
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from . import db
from .config import settings
from .security import require_admin, require_csrf

log = logging.getLogger("labspace.wecom")
router = APIRouter(prefix="/api/admin/wecom", tags=["wecom"])

_SETTING_KEY = "wecom"
_TZ = ZoneInfo("Asia/Shanghai")
# 企业微信群机器人内容上限 4096 字节；留出余量按字符截断即可（中文 3 字节）。
_MAX_CONTENT = 1800

DEFAULT_CONFIG: dict[str, Any] = {
    "enabled": False,
    "webhookUrl": "",
    "announcements": True,
    "dailyDigest": False,
    "dailyPapers": False,
    "trainingAlerts": False,
    "serviceAlerts": False,
    "digestTime": "08:30",
    "lastDigestDate": "",
    "appEnabled": False,
    "corpId": "",
    "corpSecret": "",
    "agentId": 0,
    "botEnabled": False,
    "botId": "",
    "botSecret": "",
}

# 常见错误码给中文解释；未知错误码只回显 errcode 与截断后的 errmsg。
_ERRCODES = {
    93000: "Webhook 地址无效或机器人已被移除，请在企业微信群中重新获取",
    45009: "企业微信接口调用超过频率限制（20 条/分钟），请稍后再试",
    40058: "企业微信消息内容超出长度限制",
    40008: "企业微信消息格式不正确",
    45033: "企业微信接口并发超过限制，请稍后重试",
}

_SECRET_QUERY_RE = re.compile(r"([?&](?:key|token|secret|password)=)[^&#]+", re.IGNORECASE)


def mask_webhook(url: str) -> str:
    return _SECRET_QUERY_RE.sub(r"\1****", url or "")


def _load() -> dict[str, Any]:
    cfg = dict(DEFAULT_CONFIG)
    rows = db.query("SELECT value FROM labspace.integration_settings WHERE key = %s", (_SETTING_KEY,))
    if rows and isinstance(rows[0].get("value"), dict):
        cfg.update(rows[0]["value"])
    return cfg


def _save(cfg: dict[str, Any]) -> None:
    db.execute(
        """
        INSERT INTO labspace.integration_settings (key, value, updated_at)
        VALUES (%s, %s::jsonb, now())
        ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()
        """,
        (_SETTING_KEY, json.dumps(cfg, ensure_ascii=False)),
    )


def _public(cfg: dict[str, Any]) -> dict[str, Any]:
    out = {k: v for k, v in cfg.items() if k != "lastDigestDate"}
    out["webhookUrl"] = mask_webhook(str(cfg.get("webhookUrl") or ""))
    out["corpSecret"] = "****" if cfg.get("corpSecret") else ""
    out["botSecret"] = "****" if cfg.get("botSecret") else ""
    out["configured"] = bool(cfg.get("webhookUrl"))
    out["appConfigured"] = bool(cfg.get("corpId") and cfg.get("corpSecret") and int(cfg.get("agentId") or 0) > 0)
    out["botConfigured"] = bool(cfg.get("botId") and cfg.get("botSecret"))
    out["lastDigestDate"] = str(cfg.get("lastDigestDate") or "")
    return out


_SENSITIVE_PATTERNS = (
    re.compile(r"eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}"),
    re.compile(r"postgres(?:ql)?://[^\s]+", re.IGNORECASE),
    re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----"),
)


def redact_sensitive_text(text: str) -> str:
    """发往企业微信群前脱敏，防止意外泄露 JWT、数据库 DSN 或私钥（WECOM_INTEGRATION.md §3.4）。"""
    out = text or ""
    for pat in _SENSITIVE_PATTERNS:
        out = pat.sub("[REDACTED]", out)
    return out


async def _post_markdown(url: str, content: str) -> tuple[bool, str]:
    try:
        safe_url = validate_webhook_url(url)
    except WeComError as exc:
        return False, str(exc)
    clean_content = redact_sensitive_text(content)[:_MAX_CONTENT]
    payload = {"msgtype": "markdown", "markdown": {"content": clean_content}}
    try:
        async with httpx.AsyncClient(timeout=6, follow_redirects=False) as client:
            resp = await client.post(safe_url, json=payload)
            data = resp.json()
    except httpx.HTTPError:
        return False, "无法连接企业微信服务器，请检查 Webhook 地址与网络"
    except ValueError:
        return False, "企业微信返回了无法解析的响应"
    errcode = int(data.get("errcode") or 0)
    if resp.status_code != 200 or errcode != 0:
        hint = _ERRCODES.get(errcode)
        if hint:
            return False, hint
        msg = str(data.get("errmsg") or "")[:120]
        return False, f"企业微信返回错误（errcode={errcode}）{('：' + msg) if msg else ''}"
    return True, ""


async def notify_announcement(title: str, content: str, level: str) -> None:
    """公告发布后的尽力推送；失败只记日志，绝不影响公告本身。"""
    cfg = _load()
    url = str(cfg.get("webhookUrl") or "")
    if not (cfg.get("enabled") and cfg.get("announcements") and url):
        return
    level_text = {"info": "通知", "warning": "提醒", "error": "重要"}.get(level, "通知")
    text = f"## LabSpace 公告 · {level_text}\n> **{title}**\n\n{content}"
    ok, detail = await _post_markdown(url, text)
    if not ok:
        log.warning("wecom announcement push failed: %s", detail)


def _digest_stats() -> dict[str, int]:
    row = db.query(
        """
        SELECT
          count(*) FILTER (WHERE status = 'active' AND due_date < CURRENT_DATE)::int AS overdue,
          count(*) FILTER (WHERE status = 'active' AND due_date = CURRENT_DATE)::int AS due_today,
          count(*) FILTER (WHERE status = 'active')::int AS active,
          count(*) FILTER (WHERE status = 'done' AND due_date = CURRENT_DATE)::int AS done_today
        FROM labspace.workbench_items
        """
    )[0]
    announcements = db.query(
        "SELECT count(*)::int AS n FROM labspace.announcements WHERE created_at >= CURRENT_DATE"
    )[0]
    return {
        "overdue": int(row.get("overdue") or 0),
        "dueToday": int(row.get("due_today") or 0),
        "active": int(row.get("active") or 0),
        "doneToday": int(row.get("done_today") or 0),
        "announcements": int(announcements.get("n") or 0),
    }


async def _maybe_send_digest() -> None:
    cfg = _load()
    url = str(cfg.get("webhookUrl") or "")
    if not (cfg.get("enabled") and cfg.get("dailyDigest") and url):
        return
    now = datetime.now(_TZ)
    today = now.date().isoformat()
    if now.strftime("%H:%M") < str(cfg.get("digestTime") or "08:30"):
        return
    if str(cfg.get("lastDigestDate") or "") == today:
        return
    stats = _digest_stats()
    text = (
        f"## LabSpace 每日任务摘要\n> {now.strftime('%Y-%m-%d')}\n\n"
        f"- 今日到期：**{stats['dueToday']}** 项\n"
        f"- 已逾期：**{stats['overdue']}** 项\n"
        f"- 进行中：**{stats['active']}** 项\n"
        f"- 今日完成：**{stats['doneToday']}** 项\n"
        f"- 今日公告：**{stats['announcements']}** 条\n\n"
        f"[打开工作台]({settings.public_url}/workbench)"
    )
    ok, detail = await _post_markdown(url, text)
    if not ok:
        log.warning("wecom digest push failed: %s", detail)
    # 无论成功与否都按日去重，避免企业微信故障时每分钟重试刷日志。
    cfg["lastDigestDate"] = today
    _save(cfg)


async def digest_loop() -> None:
    while True:
        await asyncio.sleep(60)
        try:
            await _maybe_send_digest()
        except Exception as exc:  # noqa: BLE001 - 后台摘要失败不影响门户
            log.warning("wecom digest loop: %s", exc)


class WeComConfig(BaseModel):
    enabled: bool = False
    webhookUrl: str = Field(default="", max_length=500)
    announcements: bool = True
    dailyDigest: bool = False
    dailyPapers: bool = False
    trainingAlerts: bool = False
    serviceAlerts: bool = False
    digestTime: str = Field(default="08:30", pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    appEnabled: bool = False
    corpId: str = Field(default="", max_length=128)
    corpSecret: str = Field(default="", max_length=256)
    agentId: int = Field(default=0, ge=0, le=2_147_483_647)
    botEnabled: bool = False
    botId: str = Field(default="", max_length=128)
    botSecret: str = Field(default="", max_length=256)


class PaperNotifyItem(BaseModel):
    title: str = Field(min_length=1, max_length=300)
    journal: str = Field(default="", max_length=120)
    url: str = Field(default="", max_length=500)


class PaperNotifyRequest(BaseModel):
    date: str = Field(default="", max_length=32)
    items: list[PaperNotifyItem] = Field(min_length=1, max_length=12)
    portalUrl: str = Field(default="", max_length=500)


class TrainingNotifyRequest(BaseModel):
    courseCode: str = Field(min_length=1, max_length=64)
    labTitle: str = Field(min_length=1, max_length=200)
    deadline: str = Field(min_length=1, max_length=64)
    summary: str = Field(default="", max_length=600)


class ServiceAlertRequest(BaseModel):
    serviceName: str = Field(min_length=1, max_length=120)
    status: str = Field(min_length=1, max_length=32)
    detail: str = Field(min_length=1, max_length=800)


class AppTestRequest(BaseModel):
    touser: str = Field(min_length=1, max_length=256)
    content: str = Field(default="## LabSpace 自建应用测试\n已成功通过企业微信自建应用发送定向通知。", max_length=1500)


@router.get("")
async def get_wecom_config(_admin: dict[str, Any] = Depends(require_admin)) -> dict[str, Any]:
    return _public(_load())


@router.put("")
async def update_wecom_config(
    body: WeComConfig,
    admin: dict[str, Any] = Depends(require_admin),
    _csrf: None = Depends(require_csrf),
) -> dict[str, Any]:
    cfg = _load()
    url = body.webhookUrl.strip()
    if "****" in url:
        # 界面拿到的是脱敏地址：原样保存时必须保留真实密钥，而不是写入星号。
        url = str(cfg.get("webhookUrl") or "")
    if url:
        try:
            url = validate_webhook_url(url)
        except WeComError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
    if (body.enabled or body.dailyDigest or body.dailyPapers or body.trainingAlerts or body.serviceAlerts) and not url:
        raise HTTPException(status_code=400, detail="启用通知前请先填写企业微信群机器人 Webhook 地址")

    corp_secret = body.corpSecret.strip()
    if corp_secret == "****":
        corp_secret = str(cfg.get("corpSecret") or "")
    bot_secret = body.botSecret.strip()
    if bot_secret == "****":
        bot_secret = str(cfg.get("botSecret") or "")

    if body.appEnabled and not (body.corpId.strip() and corp_secret and body.agentId > 0):
        raise HTTPException(status_code=400, detail="启用自建应用推送需填写 CorpID、CorpSecret 与有效的 AgentID")
    if body.botEnabled and not (body.botId.strip() and bot_secret):
        raise HTTPException(status_code=400, detail="启用智能机器人长连接需填写 BotID 与 BotSecret")

    new_cfg = {
        "enabled": bool(body.enabled),
        "webhookUrl": url,
        "announcements": bool(body.announcements),
        "dailyDigest": bool(body.dailyDigest),
        "dailyPapers": bool(body.dailyPapers),
        "trainingAlerts": bool(body.trainingAlerts),
        "serviceAlerts": bool(body.serviceAlerts),
        "digestTime": body.digestTime,
        "lastDigestDate": str(cfg.get("lastDigestDate") or ""),
        "appEnabled": bool(body.appEnabled),
        "corpId": body.corpId.strip(),
        "corpSecret": corp_secret,
        "agentId": int(body.agentId),
        "botEnabled": bool(body.botEnabled),
        "botId": body.botId.strip(),
        "botSecret": bot_secret,
    }
    _save(new_cfg)
    log.info(
        "wecom config saved by %s (enabled=%s digest=%s app=%s bot=%s)",
        admin.get("name") or admin.get("email"),
        new_cfg["enabled"],
        new_cfg["dailyDigest"],
        new_cfg["appEnabled"],
        new_cfg["botEnabled"],
    )
    return _public(new_cfg)


@router.post("/notify/papers")
async def notify_daily_papers(
    body: PaperNotifyRequest,
    _admin: dict[str, Any] = Depends(require_admin),
    _csrf: None = Depends(require_csrf),
) -> dict[str, Any]:
    cfg = _load()
    url = str(cfg.get("webhookUrl") or "")
    if not url:
        raise HTTPException(status_code=400, detail="请先配置企业微信群机器人 Webhook 地址")
    date_str = body.date.strip() or datetime.now(_TZ).strftime("%Y-%m-%d")
    portal = body.portalUrl.strip() or f"{settings.public_url}/literature"
    md = format_daily_papers_markdown(date_str, [it.model_dump() for it in body.items], portal_url=portal)
    ok, detail = await _post_markdown(url, md)
    if not ok:
        raise HTTPException(status_code=502, detail=detail)
    return {"ok": True, "count": len(body.items[:8])}


@router.post("/notify/training")
async def notify_training_deadline(
    body: TrainingNotifyRequest,
    _admin: dict[str, Any] = Depends(require_admin),
    _csrf: None = Depends(require_csrf),
) -> dict[str, Any]:
    cfg = _load()
    url = str(cfg.get("webhookUrl") or "")
    if not url:
        raise HTTPException(status_code=400, detail="请先配置企业微信群机器人 Webhook 地址")
    md = format_training_notice_markdown(body.courseCode, body.labTitle, body.deadline, body.summary)
    ok, detail = await _post_markdown(url, md)
    if not ok:
        raise HTTPException(status_code=502, detail=detail)
    return {"ok": True}


@router.post("/notify/alert")
async def notify_service_alert(
    body: ServiceAlertRequest,
    _admin: dict[str, Any] = Depends(require_admin),
    _csrf: None = Depends(require_csrf),
) -> dict[str, Any]:
    cfg = _load()
    url = str(cfg.get("webhookUrl") or "")
    if not url:
        raise HTTPException(status_code=400, detail="请先配置企业微信群机器人 Webhook 地址")
    md = format_service_alert_markdown(body.serviceName, body.status, body.detail)
    ok, detail = await _post_markdown(url, md)
    if not ok:
        raise HTTPException(status_code=502, detail=detail)
    return {"ok": True}


@router.post("/app/test")
async def test_wecom_app(
    body: AppTestRequest,
    _admin: dict[str, Any] = Depends(require_admin),
    _csrf: None = Depends(require_csrf),
) -> dict[str, Any]:
    cfg = _load()
    corp_id = str(cfg.get("corpId") or "")
    corp_secret = str(cfg.get("corpSecret") or "")
    agent_id = int(cfg.get("agentId") or 0)
    if not (corp_id and corp_secret and agent_id > 0):
        raise HTTPException(status_code=400, detail="请先配置自建应用 CorpID、CorpSecret 与 AgentID")
    client = WeComAppClient(corp_id, corp_secret, agent_id)
    try:
        res = await client.send_app_markdown(body.touser.strip(), redact_sensitive_text(body.content))
    except (WeComError, httpx.HTTPError) as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    return {"ok": True, "msgid": res.get("msgid", "")}


@router.post("/test")
async def test_wecom_webhook(
    _admin: dict[str, Any] = Depends(require_admin),
    _csrf: None = Depends(require_csrf),
) -> dict[str, Any]:
    cfg = _load()
    url = str(cfg.get("webhookUrl") or "")
    if not url:
        raise HTTPException(status_code=400, detail="请先保存 Webhook 地址")
    now = datetime.now(_TZ).strftime("%Y-%m-%d %H:%M")
    text = (
        "## LabSpace 连接测试\n"
        f"> {now}\n\n"
        "如果你看到这条消息，说明企业微信群机器人已经和 LabSpace 打通。"
    )
    ok, detail = await _post_markdown(url, text)
    if not ok:
        raise HTTPException(status_code=502, detail=detail)
    return {"ok": True, "detail": "测试消息已发送到企业微信群"}


# ------------------------------------------------------------------ v2026.12.0 企业微信扩展能力
import time
from dataclasses import dataclass
from urllib.parse import parse_qs, urlsplit

WECOM_API_HOST = "qyapi.weixin.qq.com"
WECOM_API_BASE = f"https://{WECOM_API_HOST}"
WECOM_WEBHOOK_PATH = "/cgi-bin/webhook/send"


class WeComError(RuntimeError):
    """企业微信接口调用或校验异常。"""

    def __init__(self, message: str, *, errcode: int | None = None) -> None:
        super().__init__(message)
        self.errcode = errcode


def validate_webhook_url(raw_url: str) -> str:
    """校验企业微信群机器人 Webhook URL，防止 SSRF 与协议降级。"""
    url = (raw_url or "").strip()
    if not url:
        raise WeComError("企业微信 Webhook URL 不能为空")
    parsed = urlsplit(url)
    if parsed.scheme != "https":
        raise WeComError("企业微信 Webhook 必须使用 https 协议")
    if (parsed.hostname or "").lower() != WECOM_API_HOST:
        raise WeComError(f"企业微信 Webhook 仅允许访问 {WECOM_API_HOST}")
    if parsed.port not in (None, 443):
        raise WeComError("企业微信 Webhook 不允许自定义端口")
    if parsed.path != WECOM_WEBHOOK_PATH:
        raise WeComError(f"企业微信 Webhook 路径必须为 {WECOM_WEBHOOK_PATH}")
    keys = parse_qs(parsed.query).get("key") or []
    key = keys[0].strip() if keys else ""
    if not key or len(key) < 8:
        raise WeComError("企业微信 Webhook 缺少有效的 key 参数")
    return f"https://{WECOM_API_HOST}{WECOM_WEBHOOK_PATH}?key={key}"


def _check_wecom_payload(data: dict[str, Any]) -> dict[str, Any]:
    """依据官方文档 path/90664：errcode 存在且非 0 即判为失败。"""
    errcode = data.get("errcode")
    if errcode is not None and int(errcode) != 0:
        errmsg = str(data.get("errmsg") or "unknown error")
        raise WeComError(f"企业微信接口错误 ({errcode}): {errmsg}", errcode=int(errcode))
    return data


async def send_webhook_markdown(
    webhook_url: str,
    content: str,
    *,
    timeout: float = 10.0,
    client: httpx.AsyncClient | None = None,
) -> dict[str, Any]:
    """通过群机器人 Webhook 发送 Markdown 消息（单条上限 4096 字节）。"""
    safe_url = validate_webhook_url(webhook_url)
    content = redact_sensitive_text(content or "")
    encoded = content.encode("utf-8")
    if len(encoded) > 4096:
        content = encoded[:4080].decode("utf-8", errors="ignore") + "\n…"
    payload = {"msgtype": "markdown", "markdown": {"content": content}}
    if client is not None:
        resp = await client.post(safe_url, json=payload, timeout=timeout)
        resp.raise_for_status()
        return _check_wecom_payload(resp.json())
    async with httpx.AsyncClient(timeout=timeout) as ac:
        resp = await ac.post(safe_url, json=payload)
        resp.raise_for_status()
        return _check_wecom_payload(resp.json())


async def send_webhook_text(
    webhook_url: str,
    content: str,
    *,
    mentioned_list: list[str] | None = None,
    timeout: float = 10.0,
    client: httpx.AsyncClient | None = None,
) -> dict[str, Any]:
    """通过群机器人 Webhook 发送纯文本消息（支持 @ 成员 userid 或 @all）。"""
    safe_url = validate_webhook_url(webhook_url)
    payload: dict[str, Any] = {
        "msgtype": "text",
        "text": {"content": redact_sensitive_text(content or "")[:2048]},
    }
    if mentioned_list:
        payload["text"]["mentioned_list"] = mentioned_list
    if client is not None:
        resp = await client.post(safe_url, json=payload, timeout=timeout)
        resp.raise_for_status()
        return _check_wecom_payload(resp.json())
    async with httpx.AsyncClient(timeout=timeout) as ac:
        resp = await ac.post(safe_url, json=payload)
        resp.raise_for_status()
        return _check_wecom_payload(resp.json())


# ------------------------------------------------------------------ 实验室场景消息模板


def format_daily_papers_markdown(date_str: str, items: list[dict[str, str]], portal_url: str = "") -> str:
    """格式化「每日论文精选」企微群播报 Markdown。"""
    lines = [f"### D509 每日论文精选（{date_str}）"]
    for idx, it in enumerate(items[:8], start=1):
        title = (it.get("title") or "未命名文献").strip()
        journal = (it.get("journal") or "").strip()
        url = (it.get("url") or "").strip()
        suffix = f" · `{journal}`" if journal else ""
        if url.startswith(("http://", "https://")):
            lines.append(f"{idx}. [{title}]({url}){suffix}")
        else:
            lines.append(f"{idx}. {title}{suffix}")
    if portal_url:
        lines.append(f"\n> 查看完整摘要与文献库：[打开 LabSpace]({portal_url})")
    return "\n".join(lines)


def format_training_notice_markdown(
    course_code: str,
    lab_title: str,
    deadline: str,
    summary: str = "",
) -> str:
    """格式化「生信实训平台」课程/作业截止通知 Markdown。"""
    lines = [
        f"### 生信实训提醒 · `{course_code}`",
        f"- 实验任务：**{lab_title}**",
        f"- 截止时间：<font color=\"warning\">{deadline}</font>",
    ]
    if summary:
        lines.append(f"- 说明：{summary}")
    return "\n".join(lines)


def format_service_alert_markdown(service_name: str, status: str, detail: str) -> str:
    """格式化 Podman 容器/备份巡检告警 Markdown。"""
    color = "warning" if status.lower() in ("down", "degraded", "stale", "error") else "info"
    return (
        f"### LabSpace 运维巡检通知\n"
        f"- 组件：**{service_name}**\n"
        f"- 状态：<font color=\"{color}\">{status}</font>\n"
        f"- 详情：{detail}"
    )


# ------------------------------------------------------------------ 自建应用客户端


@dataclass
class _TokenCache:
    token: str = ""
    expires_at: float = 0.0


class WeComAppClient:
    """企业微信内部自建应用客户端（access_token 自动缓存 + 应用消息推送）。"""

    def __init__(
        self,
        corp_id: str,
        corp_secret: str,
        agent_id: int,
        *,
        timeout: float = 10.0,
    ) -> None:
        self.corp_id = corp_id.strip()
        self.corp_secret = corp_secret.strip()
        self.agent_id = int(agent_id)
        self.timeout = timeout
        self._cache = _TokenCache()
        self._lock = asyncio.Lock()

    async def get_access_token(self, *, client: httpx.AsyncClient | None = None, force: bool = False) -> str:
        """获取并缓存 access_token（提前 300s 刷新，遵循 path/90664 频率要求）。"""
        now = time.time()
        if not force and self._cache.token and now < self._cache.expires_at:
            return self._cache.token
        async with self._lock:
            now = time.time()
            if not force and self._cache.token and now < self._cache.expires_at:
                return self._cache.token
            url = f"{WECOM_API_BASE}/cgi-bin/gettoken"
            params = {"corpid": self.corp_id, "corpsecret": self.corp_secret}
            if client is not None:
                resp = await client.get(url, params=params, timeout=self.timeout)
                resp.raise_for_status()
                data = _check_wecom_payload(resp.json())
            else:
                async with httpx.AsyncClient(timeout=self.timeout) as ac:
                    resp = await ac.get(url, params=params)
                    resp.raise_for_status()
                    data = _check_wecom_payload(resp.json())
            token = str(data.get("access_token") or "")
            if not token:
                raise WeComError("企业微信返回空的 access_token")
            expires_in = int(data.get("expires_in") or 7200)
            self._cache = _TokenCache(token=token, expires_at=time.time() + max(60, expires_in - 300))
            return token

    async def send_app_markdown(
        self,
        touser: str,
        content: str,
        *,
        client: httpx.AsyncClient | None = None,
    ) -> dict[str, Any]:
        """向指定成员（touser 为 `|` 分隔的 userid，如 `zhangsan|lisi`）发送应用 Markdown 消息。"""
        token = await self.get_access_token(client=client)
        url = f"{WECOM_API_BASE}/cgi-bin/message/send"
        payload = {
            "touser": touser,
            "msgtype": "markdown",
            "agentid": self.agent_id,
            "markdown": {"content": (content or "")[:4096]},
        }
        if client is not None:
            resp = await client.post(url, params={"access_token": token}, json=payload, timeout=self.timeout)
            resp.raise_for_status()
            return _check_wecom_payload(resp.json())
        async with httpx.AsyncClient(timeout=self.timeout) as ac:
            resp = await ac.post(url, params={"access_token": token}, json=payload)
            resp.raise_for_status()
            return _check_wecom_payload(resp.json())


# ------------------------------------------------------------------ 智能机器人长连接帧（path/101463）


def build_aibot_subscribe_frame(bot_id: str, secret: str, req_id: str) -> dict[str, Any]:
    """构造智能机器人 WebSocket 长连接建连认证帧（无需公网 IP）。"""
    return {
        "cmd": "aibot_subscribe",
        "headers": {"req_id": req_id},
        "body": {"bot_id": bot_id.strip(), "secret": secret.strip()},
    }


def build_aibot_stream_reply_frame(
    req_id: str,
    stream_id: str,
    content: str,
    *,
    finish: bool = False,
) -> dict[str, Any]:
    """构造智能机器人流式回复帧（对接 AgentScope 2.0.12 SSE 输出）。"""
    return {
        "cmd": "aibot_respond_msg",
        "headers": {"req_id": req_id},
        "body": {
            "msgtype": "stream",
            "stream": {
                "id": stream_id,
                "finish": bool(finish),
                "content": content,
            },
        },
    }


class WeComAIBotBridge:
    """企业微信智能机器人长连接帧调度器（path/101463，对接 AgentScope 流式回答）。"""

    def __init__(self, bot_id: str, secret: str, reply_fn: Any) -> None:
        self.bot_id = bot_id.strip()
        self.secret = secret.strip()
        self.reply_fn = reply_fn

    def subscribe_frame(self, req_id: str) -> dict[str, Any]:
        return build_aibot_subscribe_frame(self.bot_id, self.secret, req_id)

    async def handle_frame(self, frame: dict[str, Any]) -> list[dict[str, Any]]:
        """解析下行帧并生成待发送的回复帧列表（支持流式增量帧）。"""
        cmd = str(frame.get("cmd") or "")
        headers = frame.get("headers") if isinstance(frame.get("headers"), dict) else {}
        body = frame.get("body") if isinstance(frame.get("body"), dict) else {}
        req_id = str(headers.get("req_id") or "")
        if not req_id:
            return []

        if cmd == "aibot_event_callback":
            event = body.get("event") if isinstance(body.get("event"), dict) else {}
            if event.get("eventtype") == "enter_chat":
                return [
                    build_aibot_stream_reply_frame(
                        req_id,
                        f"welcome-{req_id}",
                        "你好，我是 D509 LabSpace 科研助手。你可以直接向我提问文献、生信流程或实验记录相关问题。",
                        finish=True,
                    )
                ]
            return []

        if cmd == "aibot_msg_callback":
            sender = body.get("from") if isinstance(body.get("from"), dict) else {}
            userid = str(sender.get("userid") or "")
            text_obj = body.get("text") if isinstance(body.get("text"), dict) else {}
            prompt = str(text_obj.get("content") or "").strip()
            if not prompt:
                return []
            stream_id = f"stream-{req_id}"
            frames: list[dict[str, Any]] = []
            acc = ""
            async for chunk in self.reply_fn(userid, prompt):
                acc += redact_sensitive_text(str(chunk))
                frames.append(build_aibot_stream_reply_frame(req_id, stream_id, acc[:4000], finish=False))
            frames.append(build_aibot_stream_reply_frame(req_id, stream_id, (acc or "未获取到有效回复。")[:4000], finish=True))
            return frames

        return []
