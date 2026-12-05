from __future__ import annotations

import struct
import zlib

from app.grading import _validate_file, grade_submission


def _bgzf(payload: bytes) -> bytes:
    compressor = zlib.compressobj(6, zlib.DEFLATED, -15)
    body = compressor.compress(payload) + compressor.flush()
    block_size = 18 + len(body) + 8 - 1
    header = (
        b"\x1f\x8b\x08\x04\x00\x00\x00\x00\x00\xff\x06\x00BC\x02\x00"
        + struct.pack("<H", block_size)
    )
    trailer = struct.pack("<II", zlib.crc32(payload), len(payload))
    return header + body + trailer


def test_txt_valid_and_empty(tmp_path):
    good = tmp_path / "report.txt"
    good.write_text("sample\treads\nA\t10\n", encoding="utf-8")
    checks = _validate_file("report.txt", good)
    assert all(c.passed for c in checks)

    empty = tmp_path / "empty.txt"
    empty.write_text("", encoding="utf-8")
    checks = _validate_file("empty.txt", empty)
    assert checks and not checks[0].passed


def test_csv_requires_header_and_rows(tmp_path):
    bad = tmp_path / "result.csv"
    bad.write_text("gene,log2fc\n", encoding="utf-8")
    checks = _validate_file("result.csv", bad)
    assert not checks[-1].passed

    ragged = tmp_path / "ragged.csv"
    ragged.write_text("gene,log2fc,pvalue\nA,1.2\nB,2.0,0.01\n", encoding="utf-8")
    checks = _validate_file("ragged.csv", ragged)
    assert not checks[-1].passed


def test_sam_header_and_records(tmp_path):
    good = tmp_path / "aln.sam"
    good.write_text(
        "@HD\tVN:1.6\tSO:coordinate\n"
        "@SQ\tSN:chr1\tLN:1000\n"
        "read1\t0\tchr1\t7\t60\t8M\t*\t0\t0\tACGTACGT\tIIIIIIII\n",
        encoding="utf-8",
    )
    checks = _validate_file("aln.sam", good)
    assert all(c.passed for c in checks), checks

    no_header = tmp_path / "no_header.sam"
    no_header.write_text(
        "read1\t0\tchr1\t7\t60\t8M\t*\t0\t0\tACGTACGT\tIIIIIIII\n", encoding="utf-8"
    )
    checks = _validate_file("no_header.sam", no_header)
    header = next(c for c in checks if c.label.endswith("头部"))
    assert not header.passed

    broken = tmp_path / "broken.sam"
    broken.write_text("@HD\tVN:1.6\nread1\t0\tchr1\n", encoding="utf-8")
    checks = _validate_file("broken.sam", broken)
    records = next(c for c in checks if c.label.endswith("比对记录"))
    assert not records.passed


def test_bam_magic(tmp_path):
    good = tmp_path / "aln.bam"
    payload = b"BAM\x01" + struct.pack("<i", 0) + struct.pack("<i", 0)
    good.write_bytes(_bgzf(payload))
    checks = _validate_file("aln.bam", good)
    assert all(c.passed for c in checks), checks

    fake = tmp_path / "fake.bam"
    fake.write_bytes(b"not a bam")
    checks = _validate_file("fake.bam", fake)
    assert not checks[0].passed


def test_required_files_and_scoring(tmp_path):
    sam = tmp_path / "aln.sam"
    sam.write_text(
        "@SQ\tSN:chr1\tLN:1000\n"
        "read1\t0\tchr1\t7\t60\t8M\t*\t0\t0\tACGTACGT\tIIIIIIII\n",
        encoding="utf-8",
    )
    txt = tmp_path / "flagstat.txt"
    txt.write_text("100 + 0 mapped\n", encoding="utf-8")

    result = grade_submission(
        ["flagstat.txt", "aln.sam"],
        [("flagstat.txt", txt), ("aln.sam", sam)],
        100,
    )
    assert result["score"] == 100.0
    assert len(result["checks"]) == 6
    assert all(item["passed"] for item in result["checks"])

    partial = grade_submission(
        ["flagstat.txt", "missing.bam"],
        [("flagstat.txt", txt)],
        90,
    )
    assert partial["score"] == 60.0
    assert partial["maxScore"] == 90
    assert any(not item["passed"] for item in partial["checks"])


def test_no_files_returns_none(tmp_path):
    result = grade_submission([], [], 100)
    assert result["score"] is None
    assert result["checks"] == []
