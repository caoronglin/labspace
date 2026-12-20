"""`/api/biotools/*` 的门户侧代理（Golang 原生计算引擎优先 + 性能队列 + Python 容器平滑回退）。

架构演进（对标 TBtools Java 工具箱的 Golang 原生加速）：
- 对 23 个高频 TBtools / BioXMD / OpenCloning / NGS / Sanger 模块与 3 个二进制上传端点，
  门户优先路由到本机 LabGo (`/v1/biotools/*`) 的纯 Go 并发引擎（零 JVM、零 CGO、Goroutine 并行计算）；
- 性能队列 (`/api/biotools/jobs*`) 直连 LabGo 有界优先级 Worker Pool，按登录用户 ID
  实施防 IDOR 越权隔离与逐用户令牌桶限流；
- 响应头统一标注 `X-BioTools-Engine: labgo-golang` 或 `python-biotools` 并附加安全响应头；
- 429（速率/队列背压）与 413（解压/上传体积上限）严格透传不绕过；仅当 LabGo 暂未启动或网络抖动时，
  1.0s 连接快速失败 + 8s 熔断，自动平滑回退到独立 `biotools` 容器，保障全站高可用。
"""
from __future__ import annotations

import json
import time
from typing import Any

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.responses import StreamingResponse

from .config import settings
from .security import require_csrf, require_user, verify_csrf

router = APIRouter(prefix="/api/biotools", tags=["biotools"])

#: Python 生信容器超时：比对/建树可能算几秒，给足时间。
_TIMEOUT = httpx.Timeout(60.0, connect=5.0)

#: LabGo 原生引擎超时：同机/网桥直连，连接快速失败以便立即回退。
_GO_TIMEOUT = httpx.Timeout(30.0, connect=1.0)
_GO_CIRCUIT_COOLDOWN_SEC = 8.0
_GO_UNREACHABLE_UNTIL = 0.0

#: 由 LabGo 原生 Golang 并发引擎优先加速的 23 个生信计算模块路径。
GO_NATIVE_PATHS: frozenset[str] = frozenset(
    {
        "tbtools/fasta-extract",
        "tbtools/fasta-stats",
        "tbtools/fasta-manipulate",
        "tbtools/promoter-extract",
        "tbtools/gff3-extract",
        "tbtools/motif-scan",
        "tbtools/protein-batch",
        "tbtools/table-merge",
        "tbtools/venn-sets",
        "tbtools/enrichment-ora",
        "tbtools/expr-normalize",
        "tbtools/mcscanx-collinearity",
        "tbtools/kaks-calc",
        "tbtools/gene-structure-viz",
        "tbtools/phylo-tree",
        "bioxmd/pdb-stats",
        "bioxmd/xvg-analyze",
        "cloning/parse-gjson",
        "cloning/simulate",
        "cloning/virtual-gel",
        "ngs/fastq-stream",
        "sanger/align-trace",
        "cloning/ai-design",
    }
)

#: LabGo 二进制 Multipart 流式上传直通路径（.fastq.gz / SnapGene .dna / Sanger .ab1）。
GO_UPLOAD_PATHS: frozenset[str] = frozenset(
    {
        "ngs/fastq-upload",
        "cloning/snapgene-upload",
        "sanger/ab1-upload",
    }
)

_SEC_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "no-store",
}


def reset_go_circuit_breaker() -> None:
    """重置 LabGo 生信引擎熔断状态（单测或运维恢复时调用）。"""
    global _GO_UNREACHABLE_UNTIL
    _GO_UNREACHABLE_UNTIL = 0.0


def _upstream_url(path: str) -> str:
    """拼出 Python 生信上游地址；未配置时给可行动的 503（而不是 500 堆栈）。"""
    base = (settings.biotools_url or "").rstrip("/")
    if not base:
        raise HTTPException(status_code=503, detail="生信工具服务未配置（LABSPACE_BIOTOOLS_URL）")
    return f"{base}/api/biotools/{path.lstrip('/')}"


def _labgo_url(path: str) -> str:
    base = (settings.labgo_base or "").rstrip("/")
    return f"{base}/v1/biotools/{path.lstrip('/')}" if base else ""


