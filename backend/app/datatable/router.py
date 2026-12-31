"""多维表格的 HTTP 接口。

路由前缀 ``/api/datatable``。返回结构与前端表格组件的既有约定一致
（字段用 ``select_options``、行用「字段名 → 值」、列表用
``{count, next, previous, results}`` 分页信封），因此前端可以零改动
从 Baserow 切到自研实现。

写操作一律要求 CSRF 令牌（:func:`app.security.require_csrf`）。
"""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, File, HTTPException, Query, Response, UploadFile
from pydantic import BaseModel, Field

from ..security import require_csrf, require_user
from . import extras, service
from .fields import FieldError

router = APIRouter(prefix="/api/datatable", tags=["datatable"])


# ------------------------------------------------------------------ 请求模型


class WorkspaceCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)


class DatabaseCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)


class TableCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)


class FieldCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    type: str = Field(min_length=1, max_length=32)
    options: dict[str, Any] = Field(default_factory=dict)


class FieldRename(BaseModel):
    name: str = Field(min_length=1, max_length=120)


class FieldOptions(BaseModel):
    options: dict[str, Any] = Field(default_factory=dict)


class RowValues(BaseModel):
    """行取值。前端直接发「字段名 → 值」的字典，这里保留 values 包装以兼容旧调用。"""

    values: dict[str, Any] = Field(default_factory=dict)


class RowBatchUpdate(BaseModel):
    items: list[dict[str, Any]] = Field(default_factory=list, max_length=200)


class RowBatchDelete(BaseModel):
    items: list[int] = Field(default_factory=list, max_length=200)


class ViewCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    type: str = Field(default="grid", max_length=32)


class ViewUpdate(BaseModel):
    name: str | None = Field(default=None, max_length=120)
    type: str | None = Field(default=None, max_length=32)
    filter_type: str | None = Field(default=None, max_length=8)
    filters_disabled: bool | None = None


class ViewFilterCreate(BaseModel):
    field: int = Field(ge=1)
    type: str = Field(min_length=1, max_length=64)
    value: Any = ""
    group: int | None = None


class ViewSortCreate(BaseModel):
    field: int = Field(ge=1)
    order: str = Field(default="ASC", max_length=8)
    type: str | None = Field(default=None, max_length=32)


class CommentCreate(BaseModel):
    message: str = Field(min_length=1, max_length=10000)


class MemberInvite(BaseModel):
    email: str = Field(min_length=3, max_length=200)
    #: 角色。前端历史上用 permissions 这个名字，两边都收。
    role: str = Field(default="viewer", max_length=16)
    permissions: str | None = Field(default=None, max_length=16)


class MemberUpdate(BaseModel):
    role: str | None = Field(default=None, max_length=16)
    permissions: str | None = Field(default=None, max_length=16)


class TrashRestore(BaseModel):
    trash_item_id: int = Field(ge=1)


class FieldOptionsUpdate(BaseModel):
    options: dict[str, Any] = Field(default_factory=dict)


# ------------------------------------------------------------------ 错误翻译


def _row_values(payload: dict[str, Any]) -> dict[str, Any]:
    """行取值：既接受直接给的字段字典，也接受 {values: {...}} 包装。"""
    if not isinstance(payload, dict):
        return {}
    inner = payload.get("values")
    if isinstance(inner, dict):
        return inner
    return {k: v for k, v in payload.items() if k != "id"}


def _guard(fn, *args, **kwargs):
    """把领域异常翻译成 HTTP 语义。"""
    try:
        return fn(*args, **kwargs)
    except service.NotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except service.PermissionError_ as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    except FieldError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


# ------------------------------------------------------------------ 工作区


