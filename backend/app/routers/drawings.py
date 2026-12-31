"""drawings 路由（由 ops/split_main_module.py 从 main.py 搬出）。"""
from __future__ import annotations

import os
import re
import xml.etree.ElementTree as ET
from urllib.parse import quote
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request

from .. import db
from ..admin_research import labgo_user_request, go_detail_zh
from ..config import settings
from ..routers.deps import (
    safe_component as _safe_component,
)
from ..security import require_csrf, require_user

router = APIRouter()


# draw.io 图形内容安全白名单（禁止 DOCTYPE/ENTITY/script/javascript:）
XML_FORBIDDEN = re.compile(r"<!DOCTYPE|<!ENTITY|<script|javascript:", re.IGNORECASE)


# ------------------------------------------------------------------ Linux 命令库

CMD_ROOT = os.getenv("LABSPACE_COMMANDS_DIR", "/opt/labspace/cmd")
CMD_INDEX = os.getenv("LABSPACE_COMMANDS_INDEX", "/opt/labspace/cmd-index.json")
_cmd_index: dict[str, dict[str, str]] | None = None


def _validate_drawing_xml(content: str) -> str:
    if len(content.encode()) > settings.max_upload_bytes:
        raise HTTPException(413, "图形文件过大")
    if XML_FORBIDDEN.search(content):
        raise HTTPException(400, "图形内容包含不允许的构造")
    try:
        root = ET.fromstring(content)
    except ET.ParseError:
        raise HTTPException(400, "图形 XML 格式不完整或无效") from None
    if root.tag.split("}")[-1] not in {"mxfile", "mxGraphModel", "svg"}:
        raise HTTPException(400, "不是有效的流程图内容")
    for element in root.iter():
        if element.tag.split("}")[-1].lower() in {"script", "foreignobject"} or any(k.split("}")[-1].lower().startswith("on") for k in element.attrib):
            raise HTTPException(400, "图形包含不安全的脚本或事件处理")
    return content


# ------------------------------------------------------------------ 绘图路由
@router.get("/api/drawings")
async def api_list_drawings(user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    return {"drawings": db.list_drawings(user["sub"])}


@router.get("/api/drawings/{drawing_id}")
async def api_get_drawing(drawing_id: str, user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    row = db.get_drawing(user["sub"], drawing_id)
    if not row:
        raise HTTPException(status_code=404, detail="图形不存在")
    return row


@router.post("/api/drawings")
async def api_save_drawing(
    request: Request,
    user: dict[str, Any] = Depends(require_user),
    _: None = Depends(require_csrf),
) -> dict[str, Any]:
    payload = await request.json()
    name = _safe_component(str(payload.get("name") or "diagram"), "diagram")
    content = _validate_drawing_xml(str(payload.get("content") or ""))
    row = db.save_drawing(user["sub"], name, content)
    return {"ok": True, **row}


@router.put("/api/drawings/{drawing_id}")
async def api_update_drawing(
    drawing_id: str,
    request: Request,
    user: dict[str, Any] = Depends(require_user),
    _: None = Depends(require_csrf),
) -> dict[str, Any]:
    payload = await request.json()
    name = _safe_component(str(payload.get("name") or "diagram"), "diagram")
    content = _validate_drawing_xml(str(payload.get("content") or ""))
    if not db.update_drawing(user["sub"], _safe_component(drawing_id, "d"), name, content):
        raise HTTPException(404, "图形不存在")
    return {"ok": True}


@router.post("/api/drawings/{drawing_id}/rename")
async def api_rename_drawing(
    drawing_id: str,
    request: Request,
    user: dict = Depends(require_user),
    _: None = Depends(require_csrf),
) -> dict[str, Any]:
    payload = await request.json()
    name = _safe_component(str(payload.get("name") or "diagram"), "diagram")
    if not db.rename_drawing(user["sub"], _safe_component(drawing_id, "d"), name):
        raise HTTPException(404, "图形不存在")
    return {"ok": True, "name": name}


@router.get("/api/drawings/{drawing_id}/download")
async def api_download_drawing(drawing_id: str, user: dict = Depends(require_user)):
    from fastapi.responses import Response

    row = db.get_drawing(user["sub"], _safe_component(drawing_id, "d"))
    if not row:
        raise HTTPException(status_code=404, detail="图形不存在")
    return Response(
        content=row["content"],
        media_type="application/xml",
        headers={"Content-Disposition": "attachment; filename=diagram.drawio; filename*=UTF-8''" + quote(str(row["name"]).removesuffix(".drawio")+".drawio",safe="")},
    )


@router.delete("/api/drawings/{drawing_id}")
async def api_delete_drawing(
    drawing_id: str, user: dict[str, Any] = Depends(require_user), _: None = Depends(require_csrf)
) -> dict[str, Any]:
    if not db.delete_drawing(user["sub"], drawing_id):
        raise HTTPException(404, "图形不存在")
    return {"ok": True}


@router.post("/api/drawings/{drawing_id}/export")
async def api_export_drawing(
    drawing_id: str,
    request: Request,
    user: dict[str, Any] = Depends(require_user),
    _: None = Depends(require_csrf),
) -> dict[str, Any]:
    """把图形写入用户自己的实验室文件目录（受控路径 + 内容校验）。"""
    row = db.get_drawing(user["sub"], drawing_id)
    if not row:
        raise HTTPException(status_code=404, detail="图形不存在")
    payload = await request.json()
    content = _validate_drawing_xml(str(payload.get("content") or row["content"]))
    name = _safe_component(str(payload.get("name") or row["name"]), "diagram")
    if not name.endswith(".drawio"):
        name += ".drawio"
    # Go file core owns identity, ACL, quota, symlink checks and atomic publication.
    # Never infer a home from display name, and never open a host filesystem path here.
    home = str(user.get("email") or "").split("@", 1)[0]
    if not re.fullmatch(r"[A-Za-z0-9._-]{1,128}", home) or home in {".", ".."}:
        raise HTTPException(409, "当前账号没有可用的个人文件身份，请联系管理员")
    directory = f"{home}/drawio"
    status, result = await labgo_user_request("POST", "/v1/files/mkdir", request, json_body={"source":"users","path":directory})
    if status not in {200,409}:
        raise HTTPException(status if status<500 else 502, "无法准备个人图形目录：" + go_detail_zh(str(result.get("error") or status)))
    overwrite = payload.get("overwrite") is True
    status, result = await labgo_user_request("POST", "/v1/files/upload", request,
        params={"source":"users", "dir":directory, "overwrite":"1" if overwrite else "0"},
        files={"file":(name,content.encode("utf-8"),"application/xml")})
    if status == 409:
        raise HTTPException(409, "同名文件已存在，需明确确认覆盖")
    if status != 200:
        raise HTTPException(status if status<500 else 502, "导出至个人文件失败：" + go_detail_zh(str(result.get("error") or status)))
    entry = result.get("entry") or {}
    return {"ok":True,"path":str(entry.get("path") or directory + "/" + name),"note":"已写入个人文件，可在文件管理中查看"}


# ------------------------------------------------------------------ 管理端


