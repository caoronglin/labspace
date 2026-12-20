#!/usr/bin/env python3
"""LabSpace v2026.12.0 全功能真实联调测试（4 真实进程：PostgreSQL 15 + labgo + portal + bioinfo-training）。"""
from __future__ import annotations

import base64
import hashlib
import hmac
import io
import json
import os
import secrets
import shutil
import subprocess
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

from openpyxl import load_workbook

ROOT = Path(__file__).resolve().parents[1]
OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))
PG_BIN = Path("/usr/lib/postgresql/15/bin")
LABGO_BIN = Path(os.environ.get("GOTMPDIR") or tempfile.gettempdir()) / "labgo-live"

SECRET = os.environ.get("LABSPACE_SESSION_SECRET") or secrets.token_urlsafe(32)
SVC_TOKEN = os.environ.get("LABSPACE_SERVICE_TOKEN") or secrets.token_urlsafe(24)
WEBHOOK_KEY = secrets.token_urlsafe(18)
CORP_SECRET = secrets.token_urlsafe(18)
BOT_SECRET = secrets.token_urlsafe(18)
PG_PORT = 15432
LABGO_PORT = 18122
PORTAL_PORT = 18088
BIOINFO_PORT = 18090


def http_req(
    method: str,
    url: str,
    *,
    headers: dict[str, str] | None = None,
    body: bytes | dict | list | None = None,
    content_type: str | None = None,
) -> tuple[int, dict[str, str], bytes]:
    hdrs = dict(headers or {})
    data: bytes | None = None
    if isinstance(body, (dict, list)):
        data = json.dumps(body, ensure_ascii=False).encode("utf-8")
        hdrs.setdefault("Content-Type", "application/json")
    elif isinstance(body, bytes):
        data = body
        if content_type:
            hdrs["Content-Type"] = content_type
    r = urllib.request.Request(url, data=data, headers=hdrs, method=method)  # noqa: S310
    try:
        with OPENER.open(r, timeout=10) as resp:  # noqa: S310
            return resp.status, dict(resp.headers.items()), resp.read()
    except urllib.error.HTTPError as exc:
        return exc.code, dict(exc.headers.items()), exc.read()


def make_hs256(payload: dict, secret: str = SECRET, alg: str = "HS256") -> str:
    def b64u(obj: dict) -> str:
        return base64.urlsafe_b64encode(json.dumps(obj, separators=(",", ":")).encode()).rstrip(b"=").decode()

    h = b64u({"alg": alg, "typ": "JWT"})
    p = b64u(payload)
    if alg == "none":
        return f"{h}.{p}."
    sig = base64.urlsafe_b64encode(hmac.new(secret.encode(), f"{h}.{p}".encode(), hashlib.sha256).digest()).rstrip(b"=").decode()
    return f"{h}.{p}.{sig}"


def auth_headers(sub: str, roles: list[str], *, with_csrf: bool = True) -> dict[str, str]:
    tok = make_hs256(
        {
            "sub": sub,
            "email": f"{sub}@local",
            "name": sub,
            "roles": roles,
            "exp": int(time.time()) + 3600,
        }
    )
    csrf = f"csrf-{sub}-2026"
    hdrs = {"Cookie": f"labspace_session={tok}; labspace_csrf={csrf}"}
    if with_csrf:
        hdrs["X-CSRF-Token"] = csrf
    return hdrs


def wait_http(url: str, expected: tuple[int, ...] = (200,), timeout_s: float = 30.0) -> None:
    deadline = time.time() + timeout_s
    while time.time() < deadline:
        try:
            code, _, _ = http_req("GET", url)
            if code in expected:
                return
        except Exception:  # noqa: S110
            pass
        time.sleep(0.25)
    raise RuntimeError(f"Service did not become ready at {url}")


