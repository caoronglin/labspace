"""多维表格的 HTTP 接口。

路由前缀 ``/api/datatable``。返回结构与前端表格组件的既有约定一致
（字段用 ``select_options``、行用「字段名 → 值」、列表用
``{count, next, previous, results}`` 分页信封），因此前端可以零改动
从 Baserow 切到自研实现。

写操作一律要求 CSRF 令牌（:func:`app.security.require_csrf`）。
"""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field

from ..security import require_csrf, require_user
from . import service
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


# ------------------------------------------------------------------ 错误翻译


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
) -> dict[str, Any]:
    return _guard(
        service.list_rows,
        table_id,
        user,
        page=page,
        size=size,
        search=search,
        view_id=view_id,
    )


@router.post("/tables/{table_id}/rows", dependencies=[Depends(require_csrf)])
def api_create_row(
    table_id: int,
    payload: RowValues,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    return _guard(service.create_row, table_id, payload.values, user)


@router.patch("/tables/{table_id}/rows/{row_id}", dependencies=[Depends(require_csrf)])
def api_update_row(
    table_id: int,
    row_id: int,
    payload: RowValues,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    return _guard(service.update_row, table_id, row_id, payload.values, user)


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
