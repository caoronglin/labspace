"""原生基因组与 SNP-index 浏览器后端引擎。

深度参考并原生重写：
- YuSugihara/SNPindexViewer（MutMap / MutMap+ / QTL-seq v2/v3 自动识别、O(N+W) 双指针滑窗、
  p95/p99 候选区间聚合、深度分布直方图、IGV 轨道导出）
- GMOD/jbrowse-components（JBrowse 2 线性基因组视图核心：GFF3/GTF 层级基因模型、
  BED/VCF 多轨道解析、防重叠泳道排布、坐标区间检索）

所有路由均受 require_user 保护，全部写入/计算 POST 接口强制 require_csrf。
"""

from __future__ import annotations

import csv
import gzip
import io
import math
import json
import pathlib
import re
import uuid
from collections import defaultdict
from typing import Any
from urllib.parse import unquote

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import PlainTextResponse
from pydantic import BaseModel, Field

from .security import require_csrf, require_user

router = APIRouter(prefix="/api/genome-browser", tags=["genome-browser"])

MAX_TEXT_BYTES = 25 * 1024 * 1024  # 25 MB 上限


# ------------------------------------------------------------------ 数据模型


class SnpIndexAnalyzeRequest(BaseModel):
    text: str = Field(..., description="SNP-index TSV/CSV 原始文本")
    window_kb: int = Field(2000, ge=10, le=50000, description="滑窗大小 (kb)")
    step_kb: int = Field(100, ge=5, le=20000, description="步长 (kb)")
    min_depth: int = Field(5, ge=0, le=10000)
    max_depth: int = Field(500, ge=1, le=100000)
    include_indels: bool = Field(True)
    tool_hint: str = Field("auto", description="auto | mutmap | mutmap_plus | qtlseq")


class TrackParseRequest(BaseModel):
    text: str = Field(..., description="GFF3 / GTF / BED / VCF 文本")
    format: str = Field("auto", description="auto | gff3 | gtf | bed | narrowpeak | broadpeak | vcf | bedgraph | wig | genbank | tsv | csv")
    filename: str | None = Field(None, description="可选文件名用于辅助识别格式")
    chrom: str | None = Field(None, description="可选染色体过滤")
    start: int | None = Field(None, ge=0)
    end: int | None = Field(None, ge=0)
    query: str | None = Field(None, description="按基因名 / ID / 注释模糊搜索")
    max_features: int = Field(2000, ge=10, le=10000)


class IgvExportRequest(BaseModel):
    track_name: str = Field("LabSpace_SNPindex", max_length=120)
    tool: str = Field("qtlseq")
    windows: list[dict[str, Any]] = Field(default_factory=list)


# ------------------------------------------------------------------ 通用解析工具


def _safe_float(val: Any, default: float = 0.0) -> float:
    if val is None:
        return default
    s = str(val).strip()
    if not s or s in (".", "NA", "NaN", "nan", "-"):
        return default
    try:
        v = float(s)
        return default if math.isnan(v) or math.isinf(v) else v
    except ValueError:
        return default


def _safe_int(val: Any, default: int = 0) -> int:
    return int(round(_safe_float(val, float(default))))


