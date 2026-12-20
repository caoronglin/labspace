"""企业微信集成模块单元测试（v2026.12.0）：SSRF 防护、Token 缓存、错误码判定与长连接帧协议。"""
from __future__ import annotations

import httpx
import pytest

from app import wecom


@pytest.mark.parametrize(
    "bad_url",
    [
        "",
        "http://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=12345678",
        "https://127.0.0.1/cgi-bin/webhook/send?key=12345678",
        "https://169.254.169.254/latest/meta-data/?key=12345678",
        "https://evil.example.com/cgi-bin/webhook/send?key=12345678",
        "https://qyapi.weixin.qq.com:8443/cgi-bin/webhook/send?key=12345678",
        "https://qyapi.weixin.qq.com/cgi-bin/other?key=12345678",
        "https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=short",
        "https://qyapi.weixin.qq.com/cgi-bin/webhook/send",
    ],
)
def test_validate_webhook_url_blocks_ssrf_and_invalid(bad_url: str):
    with pytest.raises(wecom.WeComError):
        wecom.validate_webhook_url(bad_url)


def test_validate_webhook_url_accepts_official_endpoint():
    clean = wecom.validate_webhook_url(
        "https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=abcd1234-ef56-7890"
    )
    assert clean == "https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=abcd1234-ef56-7890"


@pytest.mark.anyio
async def test_webhook_send_and_errcode_handling():
    calls: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(request)
        if b"fail" in request.content:
            return httpx.Response(200, json={"errcode": 93000, "errmsg": "invalid webhook url"})
        return httpx.Response(200, json={"errcode": 0, "errmsg": "ok"})

    transport = httpx.MockTransport(handler)
    async with httpx.AsyncClient(transport=transport) as client:
        res = await wecom.send_webhook_markdown(
            "https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=testkey-0001",
            "### 测试消息",
            client=client,
        )
        assert res["errcode"] == 0

        with pytest.raises(wecom.WeComError) as exc:
            await wecom.send_webhook_text(
                "https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=testkey-0001",
                "trigger fail",
                client=client,
            )
        assert exc.value.errcode == 93000
    assert len(calls) == 2


@pytest.mark.anyio
async def test_app_client_caches_access_token():
    token_hits = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal token_hits
        if request.url.path == "/cgi-bin/gettoken":
            token_hits += 1
            return httpx.Response(200, json={"errcode": 0, "access_token": "tok-cached-1", "expires_in": 7200})
        if request.url.path == "/cgi-bin/message/send":
            assert request.url.params.get("access_token") == "tok-cached-1"
            return httpx.Response(200, json={"errcode": 0, "errmsg": "ok", "msgid": "m1"})
        return httpx.Response(404)

    app_client = wecom.WeComAppClient("ww-corp", "sec-123", 1000002)
    transport = httpx.MockTransport(handler)
    async with httpx.AsyncClient(transport=transport) as client:
        await app_client.send_app_markdown("student01", "第一条通知", client=client)
        await app_client.send_app_markdown("student02", "第二条通知", client=client)
    # 两次发送仅调用一次 gettoken，命中缓存
    assert token_hits == 1


def test_formatters_and_aibot_frames():
    md = wecom.format_daily_papers_markdown(
        "2026-12-05",
        [{"title": "Maize ZmRA3 Structure", "journal": "Nature Plants", "url": "https://doi.org/10.1000/test"}],
        portal_url="https://lab.example/literature",
    )
    assert "Maize ZmRA3 Structure" in md and "Nature Plants" in md

    train_md = wecom.format_training_notice_markdown("BIO-RNASEQ-101", "fastp 质控", "2026-12-10 23:59")
    assert "BIO-RNASEQ-101" in train_md and "fastp 质控" in train_md

    sub = wecom.build_aibot_subscribe_frame("bot-1", "sec-1", "req-1")
    assert sub["cmd"] == "aibot_subscribe" and sub["body"]["bot_id"] == "bot-1"

    rep = wecom.build_aibot_stream_reply_frame("req-1", "s-1", "正在分析序列...", finish=False)
    assert rep["cmd"] == "aibot_respond_msg" and rep["body"]["stream"]["finish"] is False


