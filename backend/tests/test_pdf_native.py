"""原生 PDF 处理引擎（backend/app/pdf_native.py）全功能真实测试。

使用 reportlab 动态合成真实多页 PDF（含文本、书签大纲与元数据），
逐一验证合并、拆页、章节拆、旋转、重排、删页、压缩、AES-256 加密/解密、净化及异常防护。
"""
from __future__ import annotations

import asyncio
import io
import zipfile

import pytest
from fastapi import HTTPException, UploadFile
from pypdf import PdfReader
from reportlab.pdfgen import canvas

from app import pdf_native


def _run(coro):
    return asyncio.run(coro)


def _make_pdf(pages: list[str], *, bookmarks: list[tuple[str, int]] | None = None, author: str = "D509-Tester") -> bytes:
    buf = io.BytesIO()
    c = canvas.Canvas(buf)
    c.setAuthor(author)
    c.setTitle("LabSpace Synthetic PDF")
    bookmark_map = {idx: title for title, idx in (bookmarks or [])}
    for idx, text in enumerate(pages):
        c.drawString(72, 720, text)
        if idx in bookmark_map:
            key = f"chap_{idx}"
            c.bookmarkPage(key)
            c.addOutlineEntry(bookmark_map[idx], key, level=0)
        c.showPage()
    c.save()
    return buf.getvalue()


def _upload(data: bytes, name: str = "sample.pdf") -> UploadFile:
    return UploadFile(filename=name, file=io.BytesIO(data))


def test_pdf_merge_and_split_by_count():
    pdf_a = _make_pdf(["Page A1", "Page A2"])
    pdf_b = _make_pdf(["Page B1"])

    merged = _run(pdf_native.pdf_merge(fileInput=[_upload(pdf_a, "a.pdf"), _upload(pdf_b, "b.pdf")], _={"username": "u"}, __=None))
    assert merged.media_type == "application/pdf"
    reader = PdfReader(io.BytesIO(merged.body))
    assert len(reader.pages) == 3
    assert "Page B1" in (reader.pages[2].extract_text() or "")

    # 按每份 2 页拆分为 ZIP
    split_res = _run(pdf_native.pdf_split(fileInput=_upload(merged.body), splitValue=2, pageNumbers="", _={"username": "u"}, __=None))
    assert split_res.media_type == "application/zip"
    with zipfile.ZipFile(io.BytesIO(split_res.body)) as zf:
        names = sorted(zf.namelist())
        assert len(names) == 2
        assert len(PdfReader(io.BytesIO(zf.read(names[0]))).pages) == 2
        assert len(PdfReader(io.BytesIO(zf.read(names[1]))).pages) == 1

    # 按页码提取单份 PDF
    extract_res = _run(pdf_native.pdf_split(fileInput=_upload(merged.body), splitValue=1, pageNumbers="1,3", _={"username": "u"}, __=None))
    assert extract_res.media_type == "application/pdf"
    r_ext = PdfReader(io.BytesIO(extract_res.body))
    assert len(r_ext.pages) == 2
    assert "Page B1" in (r_ext.pages[1].extract_text() or "")


def test_pdf_split_chapters_by_bookmarks():
    pdf = _make_pdf(
        ["Intro 1", "Intro 2", "Methods 1", "Results 1"],
        bookmarks=[("Introduction", 0), ("Methods", 2), ("Results", 3)],
    )
    res = _run(pdf_native.pdf_split_chapters(fileInput=_upload(pdf), _={"username": "u"}, __=None))
    assert res.media_type == "application/zip"
    with zipfile.ZipFile(io.BytesIO(res.body)) as zf:
        names = sorted(zf.namelist())
        assert len(names) == 3
        assert len(PdfReader(io.BytesIO(zf.read(names[0]))).pages) == 2
        assert len(PdfReader(io.BytesIO(zf.read(names[1]))).pages) == 1
        assert len(PdfReader(io.BytesIO(zf.read(names[2]))).pages) == 1


def test_pdf_rotate_rearrange_remove_compress():
    pdf = _make_pdf(["First", "Second", "Third"])

    # Rotate 90
    rot = _run(pdf_native.pdf_rotate(fileInput=_upload(pdf), angle=90, _={"username": "u"}, __=None))
    r_rot = PdfReader(io.BytesIO(rot.body))
    assert r_rot.pages[0].rotation == 90

    # Rearrange custom order 3,1,2
    rearr = _run(pdf_native.pdf_rearrange(fileInput=_upload(pdf), pageOrder="3,1,2", _={"username": "u"}, __=None))
    r_re = PdfReader(io.BytesIO(rearr.body))
    assert "Third" in (r_re.pages[0].extract_text() or "")
    assert "First" in (r_re.pages[1].extract_text() or "")

    # Remove page 2
    rem = _run(pdf_native.pdf_remove_pages(fileInput=_upload(pdf), pageNumbers="2", _={"username": "u"}, __=None))
    r_rem = PdfReader(io.BytesIO(rem.body))
    assert len(r_rem.pages) == 2
    assert "Third" in (r_rem.pages[1].extract_text() or "")

    # Compress
    comp = _run(pdf_native.pdf_compress(fileInput=_upload(pdf), level=5, _={"username": "u"}, __=None))
    r_comp = PdfReader(io.BytesIO(comp.body))
    assert len(r_comp.pages) == 3


def test_pdf_password_encrypt_decrypt_and_sanitize():
    pdf = _make_pdf(["Secret Protocol"], author="Dr. Cao")

    # Encrypt AES-256
    enc = _run(pdf_native.pdf_add_password(fileInput=_upload(pdf), password="d509-secret", _={"username": "u"}, __=None))
    r_enc = PdfReader(io.BytesIO(enc.body))
    assert r_enc.is_encrypted

    # Wrong password rejected
    with pytest.raises(HTTPException) as exc:
        _run(pdf_native.pdf_remove_password(fileInput=_upload(enc.body), password="wrong", _={"username": "u"}, __=None))
    assert exc.value.status_code == 400

    # Correct password decrypts
    dec = _run(pdf_native.pdf_remove_password(fileInput=_upload(enc.body), password="d509-secret", _={"username": "u"}, __=None))
    r_dec = PdfReader(io.BytesIO(dec.body))
    assert not r_dec.is_encrypted
    assert "Secret Protocol" in (r_dec.pages[0].extract_text() or "")

    # Sanitize strips Author metadata
    san = _run(pdf_native.pdf_sanitize(fileInput=_upload(pdf), _={"username": "u"}, __=None))
    r_san = PdfReader(io.BytesIO(san.body))
    meta = r_san.metadata or {}
    assert not meta.get("/Author")


def test_pdf_security_rejects_non_pdf_and_out_of_range():
    with pytest.raises(HTTPException) as exc:
        _run(pdf_native.pdf_rotate(fileInput=_upload(b"NOT_A_PDF", "evil.pdf"), angle=90, _={"username": "u"}, __=None))
    assert exc.value.status_code == 400

    pdf = _make_pdf(["Only One Page"])
    with pytest.raises(HTTPException) as exc2:
        _run(pdf_native.pdf_remove_pages(fileInput=_upload(pdf), pageNumbers="1", _={"username": "u"}, __=None))
    assert exc2.value.status_code == 400