def _norm_col(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", name.strip().lower()).strip("_")


def _detect_delimiter(header_line: str) -> str:
    if "\t" in header_line:
        return "\t"
    if "," in header_line:
        return ","
    return "\t"


def _natural_chrom_key(chrom: str) -> tuple[int, int, str]:
    m = re.search(r"(\d+)", chrom)
    if m:
        return (0, int(m.group(1)), chrom)
    return (1, 0, chrom)


# ------------------------------------------------------------------ SNPindexViewer 核心算法


def parse_snpindex_table(text: str, tool_hint: str = "auto") -> dict[str, Any]:
    """自动识别 MutMap / MutMap+ / QTL-seq v2/v3 表头并解析为统一变异数组。"""
    raw = text.strip()
    if not raw:
        raise HTTPException(status_code=400, detail="输入数据为空")
    if len(raw.encode("utf-8")) > MAX_TEXT_BYTES:
        raise HTTPException(status_code=413, detail="文件超过 25 MB 限制")

    lines = [ln for ln in raw.splitlines() if ln.strip() and not ln.startswith("##")]
    if len(lines) < 2:
        raise HTTPException(status_code=400, detail="至少需要表头与一行数据")

    delim = _detect_delimiter(lines[0])
    reader = csv.reader(io.StringIO("\n".join(lines)), delimiter=delim)
    raw_headers = next(reader)
    norm_headers = [_norm_col(h) for h in raw_headers]
    col_map = {h: idx for idx, h in enumerate(norm_headers)}

    def find_col(*aliases: str) -> int | None:
        for a in aliases:
            if a in col_map:
                return col_map[a]
        return None

    c_chrom = find_col("chrom", "chr", "chromosome", "contig", "seqid")
    c_pos = find_col("posi", "pos", "position", "coord")
    if c_chrom is None or c_pos is None:
        raise HTTPException(
            status_code=400,
            detail="无法识别 CHROM/POS 列，请确认是 MutMap 或 QTL-seq 输出表",
        )

    c_var = find_col("variant", "type", "var_type")
    c_depth = find_col("depth", "dp", "mut_depth")
    c_b1_depth = find_col("bulk1_depth", "b1_depth", "high_depth", "dp1")
    c_b2_depth = find_col("bulk2_depth", "b2_depth", "low_depth", "dp2")
    c_snp_idx = find_col("snp_index", "snpindex", "index")
    c_b1_idx = find_col("bulk1_snp_index", "b1_snp_index", "high_snp_index", "snp_index_1")
    c_b2_idx = find_col("bulk2_snp_index", "b2_snp_index", "low_snp_index", "snp_index_2")
    c_delta = find_col("delta_snp_index", "delta_index", "delta", "deltasnpindex")
    c_p99 = find_col("p99", "ci99", "p99_upper", "p99_u")
    c_p95 = find_col("p95", "ci95", "p95_upper", "p95_u")
    c_impact = find_col("impact", "snpeff_impact", "ann_impact")
    c_gene = find_col("gene", "gene_name", "gene_id", "locus")
    c_effect = find_col("effect", "annotation", "consequence")
    c_hgvs = find_col("hgvs", "hgvs_p", "aa_change", "hgvs_c")
    c_ref = find_col("ref", "reference")
    c_alt = find_col("alt", "alternative")

    # 自动识别流程类型
    if tool_hint in ("mutmap", "mutmap_plus", "qtlseq"):
        tool = tool_hint
    elif c_delta is not None or (c_b1_idx is not None and c_b2_idx is not None):
        tool = "qtlseq"
    else:
        tool = "mutmap"

    variants: list[dict[str, Any]] = []
    chrom_set: set[str] = set()
    has_neg_index = False

    def cell(row: list[str], idx: int | None) -> str:
        if idx is None or idx >= len(row):
            return ""
        return row[idx].strip()

    for row in reader:
        if not row or len(row) <= max(c_chrom, c_pos):
            continue
        chrom = cell(row, c_chrom)
        pos = _safe_int(cell(row, c_pos), -1)
        if not chrom or pos < 0:
            continue
        chrom_set.add(chrom)
        vtype = cell(row, c_var).lower() or "snp"
        if "indel" in vtype or "ins" in vtype or "del" in vtype:
            vtype = "indel"
        else:
            vtype = "snp"

        p99 = abs(_safe_float(cell(row, c_p99), 0.72 if tool == "qtlseq" else 0.90))
        p95 = abs(_safe_float(cell(row, c_p95), 0.56 if tool == "qtlseq" else 0.78))

        if tool == "qtlseq":
            b1_d = _safe_int(cell(row, c_b1_depth), _safe_int(cell(row, c_depth), 20))
            b2_d = _safe_int(cell(row, c_b2_depth), _safe_int(cell(row, c_depth), 20))
            b1_i = _safe_float(cell(row, c_b1_idx), 0.5)
            b2_i = _safe_float(cell(row, c_b2_idx), 0.5)
            delta = _safe_float(cell(row, c_delta), b1_i - b2_i)
            depth = min(b1_d, b2_d)
            snp_idx = delta
            if delta < 0:
                has_neg_index = True
        else:
            depth = _safe_int(cell(row, c_depth), 20)
            b1_d = depth
            b2_d = depth
            snp_idx = _safe_float(cell(row, c_snp_idx), _safe_float(cell(row, c_delta), 0.0))
            b1_i = snp_idx
            b2_i = 0.0
            delta = snp_idx
            if snp_idx < 0:
                has_neg_index = True

        impact = cell(row, c_impact).upper() or "MODIFIER"
        if impact not in ("HIGH", "MODERATE", "LOW", "MODIFIER"):
            impact = "MODIFIER"

        variants.append(
            {
                "chrom": chrom,
                "pos": pos,
                "variant": vtype,
                "ref": cell(row, c_ref),
                "alt": cell(row, c_alt),
                "depth": depth,
                "bulk1Depth": b1_d,
                "bulk2Depth": b2_d,
                "snpIndex": round(snp_idx, 4),
                "bulk1Idx": round(b1_i, 4),
                "bulk2Idx": round(b2_i, 4),
                "delta": round(delta, 4),
                "p99": round(p99, 4),
                "p95": round(p95, 4),
                "impact": impact,
                "gene": cell(row, c_gene),
                "effect": cell(row, c_effect),
                "hgvs": cell(row, c_hgvs),
            }
        )

    if tool_hint == "auto" and tool == "mutmap" and has_neg_index:
        tool = "mutmap_plus"

    chroms = sorted(chrom_set, key=_natural_chrom_key)
    return {"tool": tool, "chroms": chroms, "variants": variants}


def run_snpindex_analysis(req: SnpIndexAnalyzeRequest) -> dict[str, Any]:
    """O(N + W) 双指针滑窗计算、候选 QTL 区间聚合与深度直方图。"""
    dataset = parse_snpindex_table(req.text, req.tool_hint)
    tool = dataset["tool"]
    qtl = tool == "qtlseq"
    two_sided = tool in ("qtlseq", "mutmap_plus")

    by_chr: dict[str, list[dict[str, Any]]] = {c: [] for c in dataset["chroms"]}
    filtered: list[dict[str, Any]] = []
    depth_values: list[int] = []

    for v in dataset["variants"]:
        depth_values.append(v["depth"])
        if qtl:
            if not (req.min_depth <= v["bulk1Depth"] <= req.max_depth):
                continue
            if not (req.min_depth <= v["bulk2Depth"] <= req.max_depth):
                continue
        else:
            if not (req.min_depth <= v["depth"] <= req.max_depth):
                continue
        if not req.include_indels and v["variant"] != "snp":
            continue
        filtered.append(v)
        by_chr.setdefault(v["chrom"], []).append(v)

    for arr in by_chr.values():
        arr.sort(key=lambda item: item["pos"])

    win_size = max(1000, req.window_kb * 1000)
    step_size = max(1000, req.step_kb * 1000)

    windows: list[dict[str, Any]] = []
    candidates: list[dict[str, Any]] = []
    chrom_stats: list[dict[str, Any]] = []

    for chrom in dataset["chroms"]:
        vs = by_chr.get(chrom, [])
        if not vs:
            continue
        max_pos = vs[-1]["pos"]
        chrom_windows: list[dict[str, Any]] = []

        # O(N + W) 双指针滑窗（严格对齐 SNPindexViewer/js/analysis.js）
        left = 0
        right = 0
        n = len(vs)
        sum_idx = 0.0
        sum_b1 = 0.0
        sum_b2 = 0.0
        sum_p95 = 0.0
        sum_p99 = 0.0

        win_start = 0
        while win_start <= max_pos:
            win_end = win_start + win_size
            while right < n and vs[right]["pos"] <= win_end:
                cur = vs[right]
                sum_idx += cur["delta"] if qtl else cur["snpIndex"]
                sum_b1 += cur["bulk1Idx"]
                sum_b2 += cur["bulk2Idx"]
                sum_p95 += cur["p95"]
                sum_p99 += cur["p99"]
                right += 1
            while left < right and vs[left]["pos"] < win_start:
                cur = vs[left]
                sum_idx -= cur["delta"] if qtl else cur["snpIndex"]
                sum_b1 -= cur["bulk1Idx"]
                sum_b2 -= cur["bulk2Idx"]
                sum_p95 -= cur["p95"]
                sum_p99 -= cur["p99"]
                left += 1

            cnt = right - left
            if cnt > 0:
                mean_idx = sum_idx / cnt
                mean_p95 = sum_p95 / cnt
                mean_p99 = sum_p99 / cnt
                mag = abs(mean_idx) if two_sided else mean_idx
                sig_99 = mag > mean_p99
                sig_95 = mag > mean_p95
                w = {
                    "chrom": chrom,
                    "start": win_start,
                    "end": min(win_end, max_pos),
                    "mid": win_start + win_size // 2,
                    "n": cnt,
                    "meanIndex": round(mean_idx, 4),
                    "meanBulk1": round(sum_b1 / cnt, 4),
                    "meanBulk2": round(sum_b2 / cnt, 4),
                    "p95": round(mean_p95, 4),
                    "p99": round(mean_p99, 4),
                    "sig95": sig_95,
                    "sig99": sig_99,
                }
                chrom_windows.append(w)
                windows.append(w)

            if max_pos <= win_size:
                break
            win_start += step_size

        # 聚合相邻超过 p95 的候选区间
        active_cand: dict[str, Any] | None = None
        for w in chrom_windows:
            if w["sig95"]:
                mag = abs(w["meanIndex"]) if two_sided else w["meanIndex"]
                if active_cand is None:
                    active_cand = {
                        "chrom": chrom,
                        "start": w["start"],
                        "end": w["end"],
                        "peakPos": w["mid"],
                        "peakValue": w["meanIndex"],
                        "peakMag": mag,
                        "sigLevel": "p99" if w["sig99"] else "p95",
                        "windowCount": 1,
                    }
                else:
                    active_cand["end"] = max(active_cand["end"], w["end"])
                    active_cand["windowCount"] += 1
                    if w["sig99"]:
                        active_cand["sigLevel"] = "p99"
                    if mag > active_cand["peakMag"]:
                        active_cand["peakMag"] = mag
                        active_cand["peakValue"] = w["meanIndex"]
                        active_cand["peakPos"] = w["mid"]
            else:
                if active_cand is not None:
                    candidates.append(active_cand)
                    active_cand = None
        if active_cand is not None:
            candidates.append(active_cand)

        peak_w = max(
            chrom_windows,
            key=lambda x: abs(x["meanIndex"]) if two_sided else x["meanIndex"],
            default=None,
        )
        chrom_stats.append(
            {
                "chrom": chrom,
                "length": max_pos,
                "variantCount": len(vs),
                "windowCount": len(chrom_windows),
                "peakIndex": peak_w["meanIndex"] if peak_w else 0.0,
                "peakPos": peak_w["mid"] if peak_w else 0,
                "hasSig95": any(w["sig95"] for w in chrom_windows),
                "hasSig99": any(w["sig99"] for w in chrom_windows),
            }
        )

    # 统计每个候选区间的变异数与 HIGH/MODERATE 候选基因
    for idx, c in enumerate(candidates, start=1):
        vs_in = [
            v
            for v in by_chr.get(c["chrom"], [])
            if c["start"] <= v["pos"] <= c["end"]
        ]
        hi = [v for v in vs_in if v["impact"] == "HIGH"]
        mod = [v for v in vs_in if v["impact"] == "MODERATE"]
        genes = sorted({v["gene"] for v in hi + mod if v["gene"]})
        c["id"] = f"QTL-{idx}"
        c["variantCount"] = len(vs_in)
        c["highImpactCount"] = len(hi)
        c["moderateImpactCount"] = len(mod)
        c["candidateGenes"] = genes[:12]
        c.pop("peakMag", None)

    # 深度分布直方图（12 档）
    depth_hist: list[dict[str, Any]] = []
    if depth_values:
        d_min = min(depth_values)
        d_max = max(depth_values)
        bins = 12
        span = max(1, math.ceil((d_max - d_min + 1) / bins))
        counts = [0] * bins
        for dv in depth_values:
            bi = min(bins - 1, (dv - d_min) // span)
            counts[bi] += 1
        for bi in range(bins):
            lo = d_min + bi * span
            hi_b = lo + span - 1
            depth_hist.append({"range": f"{lo}-{hi_b}", "min": lo, "max": hi_b, "count": counts[bi]})

    return {
        "tool": tool,
        "twoSided": two_sided,
        "totalRawVariants": len(dataset["variants"]),
        "filteredVariants": len(filtered),
        "chroms": dataset["chroms"],
        "chromStats": chrom_stats,
        "windows": windows,
        "candidates": candidates,
        "variants": filtered[:5000],
        "depthHistogram": depth_hist,
        "params": {
            "windowKb": req.window_kb,
            "stepKb": req.step_kb,
            "minDepth": req.min_depth,
            "maxDepth": req.max_depth,
            "includeIndels": req.include_indels,
        },
    }


# ------------------------------------------------------------------ JBrowse 2 风格多轨道解析器


def _parse_gff_attrs(attr_str: str, is_gtf: bool) -> dict[str, str]:
    out: dict[str, str] = {}
    if not attr_str or attr_str == ".":
        return out
    for part in attr_str.split(";"):
        part = part.strip()
        if not part:
            continue
        if is_gtf and " " in part and "=" not in part:
            k, v = part.split(" ", 1)
            out[k.strip()] = v.strip().strip('"')
        elif "=" in part:
            k, v = part.split("=", 1)
            out[k.strip()] = unquote(v.strip())
    return out


def _pack_lanes(features: list[dict[str, Any]], gap_bp: int = 1000) -> int:
    """贪心区间泳道排布（参考 JBrowse LinearBasicDisplay / gene_track.js），避免基因重叠。"""
    features.sort(key=lambda f: (f["start"], -(f["end"] - f["start"])))
    lane_ends: list[int] = []
    for feat in features:
        placed = False
        for li, end_pos in enumerate(lane_ends):
            if feat["start"] > end_pos + gap_bp:
                feat["lane"] = li
                lane_ends[li] = feat["end"]
                placed = True
                break
        if not placed:
            feat["lane"] = len(lane_ends)
            lane_ends.append(feat["end"])
    return max(1, len(lane_ends))


def _detect_track_format(lines: list[str], filename: str | None, hint: str) -> str:
    fmt = (hint or "auto").strip().lower()
    if fmt and fmt != "auto":
        return fmt
    if filename:
        fn = filename.lower()
        if fn.endswith(".gz"):
            fn = fn[:-3]
        ext_map = {
            ".gff3": "gff3",
            ".gff": "gff3",
            ".gtf": "gtf",
            ".vcf": "vcf",
            ".narrowpeak": "narrowpeak",
            ".broadpeak": "broadpeak",
            ".bedgraph": "bedgraph",
            ".bdg": "bedgraph",
            ".wig": "wig",
            ".wiggle": "wig",
            ".gb": "genbank",
            ".gbk": "genbank",
            ".gbff": "genbank",
            ".bed": "bed",
            ".tsv": "tsv",
            ".csv": "csv",
        }
        for ext, target in ext_map.items():
            if fn.endswith(ext):
                return target

    head_sample = "\n".join(lines[:25])
    if "##fileformat=VCF" in head_sample or any(ln.startswith("#CHROM") for ln in lines[:25]):
        return "vcf"
    if any(ln.startswith("LOCUS ") for ln in lines[:10]):
        return "genbank"
    if any(ln.startswith(("variableStep", "fixedStep")) for ln in lines[:25]):
        return "wig"
    if "type=bedGraph" in head_sample or "type=bedgraph" in head_sample.lower():
        return "bedgraph"
    if "##gff-version" in head_sample:
        return "gff3"

    first_data = next((ln for ln in lines if not ln.startswith(("#", "track", "browser"))), "")
    parts = first_data.split("\t")
    if len(parts) >= 9 and ('gene_id "' in parts[8] or 'transcript_id "' in parts[8]):
        return "gtf"
    if len(parts) >= 9 and "=" in parts[8]:
        return "gff3"
    if len(parts) == 10 and parts[5] in (".", "+", "-"):
        try:
            float(parts[6])
            int(parts[9])
            return "narrowpeak"
        except ValueError:
            pass
    if len(parts) == 4:
        try:
            int(parts[1])
            int(parts[2])
            float(parts[3])
            return "bedgraph"
        except ValueError:
            pass
    # 检测含表头的自定义 TSV/CSV 注释表
    low_first = first_data.lower()
    if any(k in low_first for k in ("chrom", "chr", "seqid")) and any(k in low_first for k in ("start", "pos", "posi")):
        return "csv" if ("," in first_data and "\t" not in first_data) else "tsv"
    return "bed"


def _parse_genbank_features(lines: list[str]) -> tuple[list[dict[str, Any]], dict[str, int]]:
    """原生解析 GenBank (.gb/.gbk) LOCUS 与 FEATURES（支持 complement/join）。"""
    features: list[dict[str, Any]] = []
    chrom_lengths: dict[str, int] = defaultdict(int)
    cur_chrom = "GenBank_Seq"
    in_features = False
    cur_type = ""
    cur_loc = ""
    cur_quals: dict[str, str] = {}
    last_qual = ""

    def flush_feat() -> None:
        nonlocal cur_type, cur_loc, cur_quals
        if not cur_type or not cur_loc:
            return
        if cur_type.lower() not in ("gene", "cds", "mrna", "exon", "misc_feature", "regulatory", "promoter"):
            cur_type, cur_loc, cur_quals = "", "", {}
            return
        strand = "-" if "complement" in cur_loc else "+"
        pairs = re.findall(r"(\d+)\.\.(\d+)", cur_loc)
        if not pairs:
            singles = re.findall(r"(\d+)", cur_loc)
            if singles:
                pairs = [(singles[0], singles[0])]
        if not pairs:
            cur_type, cur_loc, cur_quals = "", "", {}
            return
        exons = sorted([[int(a), int(b)] for a, b in pairs])
        start = exons[0][0]
        end = exons[-1][1]
        chrom_lengths[cur_chrom] = max(chrom_lengths[cur_chrom], end)
        fid = cur_quals.get("locus_tag") or cur_quals.get("gene") or f"{cur_chrom}:{start}-{end}"
        name = cur_quals.get("gene") or cur_quals.get("label") or fid
        features.append(
            {
                "id": f"gb-{len(features) + 1}-{fid}",
                "name": name,
                "type": cur_type.lower(),
                "chrom": cur_chrom,
                "start": start,
                "end": end,
                "strand": strand,
                "product": cur_quals.get("product") or cur_quals.get("note") or "",
                "exons": exons,
                "cds": exons if cur_type.lower() == "cds" else [],
            }
        )
        cur_type, cur_loc, cur_quals = "", "", {}

    for raw_ln in lines:
        if raw_ln.startswith("LOCUS "):
            flush_feat()
            parts = raw_ln.split()
            if len(parts) >= 2:
                cur_chrom = parts[1]
            if len(parts) >= 3 and parts[2].isdigit():
                chrom_lengths[cur_chrom] = max(chrom_lengths[cur_chrom], int(parts[2]))
            in_features = False
            continue
        if raw_ln.startswith("FEATURES"):
            in_features = True
            continue
        if raw_ln.startswith(("ORIGIN", "//")):
            flush_feat()
            in_features = False
            continue
        if not in_features:
            continue
        # 特征起始行：5 空格 + 类型 + 坐标
        m_feat = re.match(r"^\s{5}(\S+)\s+(.+)$", raw_ln)
        if m_feat:
            flush_feat()
            cur_type = m_feat.group(1).strip()
            cur_loc = m_feat.group(2).strip()
            last_qual = ""
            continue
        stripped = raw_ln.strip()
        if stripped.startswith("/"):
            if "=" in stripped:
                k, v = stripped[1:].split("=", 1)
                last_qual = k.strip()
                cur_quals[last_qual] = v.strip().strip('"')
            else:
                last_qual = stripped[1:].strip()
                cur_quals[last_qual] = "true"
        elif last_qual:
            cur_quals[last_qual] = (cur_quals[last_qual] + " " + stripped.strip('"')).strip()
        elif cur_loc:
            cur_loc += stripped

    flush_feat()
    return features, chrom_lengths


def parse_genome_track(req: TrackParseRequest) -> dict[str, Any]:
    """原生解析 GFF3 / GTF / BED / narrowPeak / broadPeak / VCF / bedGraph / WIG / GenBank / TSV-CSV 轨道。"""
    raw = req.text.strip()
    if not raw:
        raise HTTPException(status_code=400, detail="轨道内容为空")
    if len(raw.encode("utf-8")) > MAX_TEXT_BYTES:
        raise HTTPException(status_code=413, detail="轨道文件超过 25 MB 限制")

    lines = [ln for ln in raw.splitlines() if ln.strip()]
    fmt = _detect_track_format(lines, req.filename, req.format)

    features: list[dict[str, Any]] = []
    chrom_lengths: dict[str, int] = defaultdict(int)
    track_kind = "feature"

    if fmt in ("gff3", "gtf"):
        is_gtf = fmt == "gtf"
        genes: dict[str, dict[str, Any]] = {}
        mrna_to_gene: dict[str, str] = {}
        subfeatures_by_parent: dict[str, list[dict[str, Any]]] = defaultdict(list)

        for ln in lines:
            if ln.startswith("#"):
                continue
            cols = ln.split("\t")
            if len(cols) < 9:
                continue
            chrom, source, ftype, s_str, e_str, score, strand, phase, attr_str = cols[:9]
            start = _safe_int(s_str, 0)
            end = _safe_int(e_str, start)
            chrom_lengths[chrom] = max(chrom_lengths[chrom], end)
            attrs = _parse_gff_attrs(attr_str, is_gtf)
            fid = attrs.get("ID") or attrs.get("gene_id") or f"{chrom}:{start}-{end}"
            name = attrs.get("Name") or attrs.get("gene_name") or attrs.get("gene") or fid
            parent = (attrs.get("Parent") or attrs.get("transcript_id") or attrs.get("gene_id") or "").split(",")[0]

            fl = ftype.lower()
            if fl == "gene":
                genes[fid] = {
                    "id": fid,
                    "name": name,
                    "type": "gene",
                    "chrom": chrom,
                    "start": start,
                    "end": end,
                    "strand": strand if strand in ("+", "-") else ".",
                    "source": source,
                    "product": attrs.get("product") or attrs.get("Note") or attrs.get("description") or "",
                    "exons": [],
                    "cds": [],
                    "attrs": attrs,
                }
            elif fl in ("mrna", "transcript"):
                if parent:
                    mrna_to_gene[fid] = parent
                if parent not in genes and is_gtf:
                    genes[parent or fid] = {
                        "id": parent or fid,
                        "name": name,
                        "type": "gene",
                        "chrom": chrom,
                        "start": start,
                        "end": end,
                        "strand": strand if strand in ("+", "-") else ".",
                        "source": source,
                        "product": attrs.get("product") or attrs.get("Note") or "",
                        "exons": [],
                        "cds": [],
                        "attrs": attrs,
                    }
            elif fl in ("exon", "cds", "five_prime_utr", "three_prime_utr"):
                subfeatures_by_parent[parent].append(
                    {"type": fl, "start": start, "end": end, "phase": phase}
                )
                if is_gtf and attrs.get("gene_id") and attrs["gene_id"] not in genes:
                    gid = attrs["gene_id"]
                    genes[gid] = {
                        "id": gid,
                        "name": attrs.get("gene_name") or gid,
                        "type": "gene",
                        "chrom": chrom,
                        "start": start,
                        "end": end,
                        "strand": strand if strand in ("+", "-") else ".",
                        "source": source,
                        "product": attrs.get("product") or "",
                        "exons": [],
                        "cds": [],
                        "attrs": attrs,
                    }
            elif fl not in ("chromosome", "region", "contig"):
                # 支持独立特征行（如 repeat_region / TE / QTL / motif）
                genes.setdefault(
                    fid,
                    {
                        "id": fid,
                        "name": name,
                        "type": fl,
                        "chrom": chrom,
                        "start": start,
                        "end": end,
                        "strand": strand if strand in ("+", "-") else ".",
                        "source": source,
                        "product": attrs.get("product") or attrs.get("Note") or ftype,
                        "exons": [[start, end]],
                        "cds": [],
                        "attrs": attrs,
                    },
                )

        for pid, subs in subfeatures_by_parent.items():
            gid = mrna_to_gene.get(pid, pid)
            g = genes.get(gid)
            if not g:
                continue
            for sf in subs:
                if sf["type"] == "exon":
                    g["exons"].append([sf["start"], sf["end"]])
                elif sf["type"] == "cds":
                    g["cds"].append([sf["start"], sf["end"]])
                g["start"] = min(g["start"], sf["start"])
                g["end"] = max(g["end"], sf["end"])

        for g in genes.values():
            g["exons"].sort()
            g["cds"].sort()
            features.append(g)

    elif fmt in ("bed", "narrowpeak", "broadpeak"):
        for idx, ln in enumerate(lines):
            if ln.startswith(("#", "track", "browser")):
                continue
            cols = ln.split("\t")
            if len(cols) < 3:
                cols = ln.split()
            if len(cols) < 3:
                continue
            chrom = cols[0]
            start = _safe_int(cols[1], 0)
            end = _safe_int(cols[2], start)
            chrom_lengths[chrom] = max(chrom_lengths[chrom], end)
            name = cols[3] if len(cols) > 3 and cols[3] != "." else f"{fmt.upper()}_{idx + 1}"
            score = _safe_float(cols[4], 0.0) if len(cols) > 4 else 0.0
            strand = cols[5] if len(cols) > 5 and cols[5] in ("+", "-") else "."
            extra_desc = f"score={score}" if len(cols) > 4 else ""
            if fmt in ("narrowpeak", "broadpeak") and len(cols) >= 9:
                sig_val = _safe_float(cols[6], 0.0)
                q_val = _safe_float(cols[8], -1.0)
                summit = _safe_int(cols[9], -1) if len(cols) > 9 else -1
                extra_desc = f"signal={sig_val:.2f}, q={q_val:.2f}" + (
                    f", summit={start + summit}" if summit >= 0 else ""
                )
            features.append(
                {
                    "id": f"{fmt}-{idx + 1}",
                    "name": name,
                    "type": fmt,
                    "chrom": chrom,
                    "start": start,
                    "end": end,
                    "strand": strand,
                    "score": score,
                    "product": extra_desc,
                    "exons": [[start, end]],
                    "cds": [],
                }
            )

    elif fmt == "bedgraph":
        track_kind = "signal"
        for idx, ln in enumerate(lines):
            if ln.startswith(("#", "track", "browser")):
                continue
            cols = ln.split()
            if len(cols) < 4:
                continue
            chrom = cols[0]
            start = _safe_int(cols[1], 0)
            end = _safe_int(cols[2], start + 1)
            val = _safe_float(cols[3], 0.0)
            chrom_lengths[chrom] = max(chrom_lengths[chrom], end)
            features.append(
                {
                    "id": f"bg-{idx + 1}",
                    "name": f"{val:.3g}",
                    "type": "signal",
                    "chrom": chrom,
                    "start": start,
                    "end": end,
                    "strand": ".",
                    "score": val,
                    "product": f"bedGraph value={val}",
                    "exons": [],
                    "cds": [],
                }
            )

    elif fmt == "wig":
        track_kind = "signal"
        cur_chrom = ""
        mode = ""
        span = 1
        step = 1
        cur_pos = 1
        for idx, ln in enumerate(lines):
            if ln.startswith(("#", "track", "browser")):
                continue
            if ln.startswith("variableStep"):
                mode = "var"
                m_c = re.search(r"chrom=(\S+)", ln)
                m_s = re.search(r"span=(\d+)", ln)
                cur_chrom = m_c.group(1) if m_c else cur_chrom
                span = int(m_s.group(1)) if m_s else 1
                continue
            if ln.startswith("fixedStep"):
                mode = "fix"
                m_c = re.search(r"chrom=(\S+)", ln)
                m_st = re.search(r"start=(\d+)", ln)
                m_sp = re.search(r"step=(\d+)", ln)
                m_sn = re.search(r"span=(\d+)", ln)
                cur_chrom = m_c.group(1) if m_c else cur_chrom
                cur_pos = int(m_st.group(1)) if m_st else 1
                step = int(m_sp.group(1)) if m_sp else 1
                span = int(m_sn.group(1)) if m_sn else step
                continue
            if not cur_chrom:
                continue
            parts = ln.split()
            if mode == "var" and len(parts) >= 2:
                st = _safe_int(parts[0], 0)
                val = _safe_float(parts[1], 0.0)
                en = st + span
            elif mode == "fix" and len(parts) >= 1:
                st = cur_pos
                en = st + span
                val = _safe_float(parts[0], 0.0)
                cur_pos += step
            else:
                continue
            chrom_lengths[cur_chrom] = max(chrom_lengths[cur_chrom], en)
            features.append(
                {
                    "id": f"wig-{idx + 1}",
                    "name": f"{val:.3g}",
                    "type": "signal",
                    "chrom": cur_chrom,
                    "start": st,
                    "end": en,
                    "strand": ".",
                    "score": val,
                    "product": f"WIG value={val}",
                    "exons": [],
                    "cds": [],
                }
            )

    elif fmt == "genbank":
        features, chrom_lengths = _parse_genbank_features(lines)

    elif fmt == "vcf":
        for idx, ln in enumerate(lines):
            if ln.startswith("#"):
                continue
            cols = ln.split("\t")
            if len(cols) < 5:
                continue
            chrom = cols[0]
            pos = _safe_int(cols[1], 0)
            vid = cols[2] if cols[2] != "." else f"{chrom}:{pos}"
            ref = cols[3]
            alt = cols[4]
            qual = _safe_float(cols[5], 0.0) if len(cols) > 5 else 0.0
            flt = cols[6] if len(cols) > 6 else "PASS"
            info = cols[7] if len(cols) > 7 else ""
            impact = "MODIFIER"
            gene = ""
            m_ann = re.search(r"ANN=([^;]+)", info)
            if m_ann:
                parts = m_ann.group(1).split("|")
                if len(parts) > 3:
                    impact = parts[2].upper() or "MODIFIER"
                    gene = parts[3]
            end = pos + max(len(ref), 1)
            chrom_lengths[chrom] = max(chrom_lengths[chrom], end)
            features.append(
                {
                    "id": vid,
                    "name": f"{ref}>{alt}" + (f" ({gene})" if gene else ""),
                    "type": "variant",
                    "chrom": chrom,
                    "start": pos,
                    "end": end,
                    "strand": ".",
                    "ref": ref,
                    "alt": alt,
                    "qual": qual,
                    "filter": flt,
                    "impact": impact,
                    "gene": gene,
                    "product": info[:180],
                    "exons": [],
                    "cds": [],
                }
            )

    elif fmt in ("tsv", "csv"):
        delim = "," if fmt == "csv" else "\t"
        data_lines = [ln for ln in lines if not ln.startswith("#")]
        reader = csv.reader(io.StringIO("\n".join(data_lines)), delimiter=delim)
        headers = [_norm_col(h) for h in next(reader, [])]
        hmap = {h: i for i, h in enumerate(headers)}

        def col_idx(*keys: str) -> int | None:
            for k in keys:
                if k in hmap:
                    return hmap[k]
            return None

        i_chr = col_idx("chrom", "chr", "chromosome", "seqid", "contig")
        i_st = col_idx("start", "pos", "posi", "position", "begin")
        i_en = col_idx("end", "stop", "end_pos")
        i_name = col_idx("name", "gene", "gene_name", "id", "marker", "locus", "feature")
        i_strand = col_idx("strand", "dir")
        i_score = col_idx("score", "value", "signal", "lod", "log2fc")
        i_desc = col_idx("product", "description", "desc", "note", "annotation", "effect", "type")
        if i_chr is None or i_st is None:
            raise HTTPException(status_code=400, detail="自定义注释表缺少 chrom/chr 与 start/pos 列")

        def getc(row: list[str], idx: int | None) -> str:
            return row[idx].strip() if idx is not None and idx < len(row) else ""

        for idx, row in enumerate(reader):
            if not row or len(row) <= max(i_chr, i_st):
                continue
            chrom = getc(row, i_chr)
            start = _safe_int(getc(row, i_st), -1)
            if not chrom or start < 0:
                continue
            end = _safe_int(getc(row, i_en), start + 1) if i_en is not None else start + 1
            if end < start:
                start, end = end, start
            chrom_lengths[chrom] = max(chrom_lengths[chrom], end)
            name = getc(row, i_name) or f"SITE_{idx + 1}"
            strand = getc(row, i_strand)
            if strand not in ("+", "-"):
                strand = "."
            score = _safe_float(getc(row, i_score), 0.0) if i_score is not None else 0.0
            desc = getc(row, i_desc)
            features.append(
                {
                    "id": f"tbl-{idx + 1}",
                    "name": name,
                    "type": "annotation",
                    "chrom": chrom,
                    "start": start,
                    "end": end,
                    "strand": strand,
                    "score": score,
                    "product": desc,
                    "exons": [[start, end]],
                    "cds": [],
                }
            )
    else:
        raise HTTPException(status_code=400, detail=f"不支持的轨道格式: {fmt}")

    # 过滤染色体、区间与关键词
    q = (req.query or "").strip().lower()
    filtered = []
    for f in features:
        if req.chrom and f["chrom"] != req.chrom:
            continue
        if req.start is not None and f["end"] < req.start:
            continue
        if req.end is not None and f["start"] > req.end:
            continue
        if q:
            hay = f"{f.get('id', '')} {f.get('name', '')} {f.get('product', '')} {f.get('gene', '')}".lower()
            if q not in hay:
                continue
        filtered.append(f)

    total_matched = len(filtered)
    filtered = filtered[: req.max_features]

    # 按染色体分泳道
    by_chr: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for f in filtered:
        by_chr[f["chrom"]].append(f)

    lane_counts: dict[str, int] = {}
    if track_kind == "feature":
        for ch, arr in by_chr.items():
            span = max((x["end"] for x in arr), default=1) - min((x["start"] for x in arr), default=0)
            gap = max(200, int(span * 0.015))
            lane_counts[ch] = _pack_lanes(arr, gap_bp=gap)
    else:
        for ch in by_chr:
            lane_counts[ch] = 1

    scores = [float(f.get("score", 0.0)) for f in filtered] if track_kind == "signal" else []
    signal_stats = (
        {"min": min(scores), "max": max(scores)} if scores else None
    )

    chroms = sorted(chrom_lengths.keys(), key=_natural_chrom_key)
    return {
        "format": fmt,
        "trackKind": track_kind,
        "totalParsed": len(features),
        "totalMatched": total_matched,
        "chroms": chroms,
        "chromLengths": dict(chrom_lengths),
        "laneCounts": lane_counts,
        "signalStats": signal_stats,
        "features": filtered,
    }


# ------------------------------------------------------------------ 内置水稻科研基准演示集


def _build_qtlseq_demo() -> dict[str, Any]:
    """水稻稻瘟病抗性 QTL-seq 演示集（Chr06 抗病主效 QTL 峰 + 完整 GFF3 外显子/CDS 轨道）。"""
    rows = [
        "CHROM\tPOSI\tVARIANT\tbulk1_depth\tbulk2_depth\tbulk1_SNP-index\tbulk2_SNP-index\tdelta_SNP-index\tp99\tp95\tIMPACT\tGENE\tEFFECT\tHGVS"
    ]
    # Chr01 (基线对照染色体)
    for i in range(1, 55):
        pos = i * 400_000
        b1 = 0.48 + 0.09 * math.sin(i * 0.7)
        b2 = 0.50 + 0.08 * math.cos(i * 0.6)
        delta = b1 - b2
        rows.append(
            f"Chr01\t{pos}\tsnp\t{24 + (i % 15)}\t{22 + (i % 13)}\t{b1:.3f}\t{b2:.3f}\t{delta:.3f}\t0.66\t0.51\tMODIFIER\tOs01g{100000+i*100:07d}\tintergenic_region\t."
        )
    # Chr06 (主效抗病 QTL 峰在 9.0–12.5 Mb，峰值 ~10.4 Mb)
    for i in range(1, 95):
        pos = i * 250_000
        dist = abs(pos - 10_400_000) / 1_600_000
        peak = 0.86 * math.exp(-0.5 * dist * dist)
        noise = 0.06 * math.sin(i * 1.1)
        b1 = min(1.0, max(0.0, 0.50 + 0.46 * peak + noise * 0.5))
        b2 = min(1.0, max(0.0, 0.50 - 0.44 * peak - noise * 0.5))
        delta = b1 - b2
        vtype = "indel" if i % 9 == 0 else "snp"
        impact = "MODIFIER"
        gene = f"Os06g{200000+i*120:07d}"
        effect = "upstream_gene_variant"
        hgvs = "."
        if abs(pos - 10_380_000) < 160_000:
            impact = "HIGH"
            gene = "Os06g0286700 (Pi9)"
            effect = "stop_gained"
            hgvs = "p.Trp412*"
            b1, b2, delta = 0.96, 0.04, 0.92
        elif abs(pos - 10_750_000) < 160_000:
            impact = "MODERATE"
            gene = "Os06g0287500 (NBS-LRR)"
            effect = "missense_variant"
            hgvs = "p.Arg218His"
            b1, b2, delta = 0.91, 0.09, 0.82
        elif abs(pos - 9_800_000) < 160_000:
            impact = "MODERATE"
            gene = "Os06g0284100 (WRKY)"
            effect = "missense_variant"
            hgvs = "p.Ala104Val"
        rows.append(
            f"Chr06\t{pos}\t{vtype}\t{28 + (i % 18)}\t{26 + (i % 16)}\t{b1:.3f}\t{b2:.3f}\t{delta:.3f}\t0.66\t0.51\t{impact}\t{gene}\t{effect}\t{hgvs}"
        )

    gff_lines = [
        "##gff-version 3",
        "Chr06\tMSU\tgene\t9200000\t9450000\t.\t+\t.\tID=Os06g0281000;Name=Os06g0281000;product=Leucine-rich repeat receptor kinase",
        "Chr06\tMSU\tmRNA\t9200000\t9450000\t.\t+\t.\tID=Os06g0281000.1;Parent=Os06g0281000",
        "Chr06\tMSU\texon\t9200000\t9260000\t.\t+\t.\tID=e1;Parent=Os06g0281000.1",
        "Chr06\tMSU\texon\t9340000\t9450000\t.\t+\t.\tID=e2;Parent=Os06g0281000.1",
        "Chr06\tMSU\tCDS\t9210000\t9260000\t.\t+\t0\tID=c1;Parent=Os06g0281000.1",
        "Chr06\tMSU\tCDS\t9340000\t9435000\t.\t+\t0\tID=c2;Parent=Os06g0281000.1",
        "Chr06\tMSU\tgene\t9650000\t9950000\t.\t-\t.\tID=Os06g0284100;Name=OsWRKY45-like;product=WRKY transcription factor",
        "Chr06\tMSU\tmRNA\t9650000\t9950000\t.\t-\t.\tID=Os06g0284100.1;Parent=Os06g0284100",
        "Chr06\tMSU\texon\t9650000\t9740000\t.\t-\t.\tID=e3;Parent=Os06g0284100.1",
        "Chr06\tMSU\texon\t9810000\t9950000\t.\t-\t.\tID=e4;Parent=Os06g0284100.1",
        "Chr06\tMSU\tCDS\t9670000\t9740000\t.\t-\t0\tID=c3;Parent=Os06g0284100.1",
        "Chr06\tMSU\tCDS\t9810000\t9930000\t.\t-\t0\tID=c4;Parent=Os06g0284100.1",
        "Chr06\tMSU\tgene\t10220000\t10540000\t.\t+\t.\tID=Os06g0286700;Name=Pi9 (Blast R-gene);product=NBS-LRR rice blast resistance protein",
        "Chr06\tMSU\tmRNA\t10220000\t10540000\t.\t+\t.\tID=Os06g0286700.1;Parent=Os06g0286700",
        "Chr06\tMSU\texon\t10220000\t10310000\t.\t+\t.\tID=e5;Parent=Os06g0286700.1",
        "Chr06\tMSU\texon\t10350000\t10440000\t.\t+\t.\tID=e6;Parent=Os06g0286700.1",
        "Chr06\tMSU\texon\t10470000\t10540000\t.\t+\t.\tID=e7;Parent=Os06g0286700.1",
        "Chr06\tMSU\tCDS\t10235000\t10310000\t.\t+\t0\tID=c5;Parent=Os06g0286700.1",
        "Chr06\tMSU\tCDS\t10350000\t10440000\t.\t+\t0\tID=c6;Parent=Os06g0286700.1",
        "Chr06\tMSU\tCDS\t10470000\t10525000\t.\t+\t0\tID=c7;Parent=Os06g0286700.1",
        "Chr06\tMSU\tgene\t10640000\t10920000\t.\t-\t.\tID=Os06g0287500;Name=OsNBS-LRR2;product=Disease resistance protein",
        "Chr06\tMSU\tmRNA\t10640000\t10920000\t.\t-\t.\tID=Os06g0287500.1;Parent=Os06g0287500",
        "Chr06\tMSU\texon\t10640000\t10760000\t.\t-\t.\tID=e8;Parent=Os06g0287500.1",
        "Chr06\tMSU\texon\t10820000\t10920000\t.\t-\t.\tID=e9;Parent=Os06g0287500.1",
        "Chr06\tMSU\tCDS\t10660000\t10760000\t.\t-\t0\tID=c8;Parent=Os06g0287500.1",
        "Chr06\tMSU\tCDS\t10820000\t10900000\t.\t-\t0\tID=c9;Parent=Os06g0287500.1",
        "Chr06\tMSU\tgene\t11150000\t11480000\t.\t+\t.\tID=Os06g0290100;Name=OsRLK12;product=Serine/threonine protein kinase",
        "Chr06\tMSU\tmRNA\t11150000\t11480000\t.\t+\t.\tID=Os06g0290100.1;Parent=Os06g0290100",
        "Chr06\tMSU\texon\t11150000\t11280000\t.\t+\t.\tID=e10;Parent=Os06g0290100.1",
        "Chr06\tMSU\texon\t11340000\t11480000\t.\t+\t.\tID=e11;Parent=Os06g0290100.1",
        "Chr06\tMSU\tCDS\t11170000\t11280000\t.\t+\t0\tID=c10;Parent=Os06g0290100.1",
        "Chr06\tMSU\tCDS\t11340000\t11460000\t.\t+\t0\tID=c11;Parent=Os06g0290100.1",
    ]
    return {
        "id": "qtlseq_rice_blast",
        "name": "QTL-seq 水稻稻瘟病抗性定位（Chr06 Pi9 候选峰）",
        "tool": "qtlseq",
        "description": "模拟 Nortai × Hitomebore RIL 双池测序结果，展示 Chr06 抗病主效 QTL 滑窗峰与 GFF3 基因外显子轨道联动。",
        "defaultChrom": "Chr06",
        "snpIndexText": "\n".join(rows),
        "gff3Text": "\n".join(gff_lines),
    }


def _build_mutmap_demo() -> dict[str, Any]:
    """水稻黄绿叶突变体 MutMap 演示集（Chr10 CAO 因果突变峰 + GFF3 基因轨道）。"""
    rows = ["CHROM\tPOSI\tVARIANT\tDEPTH\tSNP-index\tp99\tp95\tIMPACT\tGENE\tEFFECT\tHGVS"]
    for i in range(1, 80):
        pos = i * 280_000
        dist = abs(pos - 19_600_000) / 1_500_000
        idx_val = min(1.0, max(0.05, 0.34 + 0.65 * math.exp(-0.5 * dist * dist) + 0.05 * math.sin(i)))
        impact = "MODIFIER"
        gene = f"Os10g{500000+i*150:07d}"
        effect = "intergenic_region"
        hgvs = "."
        if abs(pos - 19_600_000) < 160_000:
            impact = "HIGH"
            gene = "Os10g0567400 (OsCAO1)"
            effect = "splice_donor_variant"
            hgvs = "c.1204+1G>A"
            idx_val = 1.0
        elif abs(pos - 19_050_000) < 160_000:
            impact = "MODERATE"
            gene = "Os10g0564200 (PPR)"
            effect = "missense_variant"
            hgvs = "p.Gly89Asp"
            idx_val = 0.93
        rows.append(
            f"Chr10\t{pos}\tsnp\t{25 + (i % 20)}\t{idx_val:.3f}\t0.88\t0.74\t{impact}\t{gene}\t{effect}\t{hgvs}"
        )

    gff_lines = [
        "##gff-version 3",
        "Chr10\tMSU\tgene\t18850000\t19200000\t.\t+\t.\tID=Os10g0564200;Name=OsPPR10;product=Pentatricopeptide repeat protein",
        "Chr10\tMSU\tmRNA\t18850000\t19200000\t.\t+\t.\tID=Os10g0564200.1;Parent=Os10g0564200",
        "Chr10\tMSU\texon\t18850000\t18980000\t.\t+\t.\tID=me1;Parent=Os10g0564200.1",
        "Chr10\tMSU\texon\t19060000\t19200000\t.\t+\t.\tID=me2;Parent=Os10g0564200.1",
        "Chr10\tMSU\tCDS\t18870000\t18980000\t.\t+\t0\tID=mc1;Parent=Os10g0564200.1",
        "Chr10\tMSU\tCDS\t19060000\t19180000\t.\t+\t0\tID=mc2;Parent=Os10g0564200.1",
        "Chr10\tMSU\tgene\t19450000\t19780000\t.\t-\t.\tID=Os10g0567400;Name=OsCAO1 (Pale-Green);product=Chlorophyllide a oxygenase 1",
        "Chr10\tMSU\tmRNA\t19450000\t19780000\t.\t-\t.\tID=Os10g0567400.1;Parent=Os10g0567400",
        "Chr10\tMSU\texon\t19450000\t19540000\t.\t-\t.\tID=me3;Parent=Os10g0567400.1",
        "Chr10\tMSU\texon\t19580000\t19670000\t.\t-\t.\tID=me4;Parent=Os10g0567400.1",
        "Chr10\tMSU\texon\t19700000\t19780000\t.\t-\t.\tID=me5;Parent=Os10g0567400.1",
        "Chr10\tMSU\tCDS\t19465000\t19540000\t.\t-\t0\tID=mc3;Parent=Os10g0567400.1",
        "Chr10\tMSU\tCDS\t19580000\t19670000\t.\t-\t0\tID=mc4;Parent=Os10g0567400.1",
        "Chr10\tMSU\tCDS\t19700000\t19765000\t.\t-\t0\tID=mc5;Parent=Os10g0567400.1",
    ]
    return {
        "id": "mutmap_rice_pl1",
        "name": "MutMap 水稻黄绿叶突变体（Chr10 OsCAO1 因果峰）",
        "tool": "mutmap",
        "description": "模拟 Hit1917-pl1 单池突变体测序结果，展示 Chr10 SNP-index 滑窗峰与 OsCAO1 基因外显子定位。",
        "defaultChrom": "Chr10",
        "snpIndexText": "\n".join(rows),
        "gff3Text": "\n".join(gff_lines),
    }


DEMOS = {
    "qtlseq_rice_blast": _build_qtlseq_demo(),
    "mutmap_rice_pl1": _build_mutmap_demo(),
}


# ------------------------------------------------------------------ 路由端点


@router.get("/demos")
async def list_demos(user=Depends(require_user)):
    return {
        "demos": [
            {
                "id": d["id"],
                "name": d["name"],
                "tool": d["tool"],
                "description": d["description"],
                "defaultChrom": d["defaultChrom"],
            }
            for d in DEMOS.values()
        ]
    }


@router.get("/demos/{demo_id}")
async def get_demo(demo_id: str, user=Depends(require_user)):
    demo = DEMOS.get(demo_id)
    if not demo:
        raise HTTPException(status_code=404, detail="未找到对应演示数据集")
    return demo


@router.post("/snpindex/analyze")
async def analyze_snpindex(
    req: SnpIndexAnalyzeRequest,
    user=Depends(require_user),
    _csrf=Depends(require_csrf),
):
    return run_snpindex_analysis(req)


@router.post("/tracks/parse")
async def parse_track(
    req: TrackParseRequest,
    user=Depends(require_user),
    _csrf=Depends(require_csrf),
):
    return parse_genome_track(req)


@router.post("/export/igv")
async def export_igv(
    req: IgvExportRequest,
    user=Depends(require_user),
    _csrf=Depends(require_csrf),
):
    """导出兼容 IGV / JBrowse 的 .igv 滑窗信号轨道。"""
    safe_name = re.sub(r"[^A-Za-z0-9_.-]+", "_", req.track_name.strip()) or "LabSpace_SNPindex"
    lines = [
        "#type=GENE_EXPRESSION",
        f"Chromosome\tStart\tEnd\tFeature\t{safe_name}\tp95\tp99",
    ]
    for i, w in enumerate(req.windows[:20000], start=1):
        chrom = str(w.get("chrom", ""))
        start = int(w.get("start", 0))
        end = int(w.get("end", start + 1))
        val = float(w.get("meanIndex", 0.0))
        p95 = float(w.get("p95", 0.0))
        p99 = float(w.get("p99", 0.0))
        lines.append(f"{chrom}\t{start}\t{end}\twin_{i}\t{val:.4f}\t{p95:.4f}\t{p99:.4f}")
    return PlainTextResponse(
        content="\n".join(lines) + "\n",
        media_type="text/tab-separated-values; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{safe_name}.igv"'},
    )

@router.get("/formats")
async def list_supported_formats(user=Depends(require_user)):
    return {
        "formats": [
            {"id": "gff3", "label": "GFF3 / GFF", "exts": [".gff3", ".gff", ".gff3.gz"], "kind": "feature"},
            {"id": "gtf", "label": "GTF", "exts": [".gtf", ".gtf.gz"], "kind": "feature"},
            {"id": "bed", "label": "BED (3–12列)", "exts": [".bed", ".bed.gz"], "kind": "feature"},
            {"id": "narrowpeak", "label": "ENCODE narrowPeak / broadPeak", "exts": [".narrowPeak", ".broadPeak", ".narrowPeak.gz"], "kind": "feature"},
            {"id": "vcf", "label": "VCF v4.x 变异注释", "exts": [".vcf", ".vcf.gz"], "kind": "feature"},
            {"id": "bedgraph", "label": "bedGraph 连续信号", "exts": [".bedgraph", ".bdg", ".bedgraph.gz"], "kind": "signal"},
            {"id": "wig", "label": "Wiggle (WIG) 连续信号", "exts": [".wig", ".wig.gz"], "kind": "signal"},
            {"id": "genbank", "label": "GenBank (.gb/.gbk)", "exts": [".gb", ".gbk", ".gbff"], "kind": "feature"},
            {"id": "tsv", "label": "自定义 TSV / CSV 注释表", "exts": [".tsv", ".csv"], "kind": "feature"},
        ]
    }


@router.post("/tracks/upload")
async def upload_track_file(
    file: UploadFile = File(...),
    format: str = Form("auto"),
    chrom: str | None = Form(None),
    start: int | None = Form(None),
    end: int | None = Form(None),
    query: str | None = Form(None),
    user=Depends(require_user),
    _csrf=Depends(require_csrf),
):
    """支持直接上传多格式注释文件及 .gz 压缩注释文件（防压缩炸弹，解压上限 25 MB）。"""
    raw_bytes = await file.read(MAX_TEXT_BYTES + 1)
    if len(raw_bytes) > MAX_TEXT_BYTES:
        raise HTTPException(status_code=413, detail="上传文件超过 25 MB 限制")
    filename = file.filename or "track.txt"
    if filename.lower().endswith(".gz") or raw_bytes[:2] == b"\x1f\x8b":
        try:
            with gzip.GzipFile(fileobj=io.BytesIO(raw_bytes)) as gz:
                decompressed = gz.read(MAX_TEXT_BYTES + 1)
        except Exception as exc:
            raise HTTPException(status_code=400, detail=f"gzip 解压失败: {exc}") from exc
        if len(decompressed) > MAX_TEXT_BYTES:
            raise HTTPException(status_code=413, detail="gzip 解压后超过 25 MB 限制")
        text = decompressed.decode("utf-8", errors="replace")
    else:
        text = raw_bytes.decode("utf-8", errors="replace")

    res = parse_genome_track(
        TrackParseRequest(
            text=text,
            format=format,
            filename=filename,
            chrom=chrom,
            start=start,
            end=end,
            query=query,
        )
    )
    res["filename"] = filename
    return res


# ---------------------------------------------------------------------------
# O(1) 随机访问参考基因组 FASTA 索引与区间序列提取（支持 .fa/.fasta/.fna 及 .gz）
# ---------------------------------------------------------------------------

FASTA_CACHE_ROOT = pathlib.Path("/tmp/labspace_fasta_cache")
MAX_EXTRACT_BP = 200_000
_REF_ID_RE = re.compile(r"^[a-f0-9]{32}$")
_COMP_TABLE = str.maketrans("ACGTNacgtnRYKMSWBDHVrykmswbdhv", "TGCANtgcanYRMKSWVHDBYRMKSWVHDB")


def _safe_user_dir(user: dict) -> pathlib.Path:
    raw = str(user.get("username") or user.get("id") or "anon")
    safe = re.sub(r"[^A-Za-z0-9_.-]+", "_", raw)[:48] or "anon"
    d = FASTA_CACHE_ROOT / safe
    d.mkdir(parents=True, exist_ok=True)
    return d


def _reverse_complement(seq: str) -> str:
    return seq.translate(_COMP_TABLE)[::-1]


def _index_and_store_fasta(raw_text: str, user: dict, filename: str) -> dict[str, Any]:
    """将 FASTA 规范化为无折行单行序列存储并构建字节偏移索引，实现 O(1) seek 提取。"""
    ref_id = uuid.uuid4().hex
    user_dir = _safe_user_dir(user)
    fa_path = user_dir / f"{ref_id}.fa"
    idx_path = user_dir / f"{ref_id}.fai.json"

    contigs: dict[str, dict[str, int]] = {}
    order: list[str] = []
    cur_name: str | None = None
    cur_chunks: list[str] = []
    total_bases = 0

    with fa_path.open("wb") as out:
        def _flush():
            nonlocal total_bases
            if cur_name is None:
                return
            seq_str = "".join(cur_chunks).upper()
            seq_bytes = seq_str.encode("ascii", errors="replace")
            offset = out.tell()
            out.write(seq_bytes)
            out.write(b"\n")
            contigs[cur_name] = {"offset": offset, "length": len(seq_bytes)}
            order.append(cur_name)
            total_bases += len(seq_bytes)

        for line in raw_text.splitlines():
            s_line = line.strip()
            if not s_line:
                continue
            if s_line.startswith(">"):
                _flush()
                cur_name = s_line[1:].split()[0] if s_line[1:].strip() else f"contig_{len(order) + 1}"
                cur_chunks = []
            else:
                if cur_name is None:
                    cur_name = "contig_1"
                cur_chunks.append(re.sub(r"\s+", "", s_line))
        _flush()

    if not order:
        fa_path.unlink(missing_ok=True)
        raise HTTPException(status_code=400, detail="未在 FASTA 文件中检测到有效序列条目")

    meta = {"refId": ref_id, "filename": filename, "totalBases": total_bases, "contigs": contigs, "order": order}
    idx_path.write_text(json.dumps(meta, ensure_ascii=False), encoding="utf-8")
    return {
        "refId": ref_id,
        "filename": filename,
        "totalBases": total_bases,
        "contigs": [{"name": name, "length": contigs[name]["length"]} for name in order],
    }


class SequenceExtractRequest(BaseModel):
    ref_id: str
    chrom: str
    start: int = Field(..., ge=1)
    end: int = Field(..., ge=1)
    reverse_complement: bool = False


@router.post("/sequence/upload")
async def upload_reference_fasta(
    file: UploadFile = File(...),
    user=Depends(require_user),
    _csrf=Depends(require_csrf),
):
    """上传参考基因组 FASTA（支持 .fa/.fasta/.fna 及 .gz）并构建 O(1) 字节偏移索引。"""
    raw_bytes = await file.read(MAX_TEXT_BYTES + 1)
    if len(raw_bytes) > MAX_TEXT_BYTES:
        raise HTTPException(status_code=413, detail="参考 FASTA 超过 25 MB 限制")
    filename = file.filename or "reference.fa"
    if filename.lower().endswith(".gz") or raw_bytes[:2] == b"\x1f\x8b":
        try:
            with gzip.GzipFile(fileobj=io.BytesIO(raw_bytes)) as gz:
                decompressed = gz.read(MAX_TEXT_BYTES + 1)
        except Exception as exc:
            raise HTTPException(status_code=400, detail=f"gzip 解压失败: {exc}") from exc
        if len(decompressed) > MAX_TEXT_BYTES:
            raise HTTPException(status_code=413, detail="gzip 解压后超过 25 MB 限制")
        text = decompressed.decode("utf-8", errors="replace")
    else:
        text = raw_bytes.decode("utf-8", errors="replace")

    return _index_and_store_fasta(text, user, filename)


@router.post("/sequence/extract")
def extract_reference_sequence(
    req: SequenceExtractRequest,
    user=Depends(require_user),
    _csrf=Depends(require_csrf),
):
    """按 1-based 闭区间从已索引的参考基因组 FASTA 中 O(1) 提取 DNA 序列及 GC 统计。"""
    if not _REF_ID_RE.match(req.ref_id):
        raise HTTPException(status_code=400, detail="无效的参考基因组 ID")
    user_dir = _safe_user_dir(user)
    fa_path = user_dir / f"{req.ref_id}.fa"
    idx_path = user_dir / f"{req.ref_id}.fai.json"
    if not fa_path.is_file() or not idx_path.is_file():
        raise HTTPException(status_code=404, detail="参考基因组不存在或已过期，请重新上传 FASTA")

    meta = json.loads(idx_path.read_text(encoding="utf-8"))
    contigs = meta.get("contigs", {})
    entry = contigs.get(req.chrom)
    if entry is None:
        # 宽松匹配大小写或 chr 前缀
        low = req.chrom.lower()
        for k, v in contigs.items():
            if k.lower() == low or k.lower().lstrip("chr") == low.lstrip("chr"):
                entry = v
                break
    if entry is None:
        raise HTTPException(status_code=404, detail=f"参考基因组中未找到染色体 {req.chrom}")

    lo = max(1, min(req.start, req.end))
    hi = min(entry["length"], max(req.start, req.end))
    if hi < lo:
        raise HTTPException(status_code=400, detail="提取坐标超出染色体长度范围")
    length = hi - lo + 1
    if length > MAX_EXTRACT_BP:
        raise HTTPException(status_code=400, detail=f"单次提取区间不能超过 {MAX_EXTRACT_BP:,} bp")

    with fa_path.open("rb") as f:
        f.seek(entry["offset"] + (lo - 1))
        seq = f.read(length).decode("ascii", errors="replace")

    strand = "-" if req.reverse_complement else "+"
    if req.reverse_complement:
        seq = _reverse_complement(seq)

    gc = sum(1 for ch in seq if ch in ("G", "C"))
    nc = sum(1 for ch in seq if ch == "N")
    at = sum(1 for ch in seq if ch in ("A", "T"))
    denom = max(1, len(seq))
    header = f">{req.chrom}:{lo}-{hi}({strand}) length={len(seq)}"
    wrapped = "\n".join(seq[i : i + 60] for i in range(0, len(seq), 60))
    return {
        "chrom": req.chrom,
        "start": lo,
        "end": hi,
        "strand": strand,
        "length": len(seq),
        "gcPercent": round(gc * 100.0 / denom, 2),
        "atPercent": round(at * 100.0 / denom, 2),
        "nCount": nc,
        "fastaHeader": header,
        "sequence": seq,
        "fastaText": f"{header}\n{wrapped}\n",
    }