def _user_identity(user: dict[str, Any] | None) -> tuple[str, bool]:
    if not user:
        return "", False
    uid = str(user.get("id") or user.get("sub") or user.get("username") or "").strip()
    roles = user.get("roles") or []
    is_admin = bool(
        user.get("is_admin")
        or user.get("isAdmin")
        or user.get("is_super_admin")
        or user.get("isSuperAdmin")
        or ("lab-admin" in roles)
        or ("admin" in roles)
    )
    return uid, is_admin


def _labgo_auth_headers(request: Request | None = None, user: dict[str, Any] | None = None) -> dict[str, str]:
    """构造发往 LabGo 的鉴权请求头：通过内部服务令牌并附带门户已校验的真实用户身份。"""
    headers: dict[str, str] = {}
    token = (settings.service_token or "").strip()
    if token:
        headers["X-Lab-Service-Token"] = token
    uid, is_admin = _user_identity(user)
    if uid:
        headers["X-Lab-Actor-ID"] = uid
        if is_admin:
            headers["X-Lab-Actor-Admin"] = "1"
    if request is not None:
        if not token:
            auth = request.headers.get("authorization")
            if auth:
                headers["authorization"] = auth
            cookie = request.headers.get("cookie")
            if cookie:
                headers["cookie"] = cookie
        content_type = request.headers.get("content-type")
        if content_type:
            headers["content-type"] = content_type
        accept = request.headers.get("accept")
        if accept:
            headers["accept"] = accept
    return headers


def _extract_error_detail(resp: httpx.Response, fallback: str) -> str:
    try:
        err_obj = resp.json()
        if isinstance(err_obj, dict):
            return str(err_obj.get("detail") or err_obj.get("error") or fallback)
    except Exception:  # noqa: BLE001
        pass
    return resp.text[:300] or fallback


# 注意顺序：FastAPI 按注册顺序匹配，`/{path:path}` 会把 /health、/engine 与 /jobs 吃掉，
# 所以具体路由必须注册在 catch-all 之前。
@router.get("/health", include_in_schema=False)
async def proxy_health(user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    """代理层的自检：上游连不上时这里也返回 503，便于运维定位是哪一段坏了。"""
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(5.0, connect=3.0)) as client:
            resp = await client.get(f"{(settings.biotools_url or '').rstrip('/')}/health")
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=503, detail="生信工具服务不可用") from exc
    return {"ok": resp.status_code == 200, "upstream": resp.json() if resp.status_code == 200 else resp.text[:200]}


@router.get("/engine")
async def engine_status(
    request: Request,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    """探测 Golang 原生生信计算引擎（LabGo）在线状态、并行算力与性能队列元数据。"""
    global _GO_UNREACHABLE_UNTIL
    url = _labgo_url("meta")
    if not url:
        return {
            "engine": "python-biotools",
            "golang_online": False,
            "native_modules": sorted(GO_NATIVE_PATHS),
            "info": None,
            "queue": None,
        }
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(2.5, connect=1.0)) as client:
            resp = await client.get(url, headers=_labgo_auth_headers(request, user))
        if resp.status_code == 200:
            _GO_UNREACHABLE_UNTIL = 0.0
            payload = resp.json()
            return {
                "engine": "labgo-golang",
                "golang_online": True,
                "native_modules": sorted(GO_NATIVE_PATHS),
                "info": payload.get("info") if isinstance(payload, dict) else None,
                "queue": payload.get("queue") if isinstance(payload, dict) else None,
            }
    except httpx.HTTPError:
        _GO_UNREACHABLE_UNTIL = time.monotonic() + _GO_CIRCUIT_COOLDOWN_SEC
    return {
        "engine": "python-biotools",
        "golang_online": False,
        "native_modules": sorted(GO_NATIVE_PATHS),
        "info": None,
        "queue": None,
    }


