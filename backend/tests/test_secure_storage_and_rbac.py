"""Tests for SHA-256 deduplication, AES-256-GCM encrypted upload/download, GC, quota, and fine-grained RBAC."""
from __future__ import annotations

import hashlib
import os
from pathlib import Path

from fastapi.testclient import TestClient

from app import main as main_mod
from app import permissions, secure_storage
from app.security import issue_session


def _auth_cookies(sub: str, roles: list[str], csrf: str = "test-csrf-token") -> tuple[dict[str, str], dict[str, str]]:
    tok = issue_session({"id": sub, "email": f"{sub}@lab.local", "name": sub, "roles": roles})
    return {"labspace_session": tok, "labspace_csrf": csrf}, {"X-CSRF-Token": csrf}


def test_rbac_role_normalization_and_scopes():
    # Legacy academic-title roles map cleanly to lab-researcher with dispatch capability
    perms_phd = set(permissions.effective_permissions(["lab-phd"]))
    assert "workbench:dispatch" in perms_phd
    assert "files:encrypt" in perms_phd
    assert "storage:gc" not in perms_phd

    perms_guest = set(permissions.effective_permissions(["lab-guest"]))
    assert "knowledge:read" in perms_guest
    assert "files:encrypt" not in perms_guest

    perms_admin = set(permissions.effective_permissions(["lab-admin"]))
    assert "storage:gc" in perms_admin
    assert "admin:users" in perms_admin


def test_secure_storage_dedup_encryption_acl_and_gc(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("LABSPACE_CAS_DIR", str(tmp_path / "cas"))
    secure_storage._STORE = None
    client = TestClient(main_mod.app)

    alice_cookies, alice_headers = _auth_cookies("alice", ["lab-student"])
    bob_cookies, bob_headers = _auth_cookies("bob", ["lab-student"])
    admin_cookies, admin_headers = _auth_cookies("root", ["lab-admin"])
    guest_cookies, guest_headers = _auth_cookies("guest1", ["lab-guest"])

    payload = b">ZmRA3_seq\nATGGCCCGCTTCGACGAGCTGATCTGA\n" * 4
    digest = hashlib.sha256(payload).hexdigest()

    # 1. Guest is blocked by fine-grained RBAC (files:encrypt)
    r_guest = client.post(
        "/api/storage/upload",
        files={"file": ("seq.fasta", payload, "text/plain")},
        data={"encrypted": "true"},
        cookies=guest_cookies,
        headers=guest_headers,
    )
    assert r_guest.status_code == 403

    # 2. Alice uploads encrypted file
    r1 = client.post(
        "/api/storage/upload",
        files={"file": ("zmra3.fasta", payload, "text/plain")},
        data={"encrypted": "true"},
        cookies=alice_cookies,
        headers=alice_headers,
    )
    assert r1.status_code == 200, r1.text
    f1 = r1.json()
    assert f1["sha256"] == digest
    assert f1["encrypted"] is True
    assert f1["deduplicated"] is False

    # Verify on-disk blob is ciphertext (does not contain plaintext)
    store = secure_storage.get_cas_store()
    raw_blob = store._blob_path(f1["blob_key"]).read_bytes()
    assert b"ATGGCCCGCTTCGACGAGCTGATCTGA" not in raw_blob

    # 3. Dedup preflight check hits
    chk = client.post(
        "/api/storage/dedup/check",
        json={"sha256": digest, "encrypted": True},
        cookies=bob_cookies,
        headers=bob_headers,
    )
    assert chk.status_code == 200
    assert chk.json()["exists"] is True

    # 4. Bob uploads identical payload with shared_with=alice -> deduplicated!
    r2 = client.post(
        "/api/storage/upload",
        files={"file": ("dup.fasta", payload, "text/plain")},
        data={"encrypted": "true", "shared_with": "alice"},
        cookies=bob_cookies,
        headers=bob_headers,
    )
    assert r2.status_code == 200
    f2 = r2.json()
    assert f2["deduplicated"] is True
    assert f2["blob_key"] == f1["blob_key"]

    # 5. Anti-IDOR ACL check: Bob cannot download Alice's private file
    r_idor = client.get(f"/api/storage/download/{f1['id']}", cookies=bob_cookies)
    assert r_idor.status_code == 403

    # Alice can download & decrypt both her file and Bob's shared file
    r_dl1 = client.get(f"/api/storage/download/{f1['id']}", cookies=alice_cookies)
    assert r_dl1.status_code == 200
    assert r_dl1.content == payload
    assert r_dl1.headers.get("x-content-sha256") == digest

    r_dl2 = client.get(f"/api/storage/download/{f2['id']}", cookies=alice_cookies)
    assert r_dl2.status_code == 200
    assert r_dl2.content == payload

    # 6. User-passphrase encrypted upload & wrong-passphrase rejection
    r3 = client.post(
        "/api/storage/upload",
        files={"file": ("secret.vcf", payload, "text/plain")},
        data={"encrypted": "true"},
        cookies=alice_cookies,
        headers={**alice_headers, "X-Encryption-Passphrase": "lab-secret-pass"},
    )
    assert r3.status_code == 200
    f3 = r3.json()
    assert client.get(
        f"/api/storage/download/{f3['id']}",
        cookies=alice_cookies,
        headers={"X-Encryption-Passphrase": "wrong-pass"},
    ).status_code == 403
    ok3 = client.get(
        f"/api/storage/download/{f3['id']}",
        cookies=alice_cookies,
        headers={"X-Encryption-Passphrase": "lab-secret-pass"},
    )
    assert ok3.status_code == 200 and ok3.content == payload

    # 7. Only admin can trigger GC (student gets 403)
    assert client.post("/api/storage/gc", cookies=alice_cookies, headers=alice_headers).status_code == 403

    # Delete f1 and f2 -> physical blob ref_count drops to 0 -> admin GC reclaims it
    assert client.delete(f"/api/storage/files/{f1['id']}", cookies=alice_cookies, headers=alice_headers).status_code == 200
    assert client.delete(f"/api/storage/files/{f2['id']}", cookies=bob_cookies, headers=bob_headers).status_code == 200

    gc_res = client.post("/api/storage/gc", cookies=admin_cookies, headers=admin_headers)
    assert gc_res.status_code == 200
    gc_data = gc_res.json()
    assert gc_data["swept_blobs"] >= 1
    assert gc_data["reclaimed_bytes"] > 0
