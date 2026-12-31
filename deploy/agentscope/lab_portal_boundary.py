"""Authenticate all service requests and constrain native local-workspace file routes."""
from __future__ import annotations
import hashlib
import hmac
import os
import time
from fastapi import HTTPException, Request
from fastapi.responses import JSONResponse
from lab_tool_policy import contained


def signed_headers(user_id: str, secret: str) -> dict[str, str]:
    stamp = str(int(time.time()))
    signature = hmac.new(secret.encode(), f"labspace-native-v1\0{user_id}\0{stamp}".encode(), hashlib.sha256).hexdigest()
    return {"X-User-ID": user_id, "X-Lab-Portal-Proof": stamp + "." + signature}


def verify_proof(user_id: str, proof: str, secret: str, *, now: float | None = None) -> bool:
    if not user_id or not secret or "." not in proof:
        return False
    stamp, signature = proof.split(".", 1)
    try:
        age = abs((time.time() if now is None else now) - int(stamp))
    except (ValueError, OverflowError):
        return False
    if age > 120:
        return False
    expected = hmac.new(secret.encode(), f"labspace-native-v1\0{user_id}\0{stamp}".encode(), hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, signature)


def install_portal_boundary(app, secret: str):
    """Use the documented native app.state workspace service, retaining native route handlers."""
    @app.middleware("http")
    async def portal_boundary(request: Request, call_next):
        path = request.url.path.rstrip("/")
        if path == "/healthz" and request.method == "GET":
            return await call_next(request)
        user = request.headers.get("X-User-ID", "")
        proof = request.headers.get("X-Lab-Portal-Proof", "")
        if not verify_proof(user, proof, secret):
            return JSONResponse({"detail": "portal service authentication required"}, 401)
        if path in {"/workspace/directories", "/workspace/files", "/workspace/files/download-token"}:
            params = request.query_params
            if "token" in params or path.endswith("/download-token"):
                return JSONResponse({"detail": "download through the authenticated portal"}, 403)
            if not params.get("agent_id") or not params.get("session_id"):
                return JSONResponse({"detail": "workspace session required"}, 400)
            try:
                workspace = await request.app.state.workspace_service.resolve(user, params["agent_id"], params["session_id"])
            except HTTPException as exc:
                return JSONResponse({"detail": "workspace not available"}, exc.status_code)
            raw = params.get("path") or workspace.workdir
            if not contained(workspace.workdir, raw, workspace.workdir):
                return JSONResponse({"detail": "path outside owned workspace"}, 403)
            # Local special files (FIFO/device/socket) can block or expose process state.
            candidate = os.path.realpath(os.path.join(workspace.workdir, raw))
            if path == "/workspace/files" and os.path.exists(candidate) and not os.path.isfile(candidate):
                return JSONResponse({"detail": "regular files only"}, 403)
        return await call_next(request)