async def _forward_labgo_jobs(subpath: str, request: Request, user: dict[str, Any]) -> Response:
    """将性能队列 API（/api/biotools/jobs*）直连至 LabGo 有界优先级并发队列。"""
    url = _labgo_url(subpath)
    if not url:
        raise HTTPException(status_code=503, detail="Golang 性能队列服务未配置（LABSPACE_LABGO_BASE）")
    body = await request.body() if request.method not in ("GET", "HEAD") else b""
    headers = _labgo_auth_headers(request, user)
    try:
        async with httpx.AsyncClient(timeout=_GO_TIMEOUT) as client:
            go_resp = await client.request(
                request.method,
                url,
                params=list(request.query_params.multi_items()),
                content=body or None,
                headers=headers,
            )
    except httpx.HTTPError as exc:
        raise HTTPException(
            status_code=503,
            detail="Golang 性能队列暂不可用，请切换到「即时计算」或稍后重试",
        ) from exc

    resp_headers = {"X-BioTools-Engine": "labgo-golang", **_SEC_HEADERS}
    if go_resp.headers.get("retry-after"):
        resp_headers["Retry-After"] = go_resp.headers["retry-after"]

    if go_resp.status_code >= 400:
        detail = _extract_error_detail(go_resp, f"队列请求失败（HTTP {go_resp.status_code}）")
        return Response(
            content=json.dumps({"detail": detail}, ensure_ascii=False).encode("utf-8"),
            status_code=go_resp.status_code,
            media_type="application/json",
            headers=resp_headers,
        )
    return Response(
        content=go_resp.content,
        status_code=go_resp.status_code,
        media_type=go_resp.headers.get("content-type", "application/json"),
        headers=resp_headers,
    )


@router.get("/jobs", operation_id="biotools_jobs_list")
async def list_bio_jobs(
    request: Request,
    user: dict[str, Any] = Depends(require_user),
) -> Response:
    return await _forward_labgo_jobs("jobs", request, user)


@router.get("/jobs/metrics", operation_id="biotools_jobs_metrics")
async def bio_jobs_metrics(
    request: Request,
    user: dict[str, Any] = Depends(require_user),
) -> Response:
    return await _forward_labgo_jobs("jobs/metrics", request, user)


@router.post(
    "/jobs",
    operation_id="biotools_jobs_submit",
    dependencies=[Depends(require_csrf)],
)
async def submit_bio_job(
    request: Request,
    user: dict[str, Any] = Depends(require_user),
) -> Response:
    return await _forward_labgo_jobs("jobs", request, user)


@router.get("/jobs/{job_id}", operation_id="biotools_jobs_get")
async def get_bio_job(
    job_id: str,
    request: Request,
    user: dict[str, Any] = Depends(require_user),
) -> Response:
    return await _forward_labgo_jobs(f"jobs/{job_id}", request, user)


@router.post(
    "/jobs/{job_id}/cancel",
    operation_id="biotools_jobs_cancel",
    dependencies=[Depends(require_csrf)],
)
async def cancel_bio_job(
    job_id: str,
    request: Request,
    user: dict[str, Any] = Depends(require_user),
) -> Response:
    return await _forward_labgo_jobs(f"jobs/{job_id}/cancel", request, user)


