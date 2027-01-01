"""Persistent, default-off platform feature availability. Never deletes operational data."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from psycopg2.extras import Json
from pydantic import BaseModel, ConfigDict, StrictBool
from . import audit, db
from .research_hub import store
from .security import require_admin, require_csrf, require_user

router = APIRouter()
KEY = "lab_operations"


def operations_enabled() -> bool:
    # No process-local cache; workers agree immediately. Missing record is disabled.
    rows = db.query("SELECT enabled FROM labspace.platform_features WHERE name=%s", (KEY,))
    return bool(rows and rows[0]["enabled"])


def require_operations(user: dict = Depends(require_user)) -> None:
    if not operations_enabled():
        raise HTTPException(status_code=403, detail="实验室运营已暂停，管理员可在配置中重新启用")


@router.get("/api/features")
def features(user: dict = Depends(require_user)):
    return {"labOperations": operations_enabled()}


class FeatureUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    enabled: StrictBool


@router.put("/api/admin/features/lab-operations")
def update_operations(payload: FeatureUpdate, admin: dict = Depends(require_admin), csrf: None = Depends(require_csrf)):
    actor = admin.get("email", "").split("@")[0] or admin.get("name") or admin["sub"]
    with store.transaction() as cur:
        # Serialize toggles and include audit in the same transaction, not best-effort.
        old = store.one(cur, "SELECT enabled FROM labspace.platform_features WHERE name=%s FOR UPDATE", (KEY,))
        previous = bool(old and old["enabled"])
        if old is None:
            raise HTTPException(503, "功能配置不可用，请联系管理员")
        if previous != payload.enabled:
            cur.execute("UPDATE labspace.platform_features SET enabled=%s,updated_at=now(),updated_by=%s WHERE name=%s", (payload.enabled, actor, KEY))
            cur.execute("INSERT INTO labspace.account_audit(actor,action,target,detail,ip) VALUES(%s,%s,%s,%s,%s)",
                        (actor, "feature.update", KEY, Json({"before": previous, "after": payload.enabled}), audit.current_ip()))
    return {"labOperations": payload.enabled}
