"""作业附件的确定性自动校验。

只根据文件字节做格式检查（txt/csv/tsv/fai/json/html/sam/bam），
不执行文件内容、不调用外部命令，可安全用于学生提交。
"""
from __future__ import annotations

import csv
import io
import json
import zlib
from dataclasses import dataclass
from pathlib import Path
from .submission_rules import file_key

TEXT_READ_LIMIT = 8 * 1024 * 1024
BAM_READ_LIMIT = 256 * 1024

TEXT_SUFFIXES = {".txt", ".log", ".md"}
CSV_SUFFIXES = {".csv"}
TSV_SUFFIXES = {".tsv", ".fai"}
JSON_SUFFIXES = {".json"}
HTML_SUFFIXES = {".html", ".htm"}
SAM_SUFFIXES = {".sam"}
BAM_SUFFIXES = {".bam"}


@dataclass(frozen=True)
class Check:
    label: str
    passed: bool
    detail: str = ""

    def as_dict(self) -> dict:
        return {"label": self.label, "passed": self.passed, "detail": self.detail}


def _decode_text(path: Path) -> str | None:
    with path.open("rb") as fh:
        raw = fh.read(TEXT_READ_LIMIT)
    if not raw:
        return None
    for encoding in ("utf-8-sig", "gb18030"):
        try:
            text = raw.decode(encoding)
        except UnicodeDecodeError:
            continue
        control = sum(1 for ch in text if ord(ch) < 32 and ch not in "\n\r\t")
        if control > max(8, len(text) // 100):
            continue
        return text
    return None


def _text_check(label: str, path: Path) -> tuple[list[Check], str | None]:
    if path.stat().st_size <= 0:
        return [Check(label, False, "文件为空")], None
    text = _decode_text(path)
    if text is None:
        return [Check(label, False, "不是可读的 UTF-8 / GB18030 文本")], None
    if not text.strip():
        return [Check(label, False, "文件没有有效内容")], None
    return [Check(label, True, f"文本可读，{len(text.splitlines())} 行")], text


def _validate_delimited(label: str, path: Path, delimiter: str) -> list[Check]:
    checks, text = _text_check(label, path)
    if text is None:
        return checks
    rows = [
        row
        for row in csv.reader(io.StringIO(text), delimiter=delimiter)
        if any(cell.strip() for cell in row)
    ]
    if len(rows) < 2:
        checks.append(Check(f"{label} 表结构", False, "至少需要表头与一行数据"))
        return checks
    width = len(rows[0])
    if width < 2:
        checks.append(Check(f"{label} 表结构", False, "表头至少需要 2 列"))
        return checks
    bad = next((idx for idx, row in enumerate(rows) if len(row) != width), None)
    checks.append(
        Check(
            f"{label} 表结构",
            bad is None,
            f"{len(rows)} 行 × {width} 列" if bad is None else f"第 {bad + 1} 行列数与表头不一致",
        )
    )
    return checks


def _validate_fai(label: str, path: Path) -> list[Check]:
    checks, text = _text_check(label, path)
    if text is None:
        return checks
    ok = True
    detail = ""
    for idx, line in enumerate(text.splitlines(), start=1):
        if not line.strip():
            continue
        cols = line.split("\t")
        if (len(cols) != 5 or not cols[0].strip() or
                not all(value.isascii() and value.isdigit() and len(value) <= 20 for value in cols[1:]) or
                int(cols[1]) <= 0 or int(cols[2]) <= 0 or
                not 0 < int(cols[3]) <= int(cols[1]) or int(cols[4]) < int(cols[3])):
            ok = False
            detail = f"第 {idx} 行应为 5 列（名称、长度、首碱基字节偏移、每行碱基数、每行字节数），数值需相符"
            break
    checks.append(Check(f"{label} 索引格式", ok, detail or "5 列 .fai 格式正确"))
    return checks


def _validate_json(label: str, path: Path) -> list[Check]:
    checks, text = _text_check(label, path)
    if text is None:
        return checks
    try:
        value = json.loads(text)
    except json.JSONDecodeError as exc:
        checks.append(Check(f"{label} JSON", False, f"JSON 解析失败：{exc.msg}（第 {exc.lineno} 行）"))
        return checks
    checks.append(Check(f"{label} JSON", True, "JSON 结构有效" if value else "JSON 为空对象/数组"))
    return checks


def _validate_html(label: str, path: Path) -> list[Check]:
    checks, text = _text_check(label, path)
    if text is None:
        return checks
    low = text.lower()
    ok = any(marker in low for marker in ("<!doctype", "<html", "<table", "<body"))
    checks.append(Check(f"{label} 结构", ok, "包含 HTML 结构" if ok else "未找到 HTML 标签"))
    return checks


def _validate_sam(label: str, path: Path) -> list[Check]:
    checks, text = _text_check(label, path)
    if text is None:
        return checks
    header_lines = 0
    data_lines = 0
    bad_line = 0
    for idx, line in enumerate(text.splitlines(), start=1):
        if not line.strip():
            continue
        if line.startswith("@"):
            header_lines += 1
            continue
        data_lines += 1
        cols = line.split("\t")
        if len(cols) < 11 or not cols[1].isdigit() or not cols[3].isdigit():
            bad_line = idx
            break
    checks.append(
        Check(f"{label} 头部", header_lines > 0, f"{header_lines} 行 @ 头部" if header_lines else "缺少 @HD/@SQ 头部")
    )
    checks.append(
        Check(
            f"{label} 比对记录",
            data_lines > 0 and bad_line == 0,
            f"{data_lines} 条比对记录"
            if bad_line == 0 and data_lines > 0
            else (f"第 {bad_line} 行不足 11 列或 FLAG/POS 非整数" if bad_line else "没有比对记录"),
        )
    )
    return checks


def _validate_bam(label: str, path: Path) -> list[Check]:
    size = path.stat().st_size
    if size <= 0:
        return [Check(label, False, "文件为空")]
    with path.open("rb") as fh:
        head = fh.read(BAM_READ_LIMIT)
    if len(head) < 4 or head[:2] != b"\x1f\x8b":
        return [Check(label, False, "不是 gzip/BGZF 压缩文件")]
    if len(head) < 4 or not (head[3] & 0x04):
        return [Check(label, False, "缺少 BGZF 扩展字段，可能不是 samtools 生成的 BAM")]
    try:
        inflated = zlib.decompressobj(16 + zlib.MAX_WBITS).decompress(head)
    except zlib.error:
        return [Check(label, False, "gzip 数据块无法解压")]
    if not inflated.startswith(b"BAM\x01"):
        return [Check(label, False, "解压后缺少 BAM 魔数，不是合法 BAM")]
    return [Check(label, True, "BGZF 压缩与 BAM 魔数校验通过")]


def _validate_file(name: str, path: Path) -> list[Check]:
    label = f"文件 {name}"
    if not path.is_file():
        return [Check(label, False, "存储文件缺失")]
    suffix = path.suffix.lower()
    if suffix in TEXT_SUFFIXES:
        checks, _ = _text_check(label, path)
        return checks
    if suffix in CSV_SUFFIXES:
        return _validate_delimited(label, path, ",")
    if suffix in TSV_SUFFIXES:
        if suffix == ".fai":
            return _validate_fai(label, path)
        return _validate_delimited(label, path, "\t")
    if suffix in JSON_SUFFIXES:
        return _validate_json(label, path)
    if suffix in HTML_SUFFIXES:
        return _validate_html(label, path)
    if suffix in SAM_SUFFIXES:
        return _validate_sam(label, path)
    if suffix in BAM_SUFFIXES:
        return _validate_bam(label, path)
    size = path.stat().st_size
    return [Check(label, size > 0, f"{size} 字节" if size > 0 else "文件为空")]


def _feedback(score: float, max_score: int, checks: list[Check]) -> str:
    passed = sum(1 for c in checks if c.passed)
    lines = [f"自动校验 {passed}/{len(checks)} 项通过，得分 {score:g}/{max_score}。"]
    for check in checks:
        mark = "✓" if check.passed else "✗"
        lines.append(f"{mark} {check.label}" + (f"：{check.detail}" if check.detail else ""))
    return "\n".join(lines)[:4000]


def grade_submission(
    required_files: list[str] | None,
    files: list[tuple[str, Path]],
    max_score: float | None,
) -> dict:
    """按必需文件与格式检查打分；没有可检查项时返回 score=None。"""
    total_score = int(max_score or 0)
    if total_score <= 0:
        total_score = 100

    by_name: dict[str, tuple[str, Path]] = {}
    for name, path in files:
        by_name.setdefault(file_key(name), (name, path))

    checks: list[Check] = []
    required = [str(item).strip() for item in (required_files or []) if str(item).strip()]
    if required:
        for required_name in required:
            match = by_name.get(file_key(required_name))
            checks.append(
                Check(
                    f"必需文件 {required_name}",
                    match is not None,
                    "已提交" if match else "未提交",
                )
            )
            if match:
                checks.extend(_validate_file(match[0], match[1]))
    else:
        for name, path in files:
            checks.extend(_validate_file(name, path))

    if not checks:
        return {
            "score": None,
            "maxScore": total_score,
            "checks": [],
            "feedback": "未发现可自动校验的文件。",
        }

    passed = sum(1 for c in checks if c.passed)
    score = round(total_score * passed / len(checks), 1)
    return {
        "score": score,
        "maxScore": total_score,
        "checks": [c.as_dict() for c in checks],
        "feedback": _feedback(score, total_score, checks),
    }
