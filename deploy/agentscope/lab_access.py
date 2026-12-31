"""Native AgentScope resource access: explicit, read-only knowledge sharing.
Personal agents, workspaces, memory and credentials are never shared by role.
The administrator can list exact owner:knowledge-base-ID pairs in deployment config.
"""
from __future__ import annotations
import logging
import os
import time
from typing import Any
from agentscope.app.access import ResourceAccessPolicyBase, ResourceKind, ResourcePermission, ResourceRef
from lab_portal import PortalClient

log = logging.getLogger("labspace.access")
_SHARED_READER_ROLES = frozenset({"lab-teacher", "lab-admin", "lab-superadmin"})
_CACHE_TTL = 15.0
PORTAL = PortalClient()


class LabResourceAccessPolicy(ResourceAccessPolicyBase):
    def __init__(self) -> None:
        self._roles: dict[str, tuple[float, frozenset[str]]] = {}

    async def _viewer_roles(self, viewer_id: str) -> frozenset[str]:
        user = str(viewer_id or "").strip()
        if not user:
            return frozenset()
        cached = self._roles.get(user)
        now = time.monotonic()
        if cached and now - cached[0] < _CACHE_TTL:
            return cached[1]
        result = await PORTAL._request("GET", f"{PORTAL.backend_base}/api/agent/internal/share-role", user_id=user)
        roles = frozenset(str(r).strip().lower() for r in result.get("data", {}).get("roles", [])) if result.get("ok") else frozenset()
        if len(self._roles) >= 1024:
            self._roles.pop(next(iter(self._roles)))
        self._roles[user] = (now, roles)
        return roles

    async def list_accessible(self, viewer_id: str, kind: ResourceKind, storage: Any) -> list[ResourceRef]:
        if kind is not ResourceKind.KNOWLEDGE_BASE:
            return []
        pairs = {tuple(part.strip().split(":",1)) for part in os.getenv("LABSPACE_AGENT_SHARED_KBS","").split(",") if ":" in part.strip()}
        if not pairs or not (await self._viewer_roles(viewer_id)).intersection(_SHARED_READER_ROLES):
            return []
        refs=[]
        for owner, rid in sorted(pairs):
            if not owner or not rid or owner == str(viewer_id):
                continue
            try:
                record = await storage.get_knowledge_base(owner, rid)
            except Exception:
                log.debug("Explicit knowledge share unavailable")
                continue
            if record is not None:
                refs.append(ResourceRef(kind=kind,owner_id=owner,resource_id=rid,permission=ResourcePermission.READ))
        return refs
