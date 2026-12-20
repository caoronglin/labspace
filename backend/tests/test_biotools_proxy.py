"""`/api/biotools/*` 代理层：鉴权、转发、原样回传。

生信计算跑在独立的 `biotools` 容器里（科学计算依赖太重），门户后端只做代理。
这一层是**唯一**的鉴权点：内网那台不做鉴权、也不暴露宿主端口。
所以这里断言三件事：

1. 没登录 → 401，且**不会**打到上游；
2. 转发时 method / query / body / Content-Type 都原样过去（含 multipart 上传）；
3. 上游挂了 → 503 + 中文提示，不把 httpx 异常抛给浏览器。

不打真实上游：用 `httpx.MockTransport` 拦截。
"""
from __future__ import annotations

import time
from typing import Any

import httpx
import jwt
import pytest
from fastapi.testclient import TestClient

from app import biotools_proxy, main
from app.config import settings


@pytest.fixture()
def client() -> TestClient:
    return TestClient(main.app)


@pytest.fixture()
def upstream(monkeypatch: pytest.MonkeyPatch) -> list[httpx.Request]:
    """把上游换成桩，记录收到的请求。"""
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        if request.url.path.endswith("/plasmid/map"):
            return httpx.Response(200, content=b"\x89PNG\r\n\x1a\nfake", headers={"content-type": "image/png"})
        if request.url.path.endswith("/health"):
            return httpx.Response(200, json={"ok": True, "service": "biotools"})
        if request.url.path.endswith("/abi/parse"):
            return httpx.Response(200, json={"received": request.headers.get("content-type", "")})
        return httpx.Response(200, json={"method": request.method, "query": str(request.url.query)})

    real_client = httpx.AsyncClient

    def fake_client(*args: Any, **kwargs: Any) -> httpx.AsyncClient:
        kwargs.setdefault("transport", httpx.MockTransport(handler))
        return real_client(*args, **kwargs)

    monkeypatch.setattr(biotools_proxy.httpx, "AsyncClient", fake_client)
    return seen


def _headers() -> dict[str, str]:
    token = jwt.encode(
        {"sub": "u1", "email": "stu01@local", "name": "张三", "roles": ["lab-student"], "exp": int(time.time()) + 3600},
        settings.session_secret,
        algorithm="HS256",
    )
    return {"Authorization": f"Bearer {token}", "X-CSRF-Token": "t"}


def test_anonymous_is_rejected_before_upstream(client: TestClient, upstream: list[httpx.Request]) -> None:
    resp = client.get("/api/biotools/meta")
    assert resp.status_code in (401, 403), resp.text
    assert upstream == []


def test_get_is_forwarded_with_query(client: TestClient, upstream: list[httpx.Request]) -> None:
    resp = client.get("/api/biotools/entrez/search?db=nuccore&term=brca1", headers=_headers())
    assert resp.status_code == 200, resp.text
    assert upstream[0].url.path == "/api/biotools/entrez/search"
    assert "term=brca1" in upstream[0].url.query.decode()


def test_post_body_and_content_type_preserved(client: TestClient, upstream: list[httpx.Request]) -> None:
    payload = b'{"ids":["a","b"],"matrix":[[0,1],[1,0]]}'
    resp = client.post(
        "/api/biotools/diversity/pcoa",
        headers={**_headers(), "Content-Type": "application/json"},
        cookies={"labspace_csrf": "t"},
        content=payload,
    )
    assert resp.status_code == 200, resp.text
    assert upstream[0].content == payload
    assert upstream[0].headers["content-type"].startswith("application/json")


def test_multipart_upload_is_passed_through(client: TestClient, upstream: list[httpx.Request]) -> None:
    resp = client.post(
        "/api/biotools/abi/parse",
        headers={**_headers(), "X-CSRF-Token": "t"},
        cookies={"labspace_csrf": "t"},
        files={"file": ("x.ab1", b"ABIF\x00\x01fake", "application/octet-stream")},
    )
    assert resp.status_code == 200, resp.text
    assert upstream[0].headers["content-type"].startswith("multipart/form-data")
    assert b"ABIF" in upstream[0].content


def test_binary_response_keeps_media_type(client: TestClient, upstream: list[httpx.Request]) -> None:
    resp = client.post(
        "/api/biotools/plasmid/map?format=png",
        headers={**_headers(), "Content-Type": "application/json"},
        cookies={"labspace_csrf": "t"},
        content=b"{}",
    )
    assert resp.status_code == 200
    assert resp.headers["content-type"].startswith("image/png")
    assert resp.content.startswith(b"\x89PNG")


