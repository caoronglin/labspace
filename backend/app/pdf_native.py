"""原生轻量 PDF 处理引擎（零外部容器依赖，替代重型 Java Stirling-PDF）。

基于 pypdf 6.x 在门户后端进程内直接完成实验室高频 PDF 整理、编辑与安全处理：
- 合并（merge）
- 按页数/页码拆分（split）
- 按书签章节拆分（split-chapters）
- 旋转（rotate）
- 页面重排（rearrange）
- 删除指定页（remove-pages）
- 无损流压缩（compress）
- AES-256 加密码 / 去密码（add-password / remove-password）
- 净化元数据与脚本（sanitize）

所有写接口统一强制登录鉴权（require_user）与 CSRF 双提交校验（require_csrf），
严格限制单文件大小与 %PDF- 魔数头，不在磁盘留存临时文件（纯内存 io.BytesIO 流转）。
"""
from __future__ import annotations

import io
import re
import zipfile
from typing import Any

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import Response
from pypdf import PdfReader, PdfWriter

from .security import require_csrf, require_user
from .uploads import read_upload_capped

router = APIRouter(prefix="/api/pdf-native", tags=["pdf-native"])

MAX_PDF_BYTES = 50 * 1024 * 1024  # 50 MB / 文件
MAX_MERGE_FILES = 30


async def _read_pdf_bytes(upload: UploadFile) -> bytes:
    raw = await read_upload_capped(upload, MAX_PDF_BYTES, message="单个 PDF 文件超过 50 MB 上限")
    if not raw or not raw.lstrip()[:5].startswith(b"%PDF-"):
        raise HTTPException(status_code=400, detail=f"文件「{upload.filename or '未命名'}」不是有效的 PDF 文档")
    return raw


def _open_reader(raw: bytes, *, allow_encrypted: bool = False) -> PdfReader:
    try:
        reader = PdfReader(io.BytesIO(raw))
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"PDF 解析失败：{exc}") from exc
    if reader.is_encrypted and not allow_encrypted:
        raise HTTPException(status_code=400, detail="PDF 已加密，请先使用「去密码」解密后再处理")
    if not allow_encrypted and len(reader.pages) == 0:
        raise HTTPException(status_code=400, detail="PDF 不包含任何页面")
    return reader