@router.get("/overview")
def api_overview(user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    return _guard(service.overview, user)


@router.post("/workspaces", dependencies=[Depends(require_csrf)])
def api_create_workspace(
    payload: WorkspaceCreate,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    return _guard(service.create_workspace, payload.name.strip(), user)


@router.delete("/workspaces/{workspace_id}", dependencies=[Depends(require_csrf)])
def api_delete_workspace(
    workspace_id: int,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    _guard(service.delete_workspace, workspace_id, user)
    return {"ok": True}


@router.post("/workspaces/{workspace_id}/databases", dependencies=[Depends(require_csrf)])
def api_create_database(
    workspace_id: int,
    payload: DatabaseCreate,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    return _guard(service.create_database, workspace_id, payload.name.strip(), user)


@router.delete("/databases/{database_id}", dependencies=[Depends(require_csrf)])
def api_delete_database(
    database_id: int,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    _guard(service.delete_database, database_id, user)
    return {"ok": True}


@router.get("/databases/{database_id}/tables")
def api_list_tables(
    database_id: int,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    tables = _guard(service.list_tables, database_id, user)
    return {"tables": tables}


@router.post("/databases/{database_id}/tables", dependencies=[Depends(require_csrf)])
def api_create_table(
    database_id: int,
    payload: TableCreate,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    return _guard(service.create_table, database_id, payload.name.strip(), user)


@router.delete("/tables/{table_id}", dependencies=[Depends(require_csrf)])
def api_delete_table(
    table_id: int,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    _guard(service.delete_table, table_id, user)
    return {"ok": True}


# ------------------------------------------------------------------ 字段


@router.get("/tables/{table_id}/fields")
def api_list_fields(
    table_id: int,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    return {"fields": _guard(service.fields_payload, table_id)}


@router.post("/tables/{table_id}/fields", dependencies=[Depends(require_csrf)])
def api_create_field(
    table_id: int,
    payload: FieldCreate,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    return _guard(service.create_field, table_id, payload.name.strip(), payload.type, payload.options, user)


@router.patch("/tables/{table_id}/fields/{field_id}", dependencies=[Depends(require_csrf)])
def api_rename_field(
    table_id: int,
    field_id: int,
    payload: FieldRename,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    return _guard(service.rename_field, field_id, payload.name.strip(), user)


@router.patch("/tables/{table_id}/fields/{field_id}/options", dependencies=[Depends(require_csrf)])
def api_update_field_options(
    table_id: int,
    field_id: int,
    payload: FieldOptions,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    return _guard(service.update_field_options, field_id, payload.options, user)


@router.delete("/tables/{table_id}/fields/{field_id}", dependencies=[Depends(require_csrf)])
def api_delete_field(
    table_id: int,
    field_id: int,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    _guard(service.delete_field, field_id, user)
    return {"ok": True}


# ------------------------------------------------------------------ 行


@router.get("/tables/{table_id}/rows")
def api_list_rows(
    table_id: int,
    user: dict[str, Any] = Depends(require_user),
    page: int = Query(default=1, ge=1, le=100000),
    size: int = Query(default=50, ge=1, le=500),
    search: str = Query(default="", max_length=200),
    view_id: int | None = Query(default=None),
    order_by: str = Query(default="", max_length=200),
    date_field: int | None = Query(default=None),
    date_from: str = Query(default="", max_length=10),
    date_to: str = Query(default="", max_length=10),
) -> dict[str, Any]:
    return _guard(
        service.list_rows,
        table_id,
        user,
        page=page,
        size=size,
        search=search,
        view_id=view_id, order_by=order_by, date_field=date_field, date_from=date_from, date_to=date_to,
    )


@router.post("/tables/{table_id}/rows", dependencies=[Depends(require_csrf)])
def api_create_row(
    table_id: int,
    payload: dict[str, Any],
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    return _guard(service.create_row, table_id, _row_values(payload), user)


@router.patch("/tables/{table_id}/rows/{row_id}", dependencies=[Depends(require_csrf)])
def api_update_row(
    table_id: int,
    row_id: int,
    payload: dict[str, Any],
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    return _guard(service.update_row, table_id, row_id, _row_values(payload), user)


@router.delete("/tables/{table_id}/rows/{row_id}", dependencies=[Depends(require_csrf)])
def api_delete_row(
    table_id: int,
    row_id: int,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    _guard(service.delete_row, table_id, row_id, user)
    return {"ok": True}


@router.patch("/tables/{table_id}/rows/batch", dependencies=[Depends(require_csrf)])
def api_batch_update_rows(
    table_id: int,
    payload: RowBatchUpdate,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    return _guard(service.batch_update_rows, table_id, payload.items, user)


@router.post("/tables/{table_id}/rows/batch-delete", dependencies=[Depends(require_csrf)])
def api_batch_delete_rows(
    table_id: int,
    payload: RowBatchDelete,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    return _guard(service.batch_delete_rows, table_id, payload.items, user)


@router.get("/tables/{table_id}/export/csv")
def api_export_rows(
    table_id: int,
    user: dict[str, Any] = Depends(require_user),
) -> str:
    return _guard(service.export_rows, table_id, user)


# ------------------------------------------------------------------ 视图


@router.get("/tables/{table_id}/views")
def api_list_views(
    table_id: int,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    return {"views": _guard(service.list_views, table_id, user)}


@router.post("/tables/{table_id}/views", dependencies=[Depends(require_csrf)])
def api_create_view(
    table_id: int,
    payload: ViewCreate,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    return _guard(service.create_view, table_id, payload.name.strip(), payload.type, user)


@router.patch("/tables/{table_id}/views/{view_id}", dependencies=[Depends(require_csrf)])
def api_update_view(
    table_id: int,
    view_id: int,
    payload: ViewUpdate,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    changes = {k: v for k, v in payload.model_dump().items() if v is not None}
    return _guard(service.update_view, view_id, changes, user)


@router.delete("/tables/{table_id}/views/{view_id}", dependencies=[Depends(require_csrf)])
def api_delete_view(
    table_id: int,
    view_id: int,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    _guard(service.delete_view, view_id, user)
    return {"ok": True}


@router.post("/tables/{table_id}/views/{view_id}/filters", dependencies=[Depends(require_csrf)])
def api_add_view_filter(
    table_id: int,
    view_id: int,
    payload: ViewFilterCreate,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    return _guard(service.add_view_filter, view_id, payload.model_dump(), user)


@router.delete("/tables/{table_id}/views/{view_id}/filters/{filter_id}", dependencies=[Depends(require_csrf)])
def api_delete_view_filter(
    table_id: int,
    view_id: int,
    filter_id: int,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    return _guard(service.delete_view_filter, view_id, filter_id, user)


@router.patch("/tables/{table_id}/views/{view_id}/filters/{filter_id}", dependencies=[Depends(require_csrf)])
def api_update_view_filter(
    table_id: int,
    view_id: int,
    filter_id: int,
    payload: dict[str, Any],
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    return _guard(service.update_view_filter, view_id, filter_id, payload, user)


@router.patch("/tables/{table_id}/views/{view_id}/sortings/{sorting_id}", dependencies=[Depends(require_csrf)])
def api_update_view_sorting(
    table_id: int,
    view_id: int,
    sorting_id: int,
    payload: dict[str, Any],
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    return _guard(service.update_view_sorting, view_id, sorting_id, payload, user)


@router.post("/tables/{table_id}/views/{view_id}/sortings", dependencies=[Depends(require_csrf)])
def api_add_view_sorting(
    table_id: int,
    view_id: int,
    payload: ViewSortCreate,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    return _guard(service.add_view_sorting, view_id, payload.model_dump(), user)


@router.delete("/tables/{table_id}/views/{view_id}/sortings/{sorting_id}", dependencies=[Depends(require_csrf)])
def api_delete_view_sorting(
    table_id: int,
    view_id: int,
    sorting_id: int,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    return _guard(service.delete_view_sorting, view_id, sorting_id, user)


# ------------------------------------------------------------------ 评论


@router.get("/tables/{table_id}/rows/{row_id}/comments")
def api_list_comments(
    table_id: int,
    row_id: int,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    return {"comments": _guard(service.list_row_comments, table_id, row_id, user)}


@router.post("/tables/{table_id}/rows/{row_id}/comments", dependencies=[Depends(require_csrf)])
def api_add_comment(
    table_id: int,
    row_id: int,
    payload: CommentCreate,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    return _guard(service.add_row_comment, table_id, row_id, payload.message.strip(), user)


# ------------------------------------------------------------------ 成员


@router.get("/workspaces/{workspace_id}/members")
def api_list_members(
    workspace_id: int,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    return {"members": _guard(extras.list_members, workspace_id, user)}


@router.post("/workspaces/{workspace_id}/invite", dependencies=[Depends(require_csrf)])
def api_invite_member(
    workspace_id: int,
    payload: MemberInvite,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    role = payload.role if payload.permissions is None else payload.permissions
    return _guard(extras.invite_member, workspace_id, payload.email, role, user)


@router.patch("/workspaces/{workspace_id}/members/{member_id}", dependencies=[Depends(require_csrf)])
def api_update_member(
    workspace_id: int,
    member_id: int,
    payload: MemberUpdate,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    role = payload.role if payload.permissions is None else payload.permissions
    return _guard(extras.update_member, workspace_id, member_id, role or "viewer", user)


@router.delete("/workspaces/{workspace_id}/members/{member_id}", dependencies=[Depends(require_csrf)])
def api_remove_member(
    workspace_id: int,
    member_id: int,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    _guard(extras.remove_member, workspace_id, member_id, user)
    return {"ok": True}


# ------------------------------------------------------------------ 人员 / 关联行


@router.get("/tables/{table_id}/people")
def api_list_people(
    table_id: int,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    return _guard(extras.list_people, table_id, user)


@router.get("/tables/{table_id}/link-rows/{linked_table_id}")
def api_link_rows(
    table_id: int,
    linked_table_id: int,
    user: dict[str, Any] = Depends(require_user),
    search: str = Query(default="", max_length=200),
) -> dict[str, Any]:
    rows, primary = _guard(extras.link_rows, table_id, linked_table_id, search, user)
    return {"primary_field": primary, "rows": rows}


# ------------------------------------------------------------------ 视图字段选项


@router.get("/tables/{table_id}/views/{view_id}/field-options")
def api_view_field_options(
    table_id: int,
    view_id: int,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    return {"field_options": _guard(extras.view_field_options, table_id, view_id, user)}


@router.patch("/tables/{table_id}/views/{view_id}/field-options", dependencies=[Depends(require_csrf)])
def api_update_view_field_options(
    table_id: int,
    view_id: int,
    payload: FieldOptionsUpdate,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    options = payload.options.get("field_options")
    if not isinstance(options, dict):
        options = payload.options
    return {"field_options": _guard(extras.update_view_field_options, table_id, view_id, options, user)}


# ------------------------------------------------------------------ 导入导出


@router.post("/tables/{table_id}/import", dependencies=[Depends(require_csrf)])
async def api_import_table(
    table_id: int,
    file: UploadFile = File(...),
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    """从 CSV 文件导入行。"""
    raw = await file.read()
    content = raw.decode("utf-8-sig", errors="replace")
    result = _guard(extras.import_csv, table_id, content, user)
    return {
        "created": int(result.get("imported", 0)),
        "fields_added": [],
        "skipped": int(result.get("skipped", 0)),
    }


@router.get("/tables/{table_id}/export/excel")
def api_export_excel(
    table_id: int,
    user: dict[str, Any] = Depends(require_user),
) -> Response:
    content = _guard(extras.export_excel, table_id, user)
    return Response(
        content=content,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": 'attachment; filename="labspace-table.xlsx"'},
    )


@router.post("/tables/{table_id}/import/excel", dependencies=[Depends(require_csrf)])
async def api_import_excel(
    table_id: int,
    file: UploadFile = File(...),
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    content = await file.read()
    result = _guard(extras.import_excel, table_id, content, user)
    return {"created": int(result.get("imported", 0)), "fields_added": [], "skipped": 0}


@router.post("/tables/{table_id}/files", dependencies=[Depends(require_csrf)])
async def api_upload_file(
    table_id: int,
    file: UploadFile = File(...),
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    content = await file.read()
    return _guard(
        extras.upload_file,
        table_id,
        file.filename or "attachment.bin",
        content,
        file.content_type or "application/octet-stream",
        user,
    )


# ------------------------------------------------------------------ 回收站


@router.get("/trash")
def api_list_trash(
    user: dict[str, Any] = Depends(require_user),
    workspace_id: int = Query(ge=1),
) -> dict[str, Any]:
    items = _guard(extras.list_trash, workspace_id, user)
    return {"count": len(items), "items": items}


@router.post("/trash/restore", dependencies=[Depends(require_csrf)])
def api_restore_trash(
    payload: TrashRestore,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    return _guard(extras.restore_trash, payload.trash_item_id, user)


# ------------------------------------------------------------------ 种子台账


@router.post("/seed/ocr", dependencies=[Depends(require_csrf)])
async def api_seed_ocr(
    image: UploadFile = File(...),
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    """识别种子标签照片，返回**预填字段**。

    只做预填：前端把 ``fields`` 填进新建表单，由人确认后再提交。
    识别不出内容时返回 ``ok=false`` 与空字段，不抛错——拍照环境
    （反光、曲面、手写）本来就常常认不出来，那不是故障。
    """
    if image.content_type and not image.content_type.startswith("image/"):
        raise HTTPException(status_code=415, detail="只接受图片文件")
    data = await image.read()
    if len(data) > 12 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="图片过大（上限 12MB），请压缩后重试")
    from .. import seed_ocr

    return await seed_ocr.recognize(data)


@router.get("/templates/seed")
def api_seed_template(user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    return _guard(extras.ensure_seed_template, user)


@router.post("/templates/seed", dependencies=[Depends(require_csrf)])
def api_ensure_seed_template(user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    return _guard(extras.ensure_seed_template, user)


@router.get("/seed/rows")
def api_seed_rows(
    user: dict[str, Any] = Depends(require_user),
    page: int = Query(default=1, ge=1, le=10000),
    size: int = Query(default=50, ge=1, le=500),
    search:str=Query("",max_length=200),order_by:str=Query("",max_length=100),
) -> dict[str, Any]:
    return _guard(extras.seed_rows, user, page, size,search,order_by)


@router.get("/seed/rows/{row_id}")
def api_seed_row(row_id:int,user:dict[str,Any]=Depends(require_user)):
    return _guard(extras.seed_row,row_id,user)

@router.post("/seed/rows", dependencies=[Depends(require_csrf)])
def api_seed_create_row(
    payload: dict[str, Any],
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    return _guard(extras.seed_create_row, _row_values(payload), user)


@router.patch("/seed/rows/{row_id}", dependencies=[Depends(require_csrf)])
def api_seed_update_row(
    row_id: int,
    payload: dict[str, Any],
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    return _guard(extras.seed_update_row, row_id, _row_values(payload), user)


# ------------------------------------------------------------------ 重命名


@router.patch("/workspaces/{workspace_id}", dependencies=[Depends(require_csrf)])
def api_rename_workspace(
    workspace_id: int,
    payload: WorkspaceCreate,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    return _guard(service.rename_workspace, workspace_id, payload.name.strip(), user)


@router.patch("/databases/{database_id}", dependencies=[Depends(require_csrf)])
def api_rename_database(
    database_id: int,
    payload: DatabaseCreate,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    return _guard(service.rename_database, database_id, payload.name.strip(), user)
