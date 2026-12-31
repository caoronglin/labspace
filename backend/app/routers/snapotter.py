"""snapotter 路由（由 ops/split_main_module.py 从 main.py 搬出）。"""
from __future__ import annotations

import json
import logging
import re
from typing import Any
from urllib.parse import quote

from fastapi import (
    APIRouter,
    Depends,
    File,
    Form,
    HTTPException,
    Query,
    Response,
    UploadFile,
)

from .. import (
    snapotter as snapotter_mod,
)
from ..config import settings
from ..security import (
    has_role,
    require_csrf,
    require_user,
)
from ..uploads import read_upload_capped as _read_upload_capped

log = logging.getLogger("labspace.routers.snapotter")

router = APIRouter()


# ------------------------------------------------------------------ SnapOtter 代理

#: SnapOtter 作业归属（只在内存里记近期的，重启后旧作业仅管理员可查）。
_SNAPOTTER_JOB_OWNERS: dict[str, str] = {}
_SNAPOTTER_JOB_OWNERS_MAX = 4096
_SNAPOTTER_RESULT_OWNERS:dict[str,str]={}

def _remember_snapotter_owner(job_id: str, user: dict[str, Any]) -> None:
    if not job_id:
        return
    if len(_SNAPOTTER_JOB_OWNERS) >= _SNAPOTTER_JOB_OWNERS_MAX:
        _SNAPOTTER_JOB_OWNERS.pop(next(iter(_SNAPOTTER_JOB_OWNERS)), None)
    owner = str(user.get("sub") or "")
    if owner and (job_id not in _SNAPOTTER_JOB_OWNERS or _SNAPOTTER_JOB_OWNERS[job_id] == owner):
        _SNAPOTTER_JOB_OWNERS[job_id] = owner

def _snapotter_job_allowed(job_id: str, user: dict[str, Any]) -> bool:
    if has_role(user, settings.admin_roles):
        return True
    owner = _SNAPOTTER_JOB_OWNERS.get(job_id)
    return bool(owner) and owner == str(user.get("sub") or "")


def _remember_results(result:dict[str,Any],user:dict[str,Any])->None:
    owner=str(user.get("sub") or "")
    if not owner:return
    def visit(value:Any,depth:int=0):
        if depth>6:return
        if isinstance(value,list):
            for it in value[:128]:visit(it,depth+1)
        elif isinstance(value,dict):
            for key,item in value.items():
                if key in {"downloadUrl","outputUrl","download_url","output_url","url"} and isinstance(item,str):
                    try:
                        path=snapotter_mod.resolve_download(item)
                        if not re.match(r"^/api/v1/(?:jobs|files|output|outputs|download|downloads|results)/",path):continue
                        if len(_SNAPOTTER_RESULT_OWNERS)>=8192:_SNAPOTTER_RESULT_OWNERS.pop(next(iter(_SNAPOTTER_RESULT_OWNERS)),None)
                        existing=_SNAPOTTER_RESULT_OWNERS.get(path)
                        if not existing or existing==owner:_SNAPOTTER_RESULT_OWNERS[path]=owner
                    except ValueError:pass
                elif key in {"result","outputs","files","output"} and isinstance(item,(list,dict)):visit(item,depth+1)
    visit(result)

@router.get("/api/snapotter/status")
async def api_snapotter_status(_: dict = Depends(require_user)) -> dict[str, Any]:
    """SnapOtter 服务探活 + 工具总数。"""
    ok, detail = await snapotter_mod.probe()
    tools=snapotter_mod.catalog_snapshot()
    return {
        "configured": snapotter_mod.is_configured(),
        "up": ok,
        "detail": detail,
        "toolCount": len(tools),
    }

@router.get("/api/snapotter/tools")
async def api_snapotter_tools(_: dict = Depends(require_user)) -> dict[str, Any]:
    """工具目录（原生 REST 调用，不使用 iframe）。"""
    try:
        tools = await snapotter_mod.get_tool_catalog()
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"SnapOtter 工具目录不可用（{type(exc).__name__}）") from exc
    return {"tools": tools, "count": len(tools)}