def _write_pdf_response(writer: PdfWriter, filename: str) -> Response:
    buf = io.BytesIO()
    writer.write(buf)
    return Response(
        content=buf.getvalue(),
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


def _write_zip_response(parts: list[tuple[str, bytes]], filename: str) -> Response:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for name, data in parts:
            zf.writestr(name, data)
    return Response(
        content=buf.getvalue(),
        media_type="application/zip",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


def _parse_page_spec(spec: str, total: int) -> list[int]:
    """解析 1 基页码表达式（如 '1,3,5-7'）为 0 基索引列表，保持用户输入顺序。"""
    cleaned = spec.strip()
    if not cleaned:
        raise HTTPException(status_code=400, detail="请提供页码列表（例如 1,3,5-7）")
    indices: list[int] = []
    for token in re.split(r"[,，\s]+", cleaned):
        if not token:
            continue
        if "-" in token:
            parts = token.split("-", 1)
            try:
                start, end = int(parts[0]), int(parts[1])
            except ValueError as exc:
                raise HTTPException(status_code=400, detail=f"无效的页码区间：{token}") from exc
            if start < 1 or end < 1 or start > total or end > total:
                raise HTTPException(status_code=400, detail=f"页码超出范围（总页数 {total}）：{token}")
            step = 1 if end >= start else -1
            for p in range(start, end + step, step):
                indices.append(p - 1)
        else:
            try:
                p = int(token)
            except ValueError as exc:
                raise HTTPException(status_code=400, detail=f"无效的页码：{token}") from exc
            if p < 1 or p > total:
                raise HTTPException(status_code=400, detail=f"页码超出范围（总页数 {total}）：{p}")
            indices.append(p - 1)
    if not indices:
        raise HTTPException(status_code=400, detail="未解析到有效页码")
    return indices


@router.post("/merge")
async def pdf_merge(
    fileInput: list[UploadFile] = File(...),
    _: dict[str, Any] = Depends(require_user),
    __: None = Depends(require_csrf),
) -> Response:
    """按上传顺序合并多份 PDF。"""
    if len(fileInput) < 2:
        raise HTTPException(status_code=400, detail="合并至少需要上传 2 份 PDF 文件")
    if len(fileInput) > MAX_MERGE_FILES:
        raise HTTPException(status_code=400, detail=f"单次最多合并 {MAX_MERGE_FILES} 份 PDF")

    writer = PdfWriter()
    for upload in fileInput:
        raw = await _read_pdf_bytes(upload)
        reader = _open_reader(raw)
        for page in reader.pages:
            writer.add_page(page)
    return _write_pdf_response(writer, "merged.pdf")


@router.post("/split")
async def pdf_split(
    fileInput: UploadFile = File(...),
    splitValue: int = Form(1),
    pageNumbers: str = Form(""),
    _: dict[str, Any] = Depends(require_user),
    __: None = Depends(require_csrf),
) -> Response:
    """按页数拆分（返回 ZIP）或按指定页码提取（返回单份 PDF）。"""
    raw = await _read_pdf_bytes(fileInput)
    reader = _open_reader(raw)
    total = len(reader.pages)

    if pageNumbers.strip():
        indices = _parse_page_spec(pageNumbers, total)
        writer = PdfWriter()
        for idx in indices:
            writer.add_page(reader.pages[idx])
        return _write_pdf_response(writer, "extracted.pdf")

    chunk = int(splitValue)
    if chunk < 1 or chunk > total:
        raise HTTPException(status_code=400, detail=f"每份页数需在 1–{total} 之间")

    parts: list[tuple[str, bytes]] = []
    for part_idx, start in enumerate(range(0, total, chunk), start=1):
        w = PdfWriter()
        end = min(start + chunk, total)
        for idx in range(start, end):
            w.add_page(reader.pages[idx])
        buf = io.BytesIO()
        w.write(buf)
        parts.append((f"part_{part_idx:03d}_p{start + 1}-{end}.pdf", buf.getvalue()))
    return _write_zip_response(parts, "split_pdfs.zip")


@router.post("/split-chapters")
async def pdf_split_chapters(
    fileInput: UploadFile = File(...),
    _: dict[str, Any] = Depends(require_user),
    __: None = Depends(require_csrf),
) -> Response:
    """按顶层 PDF 书签（大纲）拆分为章节 PDF 压缩包。"""
    raw = await _read_pdf_bytes(fileInput)
    reader = _open_reader(raw)
    total = len(reader.pages)

    chapters: list[tuple[str, int]] = []
    for item in reader.outline or []:
        if isinstance(item, list):
            continue
        try:
            page_idx = reader.get_destination_page_number(item)
            title = re.sub(r"[^\w\u4e00-\u9fff\-]+", "_", str(getattr(item, "title", "") or "chapter")).strip("_")
            chapters.append((title or "chapter", int(page_idx)))
        except Exception:
            continue

    # 按页码去重排序
    dedup: dict[int, str] = {}
    for title, idx in chapters:
        if 0 <= idx < total and idx not in dedup:
            dedup[idx] = title
    ordered = sorted(dedup.items(), key=lambda x: x[0])
    if not ordered:
        raise HTTPException(status_code=400, detail="该 PDF 不包含顶层书签（大纲），请改用「按页数拆分」")

    parts: list[tuple[str, bytes]] = []
    for i, (start_idx, title) in enumerate(ordered):
        end_idx = ordered[i + 1][0] if i + 1 < len(ordered) else total
        w = PdfWriter()
        for p in range(start_idx, end_idx):
            w.add_page(reader.pages[p])
        buf = io.BytesIO()
        w.write(buf)
        parts.append((f"{i + 1:02d}_{title[:40]}.pdf", buf.getvalue()))
    return _write_zip_response(parts, "chapters.zip")


@router.post("/rotate")
async def pdf_rotate(
    fileInput: UploadFile = File(...),
    angle: int = Form(90),
    _: dict[str, Any] = Depends(require_user),
    __: None = Depends(require_csrf),
) -> Response:
    """顺时针旋转整份 PDF（90 / 180 / 270 度）。"""
    if angle not in {90, 180, 270}:
        raise HTTPException(status_code=400, detail="旋转角度仅支持 90、180 或 270")
    raw = await _read_pdf_bytes(fileInput)
    reader = _open_reader(raw)
    writer = PdfWriter()
    for page in reader.pages:
        page.rotate(angle)
        writer.add_page(page)
    return _write_pdf_response(writer, f"rotated_{angle}.pdf")


@router.post("/rearrange")
async def pdf_rearrange(
    fileInput: UploadFile = File(...),
    pageOrder: str = Form("reverse"),
    _: dict[str, Any] = Depends(require_user),
    __: None = Depends(require_csrf),
) -> Response:
    """按自定义页码顺序重排页面（支持 reverse 或 1 基序列如 3,1,2）。"""
    raw = await _read_pdf_bytes(fileInput)
    reader = _open_reader(raw)
    total = len(reader.pages)

    order_str = pageOrder.strip().lower()
    if order_str == "reverse":
        indices = list(range(total - 1, -1, -1))
    else:
        indices = _parse_page_spec(pageOrder, total)

    writer = PdfWriter()
    for idx in indices:
        writer.add_page(reader.pages[idx])
    return _write_pdf_response(writer, "rearranged.pdf")


@router.post("/remove-pages")
async def pdf_remove_pages(
    fileInput: UploadFile = File(...),
    pageNumbers: str = Form(...),
    _: dict[str, Any] = Depends(require_user),
    __: None = Depends(require_csrf),
) -> Response:
    """删除指定页码（如 1,3,5 或 2-4）。"""
    raw = await _read_pdf_bytes(fileInput)
    reader = _open_reader(raw)
    total = len(reader.pages)
    to_remove = set(_parse_page_spec(pageNumbers, total))
    if len(to_remove) >= total:
        raise HTTPException(status_code=400, detail="不能删除全部页面，至少需保留 1 页")

    writer = PdfWriter()
    for idx, page in enumerate(reader.pages):
        if idx not in to_remove:
            writer.add_page(page)
    return _write_pdf_response(writer, "removed_pages.pdf")


@router.post("/compress")
async def pdf_compress(
    fileInput: UploadFile = File(...),
    level: int = Form(3),
    _: dict[str, Any] = Depends(require_user),
    __: None = Depends(require_csrf),
) -> Response:
    """无损内容流压缩与重复对象去重（投稿与传阅减体积）。"""
    zlib_level = {1: 3, 3: 6, 5: 9}.get(int(level), 6)
    raw = await _read_pdf_bytes(fileInput)
    reader = _open_reader(raw)
    writer = PdfWriter()
    for page in reader.pages:
        writer.add_page(page)
    for page in writer.pages:
        page.compress_content_streams(level=zlib_level)
    writer.compress_identical_objects(remove_duplicates=True, remove_unreferenced=True)
    return _write_pdf_response(writer, "compressed.pdf")


@router.post("/add-password")
async def pdf_add_password(
    fileInput: UploadFile = File(...),
    password: str = Form(...),
    _: dict[str, Any] = Depends(require_user),
    __: None = Depends(require_csrf),
) -> Response:
    """使用 AES-256 为 PDF 加上打开口令。"""
    pwd = password.strip()
    if not pwd:
        raise HTTPException(status_code=400, detail="打开口令不能为空")
    raw = await _read_pdf_bytes(fileInput)
    reader = _open_reader(raw)
    writer = PdfWriter()
    for page in reader.pages:
        writer.add_page(page)
    writer.encrypt(user_password=pwd, algorithm="AES-256")
    return _write_pdf_response(writer, "protected.pdf")


@router.post("/remove-password")
async def pdf_remove_password(
    fileInput: UploadFile = File(...),
    password: str = Form(...),
    _: dict[str, Any] = Depends(require_user),
    __: None = Depends(require_csrf),
) -> Response:
    """使用已知口令解除 PDF 加密。"""
    pwd = password.strip()
    if not pwd:
        raise HTTPException(status_code=400, detail="原口令不能为空")
    raw = await _read_pdf_bytes(fileInput)
    reader = _open_reader(raw, allow_encrypted=True)
    if reader.is_encrypted:
        ok = reader.decrypt(pwd)
        if not ok:
            raise HTTPException(status_code=400, detail="口令错误，无法解密该 PDF")
    writer = PdfWriter()
    for page in reader.pages:
        writer.add_page(page)
    return _write_pdf_response(writer, "unlocked.pdf")


@router.post("/sanitize")
async def pdf_sanitize(
    fileInput: UploadFile = File(...),
    _: dict[str, Any] = Depends(require_user),
    __: None = Depends(require_csrf),
) -> Response:
    """清除文档元数据（作者/软件指纹）、嵌入脚本（JS/OpenAction）与批注，适合外发共享。"""
    raw = await _read_pdf_bytes(fileInput)
    reader = _open_reader(raw)
    writer = PdfWriter()
    for page in reader.pages:
        if "/Annots" in page:
            del page["/Annots"]
        if "/AA" in page:
            del page["/AA"]
        writer.add_page(page)
    writer.remove_links()
    writer.add_metadata({"/Producer": "LabSpace Native PDF"})
    for key in ("/OpenAction", "/AA", "/JavaScript", "/JS"):
        if key in writer._root_object:
            del writer._root_object[key]
    return _write_pdf_response(writer, "sanitized.pdf")
