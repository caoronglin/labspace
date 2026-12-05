"""工作区文件预览的边界与隐私测试。"""
from __future__ import annotations

from pathlib import Path

from app.preview import MAX_PREVIEW_BYTES, MAX_PREVIEW_CHARS, preview_file


def test_source_file_is_code_with_language(tmp_path: Path):
    p = tmp_path / "demo.py"
    p.write_text("import os\nprint(os.getcwd())\n", encoding="utf-8")
    r = preview_file(p).as_dict()
    assert r["kind"] == "code"
    assert r["language"] == "python"
    assert "import os" in r["text"]
    assert r["truncated"] is False


def test_plain_text_and_special_names(tmp_path: Path):
    txt = tmp_path / "notes.txt"
    txt.write_text("hello\n", encoding="utf-8")
    assert preview_file(txt).kind == "text"

    docker = tmp_path / "Dockerfile"
    docker.write_text("FROM alpine\n", encoding="utf-8")
    r = preview_file(docker)
    assert (r.kind, r.language) == ("code", "dockerfile")


def test_binary_and_disguised_binary_never_return_text(tmp_path: Path):
    binary = tmp_path / "blob.bin"
    binary.write_bytes(b"\x00\x01\x02")
    assert preview_file(binary).kind == "binary"

    # 扩展名伪装成源码也必须识别为二进制，避免把 NUL/乱码塞进 JSON 与 DOM。
    disguised = tmp_path / "not_really.py"
    disguised.write_bytes(b"print('ok')\n\x00\x01")
    r = preview_file(disguised)
    assert r.kind == "binary"
    assert r.text == ""


def test_long_text_is_truncated_at_character_boundary(tmp_path: Path):
    p = tmp_path / "long.py"
    p.write_text("界" * (MAX_PREVIEW_CHARS + 10), encoding="utf-8")
    r = preview_file(p)
    assert r.truncated is True
    assert len(r.text) == MAX_PREVIEW_CHARS
    assert r.text.endswith("界")


def test_oversized_file_is_rejected_without_reading(tmp_path: Path):
    p = tmp_path / "huge.py"
    with p.open("wb") as fh:
        fh.truncate(MAX_PREVIEW_BYTES + 1)
    r = preview_file(p)
    assert r.kind == "too-large"
    assert r.text == ""
    assert r.size == MAX_PREVIEW_BYTES + 1


def test_invalid_utf8_is_replaced_not_failed(tmp_path: Path):
    p = tmp_path / "legacy.py"
    p.write_bytes(b"print('ok')\n# \xff\n")
    r = preview_file(p)
    assert r.kind == "code"
    assert "\ufffd" in r.text