def test_redact_sensitive_text_strips_secrets():
    sample = (
        "JWT eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJhZG1pbiJ9.abcdef1234567890 "
        "and postgresql://lab:secret@10.89.0.1:5432/labspace "
        "-----BEGIN PRIVATE KEY-----\nSECRETKEYDATA\n-----END PRIVATE KEY-----"
    )
    cleaned = wecom.redact_sensitive_text(sample)
    assert "abcdef1234567890" not in cleaned
    assert "secret@10.89.0.1" not in cleaned
    assert "SECRETKEYDATA" not in cleaned
    assert cleaned.count("[REDACTED]") == 3


@pytest.mark.anyio
async def test_aibot_bridge_streaming_and_welcome():
    async def fake_reply(userid: str, prompt: str):
        yield f"收到 {userid}："
        yield f"分析 {prompt} 完成"

    bridge = wecom.WeComAIBotBridge("bot-d509", "bot-sec", fake_reply)
    sub = bridge.subscribe_frame("req-0")
    assert sub["cmd"] == "aibot_subscribe" and sub["body"]["bot_id"] == "bot-d509"

    welcome = await bridge.handle_frame(
        {
            "cmd": "aibot_event_callback",
            "headers": {"req_id": "req-welcome"},
            "body": {"event": {"eventtype": "enter_chat"}},
        }
    )
    assert len(welcome) == 1 and welcome[0]["body"]["stream"]["finish"] is True

    stream_frames = await bridge.handle_frame(
        {
            "cmd": "aibot_msg_callback",
            "headers": {"req_id": "req-msg-1"},
            "body": {"from": {"userid": "zhangsan"}, "text": {"content": "ZmRA3 蛋白结构"}},
        }
    )
    assert len(stream_frames) == 3
    assert stream_frames[0]["body"]["stream"]["finish"] is False
    assert stream_frames[1]["body"]["stream"]["finish"] is False
    assert stream_frames[2]["body"]["stream"]["finish"] is True
    assert "ZmRA3 蛋白结构" in stream_frames[2]["body"]["stream"]["content"]


@pytest.mark.anyio
async def test_admin_wecom_put_blocks_ssrf_and_preserves_secrets(monkeypatch):
    saved: dict = {}
    monkeypatch.setattr(wecom, "_load", lambda: dict(wecom.DEFAULT_CONFIG, **saved))
    monkeypatch.setattr(wecom, "_save", lambda cfg: saved.update(cfg))

    admin = {"sub": "admin", "name": "Admin"}

    # 1. SSRF URL rejected with 400
    with pytest.raises(wecom.HTTPException) as exc:
        await wecom.update_wecom_config(
            wecom.WeComConfig(enabled=True, webhookUrl="http://127.0.0.1:8122/internal"),
            admin=admin,
            _csrf=None,
        )
    assert exc.value.status_code == 400

    # 2. Valid config saved & secrets masked in response
    res = await wecom.update_wecom_config(
        wecom.WeComConfig(
            enabled=True,
            webhookUrl="https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=valid-secret-key",
            dailyPapers=True,
            appEnabled=True,
            corpId="ww-corp-1",
            corpSecret="corp-sec-xyz",
            agentId=1000002,
            botEnabled=True,
            botId="bot-1",
            botSecret="bot-sec-xyz",
        ),
        admin=admin,
        _csrf=None,
    )
    assert res["configured"] is True and res["appConfigured"] is True and res["botConfigured"] is True
    assert "valid-secret-key" not in res["webhookUrl"]
    assert res["corpSecret"] == "****" and res["botSecret"] == "****"

    # 3. Re-saving with masked secrets preserves real credentials
    await wecom.update_wecom_config(
        wecom.WeComConfig(
            enabled=True,
            webhookUrl=res["webhookUrl"],
            appEnabled=True,
            corpId="ww-corp-1",
            corpSecret="****",
            agentId=1000002,
            botEnabled=True,
            botId="bot-1",
            botSecret="****",
        ),
        admin=admin,
        _csrf=None,
    )
    assert saved["webhookUrl"].endswith("key=valid-secret-key")
    assert saved["corpSecret"] == "corp-sec-xyz"
    assert saved["botSecret"] == "bot-sec-xyz"