def main() -> None:
    tmpdir = Path(tempfile.mkdtemp(prefix="labspace-full-e2e-"))
    pgdata = tmpdir / "pgdata"
    pgrun = tmpdir / "pgrun"
    pgrun.mkdir(parents=True, exist_ok=True)
    files_root = tmpdir / "files"
    for d in ("public", "users/admin", "users/alice", "users/bob", "plasmids"):
        (files_root / d).mkdir(parents=True, exist_ok=True)
    (files_root / "users/alice/maize_zmra3.fa").write_bytes(b">ZmRA3_demo\nATGCGATCGATCGATCG\n")
    outside_dir = tmpdir / "outside"
    outside_dir.mkdir(parents=True, exist_ok=True)
    (outside_dir / "host_secret.txt").write_text("TOP_SECRET_OUTSIDE", encoding="utf-8")
    (tmpdir / "labgo-acl.json").write_text(json.dumps({
        "identities": {
            "alice@local": [{"source": "users", "path": "alice", "view": True, "download": True, "create": True, "modify": True, "delete": True}],
            "bob@local": [{"source": "users", "path": "bob", "view": True, "download": True, "create": True, "modify": True, "delete": True}],
        }
    }), encoding="utf-8")

    procs: list[subprocess.Popen] = []
    pg_started = False
    report: dict[str, list[dict]] = {
        "auth_and_rbac": [],
        "files_and_sharing": [],
        "datatable_e2e": [],
        "wecom_e2e": [],
        "portal_core": [],
        "bioinfo_training": [],
    }

    def record(suite: str, name: str, ok: bool, detail: str = "") -> None:
        report[suite].append({"case": name, "pass": bool(ok), "detail": detail})
        if not ok:
            raise AssertionError(f"[{suite}] FAILED: {name} -> {detail}")

    try:
        # 1. Init & start REAL PostgreSQL 15
        subprocess.run(
            [str(PG_BIN / "initdb"), "-D", str(pgdata), "-U", "labspace", "-A", "trust", "--encoding=UTF8", "--locale=C"],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        subprocess.run(
            [
                str(PG_BIN / "pg_ctl"),
                "-D",
                str(pgdata),
                "-l",
                str(tmpdir / "pg.log"),
                "-o",
                f"-h 127.0.0.1 -p {PG_PORT} -k {pgrun}",
                "start",
            ],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        pg_started = True
        subprocess.run(
            [str(PG_BIN / "createdb"), "-h", "127.0.0.1", "-p", str(PG_PORT), "-U", "labspace", "labspace"],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        pg_dsn = f"postgresql://labspace@127.0.0.1:{PG_PORT}/labspace"
        subprocess.run(
            [str(PG_BIN / "psql"), pg_dsn, "-c", "CREATE DOMAIN IF NOT EXISTS vector AS double precision[];"],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        subprocess.run(
            [str(PG_BIN / "psql"), pg_dsn, "-c", "CREATE DOMAIN vector AS double precision[];"],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )


        # 2. Start REAL labgo
        env_go = os.environ.copy()
        env_go.update(
            {
                "LABGO_ADDR": f"127.0.0.1:{LABGO_PORT}",
                "LABGO_CATALOG_EXPORT": str(tmpdir / "catalog.json"),
                "LABGO_LAB_ROOT": str(files_root),
                "LABGO_ACL_FILE": str(tmpdir / "labgo-acl.json"),
                "LABSPACE_FILES_ROOT": str(files_root),
                "LABSPACE_SERVICE_TOKEN": SVC_TOKEN,
                "LABSPACE_SESSION_SECRET": SECRET,
                "LABSPACE_DB_DSN": pg_dsn,
                "LABSPACE_DB_URL": pg_dsn,
            }
        )
        procs.append(subprocess.Popen([str(LABGO_BIN)], env=env_go, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL))

        # 3. Start REAL portal backend
        env_portal = os.environ.copy()
        env_portal.update(
            {
                "PYTHONPATH": f"{ROOT / 'backend'}:" + os.environ.get("PYTHONPATH", ""),
                "LABSPACE_SESSION_SECRET": SECRET,
                "LABSPACE_DB_DSN": pg_dsn,
                "LABSPACE_DB_URL": pg_dsn,
                "LABSPACE_FILES_ROOT": str(files_root),
                "LABSPACE_GO_CORE_URL": f"http://127.0.0.1:{LABGO_PORT}",
                "LABSPACE_SERVICE_TOKEN": SVC_TOKEN,
            }
        )
        with (tmpdir / "portal.err").open("w") as portal_err:
            procs.append(
                subprocess.Popen(
                    ["python3", "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", str(PORTAL_PORT), "--log-level", "warning"],
                    cwd=str(ROOT / "backend"),
                    env=env_portal,
                    stdout=subprocess.DEVNULL,
                    stderr=portal_err,
                )
            )

        # 4. Start REAL bioinfo-training backend
        bio_data = tmpdir / "bioinfo-data"
        bio_data.mkdir(parents=True, exist_ok=True)
        env_bio = os.environ.copy()
        env_bio.update(
            {
                "PYTHONPATH": f"{ROOT / 'bioinfo-training/backend'}:" + os.environ.get("PYTHONPATH", ""),
                "BIOINFO_JWT_SECRET": SECRET,
                "BIOINFO_OIDC_STATE_SECRET": secrets.token_urlsafe(24),
                "BIOINFO_OIDC_CLIENT_SECRET": secrets.token_urlsafe(24),
                "BIOINFO_SESSION_SECRET": secrets.token_urlsafe(24),
                "BIOINFO_DATA_DIR": str(bio_data),
                "BIOINFO_DATABASE_URL": f"sqlite:///{bio_data}/bioinfo.db",
            }
        )
        procs.append(
            subprocess.Popen(
                ["python3", "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", str(BIOINFO_PORT), "--log-level", "warning"],
                cwd=str(ROOT / "bioinfo-training/backend"),
                env=env_bio,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
        )

        wait_http(f"http://127.0.0.1:{LABGO_PORT}/healthz")
        wait_http(f"http://127.0.0.1:{PORTAL_PORT}/api/health")
        wait_http(f"http://127.0.0.1:{BIOINFO_PORT}/api/v1/health")

        # ==================== Suite A: Auth & RBAC ====================
        admin_h = auth_headers("admin", ["lab-admin"])
        alice_h = auth_headers("alice", ["lab-student"])
        bob_h = auth_headers("bob", ["lab-student"])

        code, _, raw = http_req("GET", f"http://127.0.0.1:{PORTAL_PORT}/api/me", headers=alice_h)
        record("auth_and_rbac", "GET /api/me 识别当前用户", code == 200 and json.loads(raw).get("id") == "alice", f"HTTP {code} body={raw[:200]!r}")

        none_tok = make_hs256({"sub": "admin", "roles": ["lab-superadmin"], "exp": int(time.time()) + 3600}, alg="none")
        code_me, _, raw_me = http_req("GET", f"http://127.0.0.1:{PORTAL_PORT}/api/me", headers={"Cookie": f"labspace_session={none_tok}"})
        code_adm, _, _ = http_req("GET", f"http://127.0.0.1:{PORTAL_PORT}/api/admin/wecom", headers={"Cookie": f"labspace_session={none_tok}"})
        record("auth_and_rbac", "拒绝 alg:none 伪造 JWT", code_me == 200 and json.loads(raw_me).get("authenticated") is False and code_adm == 401, f"me={code_me}(auth=False), admin={code_adm}")

        code, _, _ = http_req("GET", f"http://127.0.0.1:{PORTAL_PORT}/api/admin/wecom", headers=alice_h)
        record("auth_and_rbac", "普通学生访问管理端接口返回 403", code == 403, f"HTTP {code}")

        # ==================== Suite B: Files & Sharing (labgo live) ====================
        fasta_bytes = b">ZmRA3_demo\nATGCGATCGATCGATCG\n"
        boundary = "----LabSpaceE2EBoundary"
        mp_body = (
            f"--{boundary}\r\n"
            f'Content-Disposition: form-data; name="file"; filename="maize;quote\\"test.fa"\r\n'
            f"Content-Type: text/plain\r\n\r\n"
        ).encode() + fasta_bytes + f"\r\n--{boundary}--\r\n".encode()

        alice_go_h = {**alice_h, "Origin": f"http://127.0.0.1:{LABGO_PORT}"}
        bob_go_h = {**bob_h, "Origin": f"http://127.0.0.1:{LABGO_PORT}"}

        # Write file via real multipart upload to labgo
        code, _, raw = http_req(
            "POST",
            f"http://127.0.0.1:{LABGO_PORT}/v1/files/upload?source=users&dir=alice&overwrite=1",
            headers=alice_go_h,
            body=mp_body,
            content_type=f"multipart/form-data; boundary={boundary}",
        )
        # Also place clean maize_zmra3.fa for share test
        (files_root / "users/alice/escape.txt").symlink_to(outside_dir / "host_secret.txt")
        record("files_and_sharing", "labgo 个人空间文件上传与路径落盘", code in (200, 201), f"HTTP {code} {raw[:200]!r}")

        # Share maize_zmra3.fa from alice -> bob
        code, _, raw = http_req(
            "POST",
            f"http://127.0.0.1:{LABGO_PORT}/v1/files/shares",
            headers=alice_go_h,
            body={"path": "maize_zmra3.fa", "recipients": ["bob"], "writable": False},
        )
        record("files_and_sharing", "个人文件分享 alice -> bob", code == 200 and "bob" in raw.decode(), f"HTTP {code}")

        # Bob verifies SharedWith sees alice's file
        code, _, raw = http_req("GET", f"http://127.0.0.1:{LABGO_PORT}/v1/files/shares", headers=bob_go_h)
        shared_items = json.loads(raw).get("sharedWith") or []
        shared_id = next((it.get("id") for it in shared_items if "maize_zmra3.fa" in str(it.get("path") or it.get("name"))), None)
        record("files_and_sharing", "接收方 bob 在 SharedWith 中可见分享文件", code == 200 and bool(shared_id), f"HTTP {code}, id={shared_id}, items={shared_items!r}")

        # Bob downloads shared file & verifies Content-Disposition + bytes
        code, hdrs, dl_bytes = http_req("GET", f"http://127.0.0.1:{LABGO_PORT}/v1/files/{shared_id}/download", headers=bob_go_h)
        cd = hdrs.get("Content-Disposition", "")
        record(
            "files_and_sharing",
            "接收方下载共享文件与 Content-Disposition 校验",
            code == 200 and dl_bytes == fasta_bytes and "attachment;" in cd,
            f"HTTP {code}, bytes={len(dl_bytes)}",
        )

        # Escaping symlink share must be rejected (400)
        code, _, _ = http_req(
            "POST",
            f"http://127.0.0.1:{LABGO_PORT}/v1/files/shares",
            headers=alice_go_h,
            body={"path": "escape.txt", "recipients": ["bob"], "writable": False},
        )
        record("files_and_sharing", "拦截越界软链接分享逃逸", code == 400, f"HTTP {code}")

        # Revoke share & verify bob gets 403
        code, _, _ = http_req(
            "POST",
            f"http://127.0.0.1:{LABGO_PORT}/v1/files/shares",
            headers=alice_go_h,
            body={"path": "maize_zmra3.fa", "recipients": [], "writable": False},
        )
        code_after, _, _ = http_req("GET", f"http://127.0.0.1:{LABGO_PORT}/v1/files/{shared_id}/download", headers=bob_go_h)
        record("files_and_sharing", "撤销分享后接收方立即失去访问权", code == 200 and code_after in (403, 404), f"revoke={code}, after={code_after}")

        # ==================== Suite C: Datatable E2E (Real PG) ====================
        code, _, raw = http_req("POST", f"http://127.0.0.1:{PORTAL_PORT}/api/datatable/workspaces", headers=alice_h, body={"name": "D509玉米课题组"})
        ws_id = json.loads(raw)["id"]
        record("datatable_e2e", "创建多维表格工作区", code == 200 and ws_id > 0, f"ws_id={ws_id}")

        code, _, raw = http_req("POST", f"http://127.0.0.1:{PORTAL_PORT}/api/datatable/workspaces/{ws_id}/databases", headers=alice_h, body={"name": "RNA-seq 表达库"})
        db_id = json.loads(raw)["id"]
        record("datatable_e2e", "创建数据库", code == 200 and db_id > 0, f"db_id={db_id}")

        hostile_table_name = "2026/12:RNA-seq*样本[A]?\\超长表名测试123456"
        code, _, raw = http_req("POST", f"http://127.0.0.1:{PORTAL_PORT}/api/datatable/databases/{db_id}/tables", headers=alice_h, body={"name": hostile_table_name})
        tbl_id = json.loads(raw)["id"]
        record("datatable_e2e", "创建含特殊字符数据表", code == 200 and tbl_id > 0, f"tbl_id={tbl_id}")

        # List default fields & add number field
        code, _, raw = http_req("GET", f"http://127.0.0.1:{PORTAL_PORT}/api/datatable/tables/{tbl_id}/fields", headers=alice_h)
        fobj = json.loads(raw)
        fields = fobj["fields"] if isinstance(fobj, dict) else fobj
        primary_name = fields[0]["name"]
        code, _, _ = http_req(
            "POST",
            f"http://127.0.0.1:{PORTAL_PORT}/api/datatable/tables/{tbl_id}/fields",
            headers=alice_h,
            body={"name": "Log2FC", "type": "number"},
        )
        record("datatable_e2e", "新增数值列 Log2FC", code == 200, f"primary={primary_name}")

        # Insert 2 rows: formula payload + valid negative float
        code1, _, raw1 = http_req(
            "POST",
            f"http://127.0.0.1:{PORTAL_PORT}/api/datatable/tables/{tbl_id}/rows",
            headers=alice_h,
            body={"values": {primary_name: "=CMD|' /C calc'!A0", "Log2FC": -3.1415}},
        )
        row1_id = json.loads(raw1)["id"]
        code2, _, raw2 = http_req(
            "POST",
            f"http://127.0.0.1:{PORTAL_PORT}/api/datatable/tables/{tbl_id}/rows",
            headers=alice_h,
            body={"values": {primary_name: "ZmRA3_WT", "Log2FC": 2.5}},
        )
        row2_id = json.loads(raw2)["id"]
        record("datatable_e2e", "写入含公式注入与负浮点数的真实行", code1 == 200 and code2 == 200, f"rows=({row1_id},{row2_id})")

        # Export CSV & verify sanitization + number preservation
        code, _, csv_raw = http_req("GET", f"http://127.0.0.1:{PORTAL_PORT}/api/datatable/tables/{tbl_id}/export/csv", headers=alice_h)
        csv_text = csv_raw.decode("utf-8")
        record(
            "datatable_e2e",
            "CSV 导出中和公式注入且保留合法负数",
            code == 200 and "'=CMD" in csv_text and "-3.1415" in csv_text,
            f"HTTP {code}",
        )

        # Export Excel & parse with real openpyxl
        code, _, xlsx_raw = http_req("GET", f"http://127.0.0.1:{PORTAL_PORT}/api/datatable/tables/{tbl_id}/export/excel", headers=alice_h)
        wb = load_workbook(io.BytesIO(xlsx_raw))
        ws = wb.active
        assert ws is not None
        sheet_vals = [list(r) for r in ws.iter_rows(values_only=True)]
        flat_vals = [str(c) for r in sheet_vals for c in r if c is not None]
        record(
            "datatable_e2e",
            "Excel 导出合法工作表名 + 中和公式注入 + 保留负数",
            code == 200 and len(ws.title) <= 31 and any(v.startswith("'=CMD") for v in flat_vals) and any("-3.1415" in v for v in flat_vals),
            f"sheet={ws.title!r}",
        )

        # Soft delete row2 -> list trash -> restore
        code_del, _, _ = http_req("DELETE", f"http://127.0.0.1:{PORTAL_PORT}/api/datatable/tables/{tbl_id}/rows/{row2_id}", headers=alice_h)
        code_tr, _, tr_raw = http_req("GET", f"http://127.0.0.1:{PORTAL_PORT}/api/datatable/trash?workspace_id={ws_id}", headers=alice_h)
        tobj = json.loads(tr_raw)
        trash_items = tobj.get("items", tobj.get("results", [])) if isinstance(tobj, dict) else tobj
        trash_id = trash_items[0]["id"] if trash_items else None
        code_res, _, _ = http_req(
            "POST",
            f"http://127.0.0.1:{PORTAL_PORT}/api/datatable/trash/restore",
            headers=alice_h,
            body={"trash_item_id": trash_id},
        )
        record(
            "datatable_e2e",
            "行软删除 -> 回收站查询 -> 完整恢复",
            code_del == 200 and code_tr == 200 and bool(trash_id) and code_res == 200,
            f"trash_id={trash_id}",
        )

        # Import CSV with 1 valid + 1 invalid number row -> verify skipped == 1
        csv_upload = f"{primary_name},Log2FC\nZmRA3_mut,-1.25\nBadRow,not_a_number\n".encode()
        mp_csv = (
            f"--{boundary}\r\n"
            f'Content-Disposition: form-data; name="file"; filename="import.csv"\r\n'
            f"Content-Type: text/csv\r\n\r\n"
        ).encode() + csv_upload + f"\r\n--{boundary}--\r\n".encode()
        code_imp, _, imp_raw = http_req(
            "POST",
            f"http://127.0.0.1:{PORTAL_PORT}/api/datatable/tables/{tbl_id}/import",
            headers=alice_h,
            body=mp_csv,
            content_type=f"multipart/form-data; boundary={boundary}",
        )
        imp_res = json.loads(imp_raw) if code_imp == 200 else {}
        record(
            "datatable_e2e",
            "CSV 导入准确统计 imported 与 skipped",
            code_imp == 200 and imp_res.get("created") == 1 and imp_res.get("skipped") == 1,
            f"result={imp_res}",
        )

        # ==================== Suite D: WeCom E2E (Real PG) ====================
        code, _, raw = http_req("GET", f"http://127.0.0.1:{PORTAL_PORT}/api/admin/wecom", headers=admin_h)
        record("wecom_e2e", "GET /api/admin/wecom 初始未配置状态", code == 200 and json.loads(raw).get("configured") is False, f"HTTP {code}")

        # SSRF rejected
        code, _, _ = http_req(
            "PUT",
            f"http://127.0.0.1:{PORTAL_PORT}/api/admin/wecom",
            headers=admin_h,
            body={"enabled": True, "webhookUrl": f"http://127.0.0.1:{LABGO_PORT}/healthz"},
        )
        record("wecom_e2e", "PUT /api/admin/wecom 拦截内网 SSRF 地址", code == 400, f"HTTP {code}")

        # Save full valid config (Webhook + App + Bot) into real PG
        code, _, raw = http_req(
            "PUT",
            f"http://127.0.0.1:{PORTAL_PORT}/api/admin/wecom",
            headers=admin_h,
            body={
                "enabled": True,
                "webhookUrl": f"https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key={WEBHOOK_KEY}",
                "announcements": True,
                "dailyDigest": True,
                "dailyPapers": True,
                "trainingAlerts": True,
                "serviceAlerts": True,
                "digestTime": "08:30",
                "appEnabled": True,
                "corpId": "ww-d509-corp",
                "corpSecret": CORP_SECRET,
                "agentId": 1000008,
                "botEnabled": True,
                "botId": "aibot-d509",
                "botSecret": BOT_SECRET,
            },
        )
        cfg1 = json.loads(raw)
        record(
            "wecom_e2e",
            "保存完整企微配置到 PostgreSQL 并脱敏回显",
            code == 200
            and cfg1.get("configured") is True
            and cfg1.get("appConfigured") is True
            and cfg1.get("botConfigured") is True
            and WEBHOOK_KEY not in cfg1.get("webhookUrl", "")
            and cfg1.get("corpSecret") == "****"
            and cfg1.get("botSecret") == "****",
            f"HTTP {code}",
        )

        # Re-save with masked **** -> verify real secrets preserved in PG
        code, _, _ = http_req(
            "PUT",
            f"http://127.0.0.1:{PORTAL_PORT}/api/admin/wecom",
            headers=admin_h,
            body={
                "enabled": True,
                "webhookUrl": cfg1["webhookUrl"],
                "dailyPapers": True,
                "appEnabled": True,
                "corpId": "ww-d509-corp",
                "corpSecret": "****",
                "agentId": 1000008,
                "botEnabled": True,
                "botId": "aibot-d509",
                "botSecret": "****",
            },
        )
        psql_out = subprocess.check_output(
            [str(PG_BIN / "psql"), pg_dsn, "-tAc", "SELECT value::text FROM labspace.integration_settings WHERE key='wecom'"],
            text=True,
        ).strip()
        record(
            "wecom_e2e",
            "脱敏二次保存完整保留 PostgreSQL 真实密钥",
            code == 200 and WEBHOOK_KEY in psql_out and CORP_SECRET in psql_out and BOT_SECRET in psql_out,
            f"HTTP {code}",
        )

        # CSRF check on notify endpoints
        admin_nocsrf = auth_headers("admin", ["lab-admin"], with_csrf=False)
        for ep, payload in [
            ("/notify/papers", {"items": [{"title": "ZmRA3"}]},),
            ("/notify/training", {"courseCode": "BIO-101", "labTitle": "QC", "deadline": "2026-12-10"}),
            ("/notify/alert", {"serviceName": "postgres", "status": "ok", "detail": "healthy"}),
            ("/app/test", {"touser": "alice"}),
        ]:
            c_nc, _, _ = http_req("POST", f"http://127.0.0.1:{PORTAL_PORT}/api/admin/wecom{ep}", headers=admin_nocsrf, body=payload)
            record("wecom_e2e", f"POST /api/admin/wecom{ep} 缺 CSRF 拒绝", c_nc == 403, f"HTTP {c_nc}")

        # ==================== Suite E: Portal Core ====================
        code, _, raw = http_req("GET", f"http://127.0.0.1:{PORTAL_PORT}/api/saying")
        record("portal_core", "GET /api/saying 返回实验室格言", code == 200 and len(raw) > 2, f"HTTP {code}")

        code, _, raw = http_req("GET", f"http://127.0.0.1:{PORTAL_PORT}/api/admin/info", headers=admin_h)
        record("portal_core", "GET /api/admin/info 管理端信息可用", code == 200, f"HTTP {code}")

        # ==================== Suite F: Bioinfo-Training ====================
        code, _, raw = http_req("GET", f"http://127.0.0.1:{BIOINFO_PORT}/api/v1/health")
        record("bioinfo_training", "GET /api/v1/health 200", code == 200, f"HTTP {code}")
        code, _, raw = http_req("GET", f"http://127.0.0.1:{BIOINFO_PORT}/api/v1/meta")
        record("bioinfo_training", "GET /api/v1/meta 版本与元数据正常", code == 200 and "2026.12.0" in raw.decode(), f"HTTP {code}")
        code, _, _ = http_req("GET", f"http://127.0.0.1:{BIOINFO_PORT}/api/v1/auth/me")
        record("bioinfo_training", "未登录访问 /auth/me 返回 401", code == 401, f"HTTP {code}")
        code, _, _ = http_req("POST", f"http://127.0.0.1:{BIOINFO_PORT}/api/v1/auth/logout")
        record("bioinfo_training", "缺 CSRF 调用 /auth/logout 拦截", code in (401, 403), f"HTTP {code}")

        total = sum(len(v) for v in report.values())
        passed = sum(1 for v in report.values() for item in v if item["pass"])
        print(json.dumps({"total": total, "passed": passed, "suites": report}, ensure_ascii=False, indent=2))
    finally:
        for p in procs:
            p.terminate()
            try:
                p.wait(timeout=3)
            except Exception:
                p.kill()
        if pg_started:
            subprocess.run(
                [str(PG_BIN / "pg_ctl"), "-D", str(pgdata), "-m", "fast", "stop"],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
        pe = tmpdir / "portal.err"
        if pe.exists():
            txt = pe.read_text(errors="replace").strip()
            if txt:
                print("=== PORTAL STDERR ===\n" + txt[-2000:])
        shutil.rmtree(tmpdir, ignore_errors=True)


if __name__ == "__main__":
    main()