@router.post("/api/snapotter/run")
async def api_snapotter_run(
    section: str = Query(..., min_length=1, max_length=64),
    tool_id: str = Query(..., min_length=1, max_length=96),
    file: list[UploadFile] = File(...),
    settings_json: str = Form("{}"),
    user: dict = Depends(require_user),
    __: None = Depends(require_csrf),
) -> dict[str, Any]:
    """按工具契约上传一个或多个文件并提交处理任务。"""
    if len(settings_json)>65536:
        raise HTTPException(status_code=400,detail="参数过长")
    try:
        parsed=json.loads(settings_json or "{}")
        if not isinstance(parsed,dict):raise ValueError("JSON object required")
    except (TypeError,ValueError) as exc:
        raise HTTPException(status_code=400,detail="请填写有效的工具设置") from exc
    try:
        catalog=await snapotter_mod.get_tool_catalog()
    except Exception as exc:
        raise HTTPException(status_code=503,detail="工具目录暂不可用，无法验证输入要求") from exc
    tool=next((t for t in catalog if t["section"]==section and t["id"]==tool_id),None)
    if not tool or tool.get("inputMode")=="unsupported":
        raise HTTPException(status_code=400,detail="该工具需要专用输入，不能用普通文件处理接口")
    if not tool["minFiles"]<=len(file)<=tool["maxFiles"]:
        raise HTTPException(status_code=400,detail=f"此工具需上传 {tool['minFiles']}–{tool['maxFiles']} 个文件")
    parts=[]
    remaining=snapotter_mod.MAX_UPLOAD
    try:
        for upload in file:
            content=await _read_upload_capped(upload,remaining)
            if not content:raise HTTPException(status_code=400,detail="上传文件为空")
            remaining-=len(content)
            parts.append((upload.filename or "input.bin",content,upload.content_type or "application/octet-stream"))
        result=await snapotter_mod.submit_files(section,tool_id,parts,settings_json or "{}")
    except HTTPException:
        raise
    except ValueError as exc:
        raise HTTPException(status_code=400,detail="输入或工具设置无效") from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"SnapOtter 处理失败（{type(exc).__name__}）") from exc
    _remember_snapotter_owner(str(result.get("jobId") or result.get("job_id") or ""), user)
    _remember_results(result,user)
    return result

@router.get("/api/snapotter/jobs/{job_id}")
async def api_snapotter_job(job_id: str, user: dict = Depends(require_user)) -> dict[str, Any]:
    """任务状态（门户轮询用，替代 SnapOtter 的 SSE）。"""
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,128}", job_id or ""):
        raise HTTPException(status_code=400, detail="作业 ID 非法")
    if not _snapotter_job_allowed(job_id, user):
        raise HTTPException(status_code=404, detail="作业不存在")
    try:
        result=await snapotter_mod.job_status(job_id)
        # A privileged operator can check a job's state but cannot transfer its
        # download grant into their own account.
        owner=_SNAPOTTER_JOB_OWNERS.get(job_id)
        if owner:_remember_results(result,{"sub":owner})
        return result
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"任务状态查询失败（{type(exc).__name__}）") from exc

@router.get("/api/snapotter/pipelines")
async def api_snapotter_pipelines(user: dict = Depends(require_user)) -> dict[str, Any]:
    """流水线列表。"""
    if not has_role(user,settings.admin_roles):
        raise HTTPException(status_code=403,detail="该服务的共享流水线仅管理员可查看")
    try:
        return await snapotter_mod.list_pipelines()
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"流水线查询失败（{type(exc).__name__}）") from exc

@router.get("/api/snapotter/download")
async def api_snapotter_download(url: str = Query(..., min_length=1,max_length=4096), user: dict = Depends(require_user)):
    """代理下载 SnapOtter 处理结果（API Key 不下发到浏览器）。"""
    try:
        path=snapotter_mod.resolve_download(url)
        if _SNAPOTTER_RESULT_OWNERS.get(path)!=str(user.get("sub") or ""):
            raise HTTPException(status_code=404,detail="结果不可访问或已过期，请从本人任务重新获取")
        content, name = await snapotter_mod.download(url)
    except HTTPException:
        raise
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"结果下载失败（{type(exc).__name__}）") from exc
    return Response(
        content=content,
        media_type="application/octet-stream",
        headers={"Content-Disposition": "attachment; filename*=UTF-8''"+quote(name,safe=""),"X-Content-Type-Options":"nosniff"},
    )