async def _try_labgo(
    norm_path: str,
    request: Request,
    body: bytes,
    user: dict[str, Any] | None = None,
) -> Response | None:
    """对 23 个原生模块与 3 个上传路径优先走 LabGo Golang 引擎；不可达时返回 None 交由 Python 回退。"""
    global _GO_UNREACHABLE_UNTIL
    if request.method != "POST" or (norm_path not in GO_NATIVE_PATHS and norm_path not in GO_UPLOAD_PATHS):
        return None
    url = _labgo_url(norm_path)
    if not url:
        return None
    if time.monotonic() < _GO_UNREACHABLE_UNTIL:
        return None

    headers = _labgo_auth_headers(request, user)
    try:
        async with httpx.AsyncClient(timeout=_GO_TIMEOUT) as client:
            go_resp = await client.post(
                url,
                params=list(request.query_params.multi_items()),
                content=body or None,
                headers=headers,
            )
    except (httpx.ConnectError, httpx.ConnectTimeout, httpx.RemoteProtocolError):
        _GO_UNREACHABLE_UNTIL = time.monotonic() + _GO_CIRCUIT_COOLDOWN_SEC
        return None
    except httpx.HTTPError:
        return None

    _GO_UNREACHABLE_UNTIL = 0.0
    resp_headers = {"X-BioTools-Engine": "labgo-golang", **_SEC_HEADERS}
    if go_resp.headers.get("retry-after"):
        resp_headers["Retry-After"] = go_resp.headers["retry-after"]

    if go_resp.status_code == 200:
        media_type = go_resp.headers.get("content-type", "application/json")
        if len(go_resp.content) > 512 * 1024:
            return StreamingResponse(
                iter([go_resp.content]),
                status_code=200,
                media_type=media_type,
                headers=resp_headers,
            )
        return Response(
            content=go_resp.content,
            status_code=200,
            media_type=media_type,
            headers=resp_headers,
        )

    # 400 / 413（解压或体积超限）/ 429（速率限制）严格透传，绝不通过回退绕过安全策略
    if go_resp.status_code in (400, 413, 429):
        detail = _extract_error_detail(go_resp, "参数校验失败")
        return Response(
            content=json.dumps({"detail": detail}, ensure_ascii=False).encode("utf-8"),
            status_code=go_resp.status_code,
            media_type="application/json",
            headers=resp_headers,
        )

    # 401/403/404/5xx（例如未配置服务令牌或旧版 LabGo 未带 biotools 路由）时回退 Python
    return None


async def _forward(path: str, request: Request, user: dict[str, Any] | None = None) -> Response:
    """把请求优先路由至 LabGo Golang 引擎（白名单），否则原样转给 Python 生信服务。"""
    if request.method not in ("GET", "HEAD"):
        verify_csrf(request, request.headers.get("x-csrf-token"), request.cookies.get(settings.csrf_cookie))

    body = await request.body()
    norm_path = path.lstrip("/")

    go_result = await _try_labgo(norm_path, request, body, user=user)
    if go_result is not None:
        return go_result

    headers: dict[str, str] = {}
    content_type = request.headers.get("content-type")
    if content_type:
        headers["content-type"] = content_type
    accept = request.headers.get("accept")
    if accept:
        headers["accept"] = accept

    try:
        async with httpx.AsyncClient(timeout=_TIMEOUT) as client:
            upstream = await client.request(
                request.method,
                _upstream_url(path),
                params=list(request.query_params.multi_items()),
                content=body or None,
                headers=headers,
            )
    except httpx.HTTPError as exc:
        raise HTTPException(
            status_code=503,
            detail="生信工具服务暂不可用（计算服务未就绪或超时），请稍后重试",
        ) from exc

    media_type = upstream.headers.get("content-type", "application/json")
    resp_headers = {"X-BioTools-Engine": "python-biotools", **_SEC_HEADERS}
    if len(upstream.content) > 512 * 1024:
        return StreamingResponse(
            iter([upstream.content]),
            status_code=upstream.status_code,
            media_type=media_type,
            headers=resp_headers,
        )
    return Response(
        content=upstream.content,
        status_code=upstream.status_code,
        media_type=media_type,
        headers=resp_headers,
    )


@router.get("/{path:path}", operation_id="biotools_proxy_get")
async def forward_get(
    path: str,
    request: Request,
    user: dict[str, Any] = Depends(require_user),
) -> Response:
    return await _forward(path, request, user=user)


@router.post(
    "/{path:path}",
    operation_id="biotools_proxy_post",
    dependencies=[Depends(require_csrf)],
)
async def forward_post(
    path: str,
    request: Request,
    user: dict[str, Any] = Depends(require_user),
) -> Response:
    return await _forward(path, request, user=user)


@router.patch(
    "/{path:path}",
    operation_id="biotools_proxy_patch",
    dependencies=[Depends(require_csrf)],
)
async def forward_patch(
    path: str,
    request: Request,
    user: dict[str, Any] = Depends(require_user),
) -> Response:
    return await _forward(path, request, user=user)


@router.delete(
    "/{path:path}",
    operation_id="biotools_proxy_delete",
    dependencies=[Depends(require_csrf)],
)
async def forward_delete(
    path: str,
    request: Request,
    user: dict[str, Any] = Depends(require_user),
) -> Response:
    return await _forward(path, request, user=user)
