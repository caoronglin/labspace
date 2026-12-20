"""安全内容寻址存储（SHA-256 哈希去重 + AES-256-GCM 加密上传/下载 + 引用计数 GC + 配额控制）。

可独立作为 Python 模块复用，同时挂载到 FastAPI `/api/storage/*` 路由。
"""
from __future__ import annotations

import hashlib
import hmac
import json
import os
import secrets
import threading
import time
from pathlib import Path
from typing import Any

from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from fastapi import APIRouter, Depends, File, Form, Header, HTTPException, Query, UploadFile
from fastapi.responses import Response

from .config import settings
from .permissions import check_resource_acl, effective_permissions, require_permission
from .security import require_csrf
from .uploads import read_upload_capped

MAGIC_HEADER = b"LSCAS1\x00\x01"
DEFAULT_QUOTA_BYTES = 2 * 1024 * 1024 * 1024  # 2 GiB
MAX_SINGLE_UPLOAD_BYTES = 64 * 1024 * 1024     # 64 MiB


class SecureCASStore:
    """线程安全的 SHA-256 去重与 AES-256-GCM 加密文件存储。"""

    def __init__(self, root_dir: str | Path, master_secret: str, quota_bytes: int = DEFAULT_QUOTA_BYTES) -> None:
        self.root_dir = Path(root_dir)
        self.blob_dir = self.root_dir / "blobs"
        self.blob_dir.mkdir(parents=True, exist_ok=True)
        self.index_path = self.root_dir / "index.json"
        self.master_secret = master_secret.encode("utf-8")
        self.quota_bytes = quota_bytes
        self._lock = threading.RLock()
        self._files: dict[str, dict[str, Any]] = {}
        self._blobs: dict[str, dict[str, Any]] = {}
        self._load_index()

    def _load_index(self) -> None:
        if not self.index_path.exists():
            return
        try:
            data = json.loads(self.index_path.read_text(encoding="utf-8"))
            self._files = data.get("files") or {}
            self._blobs = data.get("blobs") or {}
        except Exception:
            self._files = {}
            self._blobs = {}

    def _save_index(self) -> None:
        tmp = self.index_path.with_suffix(".json.tmp")
        tmp.write_text(
            json.dumps({"files": self._files, "blobs": self._blobs}, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )
        os.replace(tmp, self.index_path)

    def _derive_key(self, passphrase: str, salt: bytes) -> bytes:
        msg = self.master_secret + (f"|user:{passphrase}".encode("utf-8") if passphrase else b"")
        prk = hmac.new(salt, msg, hashlib.sha256).digest()
        return hmac.new(prk, b"labspace-cas-aes256gcm-v1\x01", hashlib.sha256).digest()

    @staticmethod
    def _blob_key(sha256_hex: str, encrypted: bool, passphrase: str) -> str:
        if not encrypted:
            return f"plain_{sha256_hex}"
        if not passphrase:
            return f"enc_{sha256_hex}"
        sub = hashlib.sha256(f"{sha256_hex}|{passphrase}".encode("utf-8")).hexdigest()[:32]
        return f"encu_{sub}_{sha256_hex[:16]}"

    def _blob_path(self, blob_key: str) -> Path:
        return self.blob_dir / blob_key[:2] / f"{blob_key}.blob"

    @staticmethod
    def _sanitize_filename(name: str) -> str:
        base = os.path.basename((name or "").strip()).replace("..", "")
        return base or "unnamed.bin"

    def _owner_used_bytes(self, owner: str) -> int:
        return sum(int(f.get("size_bytes") or 0) for f in self._files.values() if f.get("owner") == owner)

    def check_hash(self, sha256_hex: str, encrypted: bool = True) -> dict[str, Any]:
        h = (sha256_hex or "").strip().lower()
        key = self._blob_key(h, encrypted, "")
        with self._lock:
            b = self._blobs.get(key)
            if b and int(b.get("ref_count") or 0) > 0 and self._blob_path(key).exists():
                return {"exists": True, "sha256": h, "encrypted": encrypted, "ref_count": b["ref_count"], "stored_bytes": b["stored_bytes"]}
            return {"exists": False, "sha256": h, "encrypted": encrypted}

    def upload(
        self,
        owner: str,
        filename: str,
        content_type: str,
        data: bytes,
        *,
        encrypted: bool = True,
        passphrase: str = "",
        shared_with: list[str] | None = None,
    ) -> dict[str, Any]:
        if not owner or not data:
            raise HTTPException(status_code=400, detail="上传内容不能为空")
        if len(data) > MAX_SINGLE_UPLOAD_BYTES:
            raise HTTPException(status_code=413, detail="单文件超过 64 MB 限制")

        sha256_hex = hashlib.sha256(data).hexdigest()
        blob_key = self._blob_key(sha256_hex, encrypted, passphrase)
        clean_name = self._sanitize_filename(filename)

        with self._lock:
            if self._owner_used_bytes(owner) + len(data) > self.quota_bytes:
                raise HTTPException(status_code=413, detail="超出个人存储配额，请清理旧文件或联系管理员")

            deduplicated = False
            stored_bytes = 0
            existing = self._blobs.get(blob_key)
            bp = self._blob_path(blob_key)
            if existing and int(existing.get("ref_count") or 0) > 0 and bp.exists():
                existing["ref_count"] = int(existing["ref_count"]) + 1
                existing["last_used_at"] = int(time.time())
                deduplicated = True
                stored_bytes = int(existing["stored_bytes"])
            else:
                if encrypted:
                    salt = secrets.token_bytes(16)
                    nonce = secrets.token_bytes(12)
                    key = self._derive_key(passphrase, salt)
                    ct = AESGCM(key).encrypt(nonce, data, f"cas:{sha256_hex}".encode("utf-8"))
                    payload = MAGIC_HEADER + salt + nonce + ct
                else:
                    payload = data

                bp.parent.mkdir(parents=True, exist_ok=True)
                tmp = bp.with_suffix(".blob.tmp")
                tmp.write_bytes(payload)
                os.replace(tmp, bp)
                stored_bytes = len(payload)
                self._blobs[blob_key] = {
                    "blob_key": blob_key,
                    "sha256": sha256_hex,
                    "encrypted": encrypted,
                    "stored_bytes": stored_bytes,
                    "ref_count": 1,
                    "last_used_at": int(time.time()),
                }

            rec_id = "f_" + secrets.token_hex(12)
            rec = {
                "id": rec_id,
                "owner": owner,
                "filename": clean_name,
                "content_type": content_type or "application/octet-stream",
                "sha256": sha256_hex,
                "blob_key": blob_key,
                "size_bytes": len(data),
                "stored_bytes": stored_bytes,
                "encrypted": encrypted,
                "deduplicated": deduplicated,
                "shared_with": [s.strip() for s in (shared_with or []) if s.strip()],
                "created_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            }
            self._files[rec_id] = rec
            self._save_index()
            return dict(rec)

    def download(self, file_id: str, user: dict[str, Any], passphrase: str = "") -> tuple[dict[str, Any], bytes]:
        with self._lock:
            rec = self._files.get(file_id)
            if not rec:
                raise HTTPException(status_code=404, detail="文件不存在")
            check_resource_acl(user, rec["owner"], shared_with=rec.get("shared_with"), action="read")
            rec_copy = dict(rec)
            bp = self._blob_path(rec["blob_key"])

        if not bp.exists():
            raise HTTPException(status_code=404, detail="物理存储块已丢失或已回收")
        raw = bp.read_bytes()
        if not rec_copy["encrypted"]:
            return rec_copy, raw

        hdr = len(MAGIC_HEADER)
        if len(raw) < hdr + 16 + 12 + 16 or raw[:hdr] != MAGIC_HEADER:
            raise HTTPException(status_code=400, detail="密文头损坏或密钥不匹配")
        salt = raw[hdr : hdr + 16]
        nonce = raw[hdr + 16 : hdr + 28]
        ct = raw[hdr + 28 :]
        key = self._derive_key(passphrase, salt)
        try:
            plain = AESGCM(key).decrypt(nonce, ct, f"cas:{rec_copy['sha256']}".encode("utf-8"))
        except Exception as exc:
            raise HTTPException(status_code=403, detail="解密失败：口令错误或密文被篡改") from exc
        return rec_copy, plain

    def delete(self, file_id: str, user: dict[str, Any]) -> dict[str, Any]:
        with self._lock:
            rec = self._files.get(file_id)
            if not rec:
                raise HTTPException(status_code=404, detail="文件不存在")
            check_resource_acl(user, rec["owner"], action="delete")
            self._files.pop(file_id, None)
            blob = self._blobs.get(rec["blob_key"])
            if blob:
                blob["ref_count"] = max(0, int(blob.get("ref_count") or 0) - 1)
            self._save_index()
            return {"ok": True, "deleted_id": file_id}

    def list_files(self, user: dict[str, Any]) -> list[dict[str, Any]]:
        actor = str(user.get("sub") or "")
        is_admin = "admin:users" in set(effective_permissions(user.get("roles")))
        with self._lock:
            out = []
            for rec in self._files.values():
                if is_admin or rec["owner"] == actor or actor in (rec.get("shared_with") or []) or "*" in (rec.get("shared_with") or []):
                    out.append(dict(rec))
        out.sort(key=lambda x: x.get("created_at") or "", reverse=True)
        return out

    def run_gc(self) -> dict[str, Any]:
        with self._lock:
            swept_blobs = 0
            swept_tmp = 0
            reclaimed = 0
            for key in list(self._blobs.keys()):
                b = self._blobs[key]
                if int(b.get("ref_count") or 0) <= 0:
                    bp = self._blob_path(key)
                    if bp.exists():
                        reclaimed += bp.stat().st_size
                        bp.unlink(missing_ok=True)
                    self._blobs.pop(key, None)
                    swept_blobs += 1
            for p in self.blob_dir.rglob("*.tmp"):
                try:
                    reclaimed += p.stat().st_size
                    p.unlink(missing_ok=True)
                    swept_tmp += 1
                except OSError:
                    pass
            self._save_index()
            stats = self._stats_unlocked()
            stats.update({"swept_blobs": swept_blobs, "swept_temp_files": swept_tmp, "reclaimed_bytes": reclaimed})
            return stats

    def _stats_unlocked(self) -> dict[str, Any]:
        logical = sum(int(f.get("size_bytes") or 0) for f in self._files.values())
        physical = sum(int(b.get("stored_bytes") or 0) for b in self._blobs.values() if int(b.get("ref_count") or 0) > 0)
        saved = max(0, logical - physical)
        ratio = round(saved / logical, 4) if logical > 0 else 0.0
        return {
            "live_files": len(self._files),
            "live_blobs": sum(1 for b in self._blobs.values() if int(b.get("ref_count") or 0) > 0),
            "logical_bytes": logical,
            "physical_bytes": physical,
            "saved_bytes": saved,
            "dedup_ratio": ratio,
        }

    def stats(self) -> dict[str, Any]:
        with self._lock:
            return self._stats_unlocked()


_STORE: SecureCASStore | None = None
_STORE_LOCK = threading.Lock()


def get_cas_store() -> SecureCASStore:
    global _STORE
    with _STORE_LOCK:
        if _STORE is None:
            root = Path(os.environ.get("LABSPACE_CAS_DIR", "/tmp/labspace-cas-store"))
            secret = settings.session_secret or os.environ.get("LABSPACE_SESSION_SECRET") or "dev-cas-secret-change-me"
            _STORE = SecureCASStore(root, secret)
        return _STORE


router = APIRouter(prefix="/api/storage", tags=["secure-storage"])


@router.post("/dedup/check")
async def api_dedup_check(
    body: dict[str, Any],
    _user: dict[str, Any] = Depends(require_permission("files:dedup")),
    _csrf: None = Depends(require_csrf),
) -> dict[str, Any]:
    sha256_hex = str(body.get("sha256") or "")
    encrypted = bool(body.get("encrypted", True))
    return get_cas_store().check_hash(sha256_hex, encrypted=encrypted)


@router.post("/upload")
async def api_secure_upload(
    file: UploadFile = File(...),
    encrypted: bool = Form(default=True),
    shared_with: str = Form(default=""),
    x_encryption_passphrase: str = Header(default="", alias="X-Encryption-Passphrase"),
    user: dict[str, Any] = Depends(require_permission("files:encrypt")),
    _csrf: None = Depends(require_csrf),
) -> dict[str, Any]:
    data = await read_upload_capped(file, MAX_SINGLE_UPLOAD_BYTES, message="安全存储单文件上限 64 MB")
    shared = [s.strip() for s in shared_with.split(",") if s.strip()]
    return get_cas_store().upload(
        str(user.get("sub") or ""),
        file.filename or "upload.bin",
        file.content_type or "application/octet-stream",
        data,
        encrypted=encrypted,
        passphrase=x_encryption_passphrase,
        shared_with=shared,
    )


@router.get("/download/{file_id}")
async def api_secure_download(
    file_id: str,
    x_encryption_passphrase: str = Header(default="", alias="X-Encryption-Passphrase"),
    user: dict[str, Any] = Depends(require_permission("files:decrypt")),
) -> Response:
    rec, plain = get_cas_store().download(file_id, user, passphrase=x_encryption_passphrase)
    return Response(
        content=plain,
        media_type=rec.get("content_type") or "application/octet-stream",
        headers={
            "Content-Disposition": f'attachment; filename="{rec["filename"]}"',
            "X-Content-SHA256": rec["sha256"],
            "X-Storage-Encrypted": "true" if rec["encrypted"] else "false",
            "X-Storage-Deduplicated": "true" if rec["deduplicated"] else "false",
            "Cache-Control": "no-store",
        },
    )


@router.get("/files")
async def api_list_secure_files(
    user: dict[str, Any] = Depends(require_permission("files:read")),
) -> dict[str, Any]:
    return {"items": get_cas_store().list_files(user)}


@router.delete("/files/{file_id}")
async def api_delete_secure_file(
    file_id: str,
    user: dict[str, Any] = Depends(require_permission("files:delete")),
    _csrf: None = Depends(require_csrf),
) -> dict[str, Any]:
    return get_cas_store().delete(file_id, user)


@router.post("/gc")
async def api_run_storage_gc(
    _user: dict[str, Any] = Depends(require_permission("storage:gc")),
    _csrf: None = Depends(require_csrf),
) -> dict[str, Any]:
    return get_cas_store().run_gc()


@router.get("/stats")
async def api_storage_stats(
    _user: dict[str, Any] = Depends(require_permission("storage:stats")),
) -> dict[str, Any]:
    return get_cas_store().stats()