def test_upstream_down_returns_actionable_503(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("boom", request=request)

    real_client = httpx.AsyncClient
    monkeypatch.setattr(
        biotools_proxy.httpx,
        "AsyncClient",
        lambda *a, **k: real_client(transport=httpx.MockTransport(handler)),
    )
    resp = client.get("/api/biotools/meta", headers=_headers())
    assert resp.status_code == 503, resp.text
    assert "生信" in resp.json()["detail"]


def test_tbtools_routes_prefer_labgo_golang_engine(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    biotools_proxy.reset_go_circuit_breaker()
    seen: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(str(request.url))
        if "/v1/biotools/tbtools/fasta-stats" in str(request.url):
            return httpx.Response(
                200,
                json={"engine": "labgo-golang", "count": 1, "n50": 10},
                headers={"X-BioTools-Engine": "labgo-golang"},
            )
        if "/v1/biotools/meta" in str(request.url):
            return httpx.Response(
                200,
                json={"ok": True, "info": {"engine": "labgo-golang", "zero_jvm": True, "capabilities": ["tbtools/fasta-stats"]}},
            )
        return httpx.Response(200, json={"engine": "python-biotools"})

    real_client = httpx.AsyncClient
    monkeypatch.setattr(
        biotools_proxy.httpx,
        "AsyncClient",
        lambda *a, **k: real_client(transport=httpx.MockTransport(handler)),
    )
    resp = client.post(
        "/api/biotools/tbtools/fasta-stats",
        headers={**_headers(), "Content-Type": "application/json"},
        cookies={"labspace_csrf": "t"},
        json={"fasta": ">s1\nATGCGTACGT\n"},
    )
    assert resp.status_code == 200, resp.text
    assert resp.headers.get("X-BioTools-Engine") == "labgo-golang"
    assert resp.json()["engine"] == "labgo-golang"
    assert any("/v1/biotools/tbtools/fasta-stats" in u for u in seen)

    eng = client.get("/api/biotools/engine", headers=_headers())
    assert eng.status_code == 200
    assert eng.json()["golang_online"] is True


def test_tbtools_falls_back_to_python_when_labgo_offline(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    biotools_proxy.reset_go_circuit_breaker()
    seen: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(str(request.url))
        if "/v1/biotools/" in str(request.url):
            raise httpx.ConnectError("labgo offline", request=request)
        return httpx.Response(200, json={"engine": "python-biotools", "count": 1})

    real_client = httpx.AsyncClient
    monkeypatch.setattr(
        biotools_proxy.httpx,
        "AsyncClient",
        lambda *a, **k: real_client(transport=httpx.MockTransport(handler)),
    )
    resp = client.post(
        "/api/biotools/tbtools/venn-sets",
        headers={**_headers(), "Content-Type": "application/json"},
        cookies={"labspace_csrf": "t"},
        json={"sets_text": ">A\nG1\n>B\nG1\n"},
    )
    assert resp.status_code == 200, resp.text
    assert resp.headers.get("X-BioTools-Engine") == "python-biotools"
    assert resp.json()["engine"] == "python-biotools"
    assert len(seen) == 2


def test_extended_23_go_native_routes_and_binary_uploads(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    biotools_proxy.reset_go_circuit_breaker()
    assert len(biotools_proxy.GO_NATIVE_PATHS) == 23
    assert len(biotools_proxy.GO_UPLOAD_PATHS) == 3

    seen: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(str(request.url))
        if "/v1/biotools/cloning/ai-design" in str(request.url):
            return httpx.Response(200, json={"engine": "labgo-golang", "task": "design_sgrna", "candidates": []})
        if "/v1/biotools/ngs/fastq-upload" in str(request.url):
            return httpx.Response(200, json={"engine": "labgo-golang", "total_reads": 2, "compressed": True})
        return httpx.Response(200, json={"engine": "python-biotools"})

    real_client = httpx.AsyncClient
    monkeypatch.setattr(
        biotools_proxy.httpx,
        "AsyncClient",
        lambda *a, **k: real_client(transport=httpx.MockTransport(handler)),
    )

    r1 = client.post(
        "/api/biotools/cloning/ai-design",
        headers={**_headers(), "Content-Type": "application/json"},
        cookies={"labspace_csrf": "t"},
        json={"sequence": "ATGGCTAGCGCTAGCGCTAGCGCTAGCAGGTTCCGG", "task": "design_sgrna"},
    )
    assert r1.status_code == 200 and r1.headers.get("X-BioTools-Engine") == "labgo-golang"

    r2 = client.post(
        "/api/biotools/ngs/fastq-upload",
        headers={**_headers(), "X-CSRF-Token": "t"},
        cookies={"labspace_csrf": "t"},
        files={"file": ("reads.fastq.gz", b"\x1f\x8b\x08fake", "application/gzip")},
    )
    assert r2.status_code == 200 and r2.headers.get("X-BioTools-Engine") == "labgo-golang"
    assert any("/v1/biotools/ngs/fastq-upload" in u for u in seen)


def test_performance_queue_proxy_routes_and_actor_isolation(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    biotools_proxy.reset_go_circuit_breaker()
    seen_headers: list[dict[str, str]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen_headers.append(dict(request.headers))
        path = request.url.path
        if path == "/v1/biotools/jobs" and request.method == "POST":
            return httpx.Response(
                202,
                json={"ok": True, "job": {"id": "job_abc123", "status": "queued", "module": "tbtools/fasta-stats"}},
            )
        if path == "/v1/biotools/jobs" and request.method == "GET":
            return httpx.Response(
                200,
                json={"ok": True, "jobs": [{"id": "job_abc123", "status": "completed"}], "metrics": {"workers": 4, "queued": 0, "running": 0}},
            )
        if path == "/v1/biotools/jobs/job_foreign":
            return httpx.Response(403, json={"error": "无权查看其他用户的计算任务"})
        if path == "/v1/biotools/jobs/job_abc123/cancel":
            return httpx.Response(200, json={"ok": True, "job": {"id": "job_abc123", "status": "canceled"}})
        return httpx.Response(200, json={"ok": True, "metrics": {"workers": 4}})

    real_client = httpx.AsyncClient
    monkeypatch.setattr(
        biotools_proxy.httpx,
        "AsyncClient",
        lambda *a, **k: real_client(transport=httpx.MockTransport(handler)),
    )

    r_sub = client.post(
        "/api/biotools/jobs",
        headers={**_headers(), "Content-Type": "application/json"},
        cookies={"labspace_csrf": "t"},
        json={"module": "tbtools/fasta-stats", "priority": "high", "payload": {"fasta": ">s\nATGC\n"}},
    )
    assert r_sub.status_code == 202, r_sub.text
    assert r_sub.headers.get("X-Content-Type-Options") == "nosniff"
    assert r_sub.headers.get("Cache-Control") == "no-store"
    assert seen_headers[0].get("x-lab-actor-id") == "u1"

    r_list = client.get("/api/biotools/jobs", headers=_headers())
    assert r_list.status_code == 200 and r_list.json()["metrics"]["workers"] == 4

    r_idor = client.get("/api/biotools/jobs/job_foreign", headers=_headers())
    assert r_idor.status_code == 403 and "无权查看" in r_idor.json()["detail"]

    r_cancel = client.post(
        "/api/biotools/jobs/job_abc123/cancel",
        headers=_headers(),
        cookies={"labspace_csrf": "t"},
    )
    assert r_cancel.status_code == 200 and r_cancel.json()["job"]["status"] == "canceled"


def test_rate_limit_429_is_not_bypassed_by_python_fallback(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    biotools_proxy.reset_go_circuit_breaker()
    seen: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(str(request.url))
        return httpx.Response(
            429,
            json={"error": "请求过于频繁，请稍后重试"},
            headers={"Retry-After": "3"},
        )

    real_client = httpx.AsyncClient
    monkeypatch.setattr(
        biotools_proxy.httpx,
        "AsyncClient",
        lambda *a, **k: real_client(transport=httpx.MockTransport(handler)),
    )
    resp = client.post(
        "/api/biotools/tbtools/fasta-stats",
        headers={**_headers(), "Content-Type": "application/json"},
        cookies={"labspace_csrf": "t"},
        json={"fasta": ">s1\nATGC\n"},
    )
    assert resp.status_code == 429, resp.text
    assert resp.headers.get("Retry-After") == "3"
    assert len(seen) == 1  # Must NOT fall back to Python to bypass 429


def test_python_fallback_rejects_gzip_decompression_bomb_with_413() -> None:
    """验证 Python 兜底端 ngs_fastq_stream 对 65MB 解压炸弹返回 HTTP 413 而非 OOM。"""
    import base64
    import gzip
    import io
    from fastapi import FastAPI
    from app.biotools_ext import ext_router

    app = FastAPI()
    app.include_router(ext_router, prefix="/api/biotools")
    c = TestClient(app)

    buf = io.BytesIO()
    with gzip.GzipFile(fileobj=buf, mode="wb") as gz:
        chunk = b"A" * (1024 * 1024)
        for _ in range(65):
            gz.write(chunk)
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")

    resp = c.post(
        "/api/biotools/ngs/fastq-stream",
        headers={**_headers(), "Content-Type": "application/json"},
        cookies={"labspace_csrf": "t"},
        json={"fastq_gz_b64": b64, "limit": 5},
    )
    assert resp.status_code == 413, resp.text
    assert "64MB" in resp.json()["detail"]
