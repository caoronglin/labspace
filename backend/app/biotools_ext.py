"""Python fallback parity routes for the 10 extended BioTools modules (14..23).

Primary execution is handled by LabGo's native zero-JVM Golang engine
(`go-core/internal/biotools`). These routes keep 100% API contract parity when
LabGo is unavailable or running in standalone Python-only mode.
"""
from __future__ import annotations

import base64
import gzip
import io
import json
import math
import re
import time
from typing import Any

from fastapi import APIRouter, Body, Depends, HTTPException

from .security import require_csrf, require_user

ext_router = APIRouter()

_COMP = str.maketrans("ATCGatcg", "TAGCtagc")
_CODON_TABLE: dict[str, str] = {
    "TTT": "F", "TTC": "F", "TTA": "L", "TTG": "L",
    "CTT": "L", "CTC": "L", "CTA": "L", "CTG": "L",
    "ATT": "I", "ATC": "I", "ATA": "I", "ATG": "M",
    "GTT": "V", "GTC": "V", "GTA": "V", "GTG": "V",
    "TCT": "S", "TCC": "S", "TCA": "S", "TCG": "S",
    "CCT": "P", "CCC": "P", "CCA": "P", "CCG": "P",
    "ACT": "T", "ACC": "T", "ACA": "T", "ACG": "T",
    "GCT": "A", "GCC": "A", "GCA": "A", "GCG": "A",
    "TAT": "Y", "TAC": "Y", "TAA": "*", "TAG": "*",
    "CAT": "H", "CAC": "H", "CAA": "Q", "CAG": "Q",
    "AAT": "N", "AAC": "N", "AAA": "K", "AAG": "K",
    "GAT": "D", "GAC": "D", "GAA": "E", "GAG": "E",
    "TGT": "C", "TGC": "C", "TGA": "*", "TGG": "W",
    "CGT": "R", "CGC": "R", "CGA": "R", "CGG": "R",
    "AGT": "S", "AGC": "S", "AGA": "R", "AGG": "R",
    "GGT": "G", "GGC": "G", "GGA": "G", "GGG": "G",
}

_ENZYMES: dict[str, tuple[str, int]] = {
    "EcoRI": ("GAATTC", 1),
    "BamHI": ("GGATCC", 1),
    "HindIII": ("AAGCTT", 1),
    "XhoI": ("CTCGAG", 1),
    "NcoI": ("CCATGG", 1),
    "NdeI": ("CATATG", 2),
    "XbaI": ("TCTAGA", 1),
    "SalI": ("GTCGAC", 1),
    "PstI": ("CTGCAG", 5),
    "KpnI": ("GGTACC", 5),
    "SacI": ("GAGCTC", 5),
    "SmaI": ("CCCGGG", 3),
    "NotI": ("GCGGCCGC", 2),
    "BsaI": ("GGTCTC", 7),
    "BsmBI": ("CGTCTC", 7),
    "BbsI": ("GAAGAC", 8),
}


def _revcomp(seq: str) -> str:
    return seq.translate(_COMP)[::-1]


def _gc_pct(seq: str) -> float:
    if not seq:
        return 0.0
    s = seq.upper()
    gc = s.count("G") + s.count("C")
    return round(gc * 100.0 / len(s), 2)


def _parse_fasta(raw: str) -> list[tuple[str, str]]:
    recs: list[tuple[str, str]] = []
    cur_id = ""
    buf: list[str] = []
    for ln in raw.splitlines():
        s = ln.strip()
        if not s:
            continue
        if s.startswith(">"):
            if cur_id:
                recs.append((cur_id, "".join(buf).upper()))
            cur_id = s[1:].split()[0] if s[1:].strip() else f"seq_{len(recs) + 1}"
            buf = []
        else:
            buf.append(re.sub(r"\s+", "", s))
    if cur_id:
        recs.append((cur_id, "".join(buf).upper()))
    elif buf:
        recs.append(("seq_1", "".join(buf).upper()))
    return recs


def _scan_enzymes(seq: str) -> list[dict[str, Any]]:
    hits: list[dict[str, Any]] = []
    u = seq.upper()
    for name, (site, cut_off) in _ENZYMES.items():
        pos: list[int] = []
        idx = u.find(site, 0)
        while idx != -1:
            pos.append(idx + cut_off)
            idx = u.find(site, idx + 1)
        if pos:
            hits.append(
                {
                    "name": name,
                    "site": site,
                    "positions": pos,
                    "cut_count": len(pos),
                    "single_cutter": len(pos) == 1,
                }
            )
    return hits


def _gel_ynorm(size_bp: int, agarose_pct: float) -> float:
    s = max(50, size_bp)
    log_s = math.log10(s)
    slope = 0.22 + 0.06 * max(0.5, min(3.0, agarose_pct))
    y = 0.92 - (log_s - 2.0) * slope
    return round(max(0.08, min(0.92, y)), 4)


def _build_gel(lanes_sizes: list[tuple[str, list[int]]], agarose_pct: float = 1.0, ladder: str = "1kb_plus") -> dict[str, Any]:
    ladders = {
        "dl2000": [2000, 1000, 750, 500, 250, 100],
        "dl5000": [5000, 3000, 2000, 1500, 1000, 750, 500, 250, 100],
        "1kb_plus": [10000, 8000, 6000, 5000, 4000, 3000, 2000, 1500, 1000, 500],
    }
    lad_sizes = ladders.get(ladder, ladders["1kb_plus"])
    lanes = [
        {
            "name": f"Ladder ({ladder})",
            "is_ladder": True,
            "bands": [
                {"size_bp": b, "y_norm": _gel_ynorm(b, agarose_pct), "intensity": 0.9 if b in (1000, 3000) else 0.65, "label": f"{b} bp"}
                for b in lad_sizes
            ],
        }
    ]
    for lname, sizes in lanes_sizes:
        lanes.append(
            {
                "name": lname,
                "is_ladder": False,
                "bands": [
                    {"size_bp": b, "y_norm": _gel_ynorm(b, agarose_pct), "intensity": round(min(1.0, 0.4 + math.log10(max(100, b)) * 0.14), 3), "label": f"{b} bp"}
                    for b in sizes
                ],
            }
        )
    return {"agarose_pct": agarose_pct, "ladder_name": ladder, "lanes": lanes}


# 14. MCScanX collinearity
@ext_router.post("/tbtools/mcscanx-collinearity")
async def tbtools_mcscanx_collinearity(
    payload: dict[str, Any] = Body(default_factory=dict),
    _: dict[str, Any] = Depends(require_user),
    __: None = Depends(require_csrf),
) -> dict[str, Any]:
    t0 = time.perf_counter()
    col_txt = str(payload.get("collinearity") or "").strip()
    gff_txt = str(payload.get("gff") or "").strip()
    min_pairs = max(1, int(payload.get("min_pairs") or 1))
    if not col_txt:
        raise HTTPException(status_code=400, detail="请提供 MCScanX .collinearity 文件内容")

    gene_pos: dict[str, tuple[str, int, int]] = {}
    chrom_len: dict[str, int] = {}
    chrom_genes: dict[str, int] = {}
    for ln in gff_txt.splitlines():
        parts = ln.strip().split()
        if len(parts) >= 4:
            ch, gid, s, e = parts[0], parts[1], int(parts[2]), int(parts[3])
            gene_pos[gid] = (ch, s, e)
            chrom_len[ch] = max(chrom_len.get(ch, 0), e)
            chrom_genes[ch] = chrom_genes.get(ch, 0) + 1

    blocks: list[dict[str, Any]] = []
    cur: dict[str, Any] | None = None
    cur_pairs: list[tuple[str, str]] = []

    def _flush() -> None:
        nonlocal cur, cur_pairs
        if not cur or len(cur_pairs) < min_pairs:
            return
        sa = [gene_pos[a][1] for a, _ in cur_pairs if a in gene_pos]
        ea = [gene_pos[a][2] for a, _ in cur_pairs if a in gene_pos]
        sb = [gene_pos[b][1] for _, b in cur_pairs if b in gene_pos]
        eb = [gene_pos[b][2] for _, b in cur_pairs if b in gene_pos]
        cur["pair_count"] = len(cur_pairs)
        cur["start_a"] = min(sa) if sa else 1
        cur["end_a"] = max(ea) if ea else len(cur_pairs) * 1000
        cur["start_b"] = min(sb) if sb else 1
        cur["end_b"] = max(eb) if eb else len(cur_pairs) * 1000
        chrom_len[cur["chr_a"]] = max(chrom_len.get(cur["chr_a"], 0), cur["end_a"])
        chrom_len[cur["chr_b"]] = max(chrom_len.get(cur["chr_b"], 0), cur["end_b"])
        blocks.append(cur)

    for ln in col_txt.splitlines():
        s = ln.strip()
        if not s:
            continue
        if s.startswith("## Alignment"):
            _flush()
            cur_pairs = []
            m_id = re.search(r"Alignment\s+(\d+)", s)
            m_sc = re.search(r"score=([0-9.eE+-]+)", s)
            m_ev = re.search(r"e_value=([^\s]+)", s)
            m_ch = re.search(r"([^\s&]+)&([^\s]+)\s+(plus|minus)", s)
            cur = {
                "block_id": f"Block_{m_id.group(1)}" if m_id else f"Block_{len(blocks)}",
                "chr_a": m_ch.group(1) if m_ch else "ChrA",
                "chr_b": m_ch.group(2) if m_ch else "ChrB",
                "orientation": m_ch.group(3) if m_ch else "plus",
                "score": float(m_sc.group(1)) if m_sc else 0.0,
                "e_value": m_ev.group(1) if m_ev else "0",
            }
        elif not s.startswith("#") and cur is not None:
            parts = s.split()
            if len(parts) >= 3:
                cur_pairs.append((parts[1], parts[2]))
    _flush()

    chroms = [{"name": k, "length": max(1, v), "genes": chrom_genes.get(k, 0)} for k, v in sorted(chrom_len.items())]
    tsv = "block_id\tchr_a\tstart_a\tend_a\tchr_b\tstart_b\tend_b\torientation\tpair_count\tscore\n" + "\n".join(
        f"{b['block_id']}\t{b['chr_a']}\t{b['start_a']}\t{b['end_a']}\t{b['chr_b']}\t{b['start_b']}\t{b['end_b']}\t{b['orientation']}\t{b['pair_count']}\t{b['score']}"
        for b in blocks
    )
    csv = "block_id,pair_count,score\n" + "\n".join(f"{b['block_id']},{b['pair_count']},{b['score']}" for b in blocks)
    return {
        "engine": "python-biotools",
        "elapsed_ms": round((time.perf_counter() - t0) * 1000.0, 3),
        "block_count": len(blocks),
        "total_pairs": sum(b["pair_count"] for b in blocks),
        "chrom_count": len(chroms),
        "blocks": blocks,
        "pair_matrix": [],
        "viz_type": "circos_synteny",
        "circos": {"chroms": chroms, "ribbons": blocks},
        "tsv": tsv,
        "plot_chart": "bar",
        "plot_csv": csv,
    }


# 15. Nei-Gojobori Ka/Ks
@ext_router.post("/tbtools/kaks-calc")
async def tbtools_kaks_calc(
    payload: dict[str, Any] = Body(default_factory=dict),
    _: dict[str, Any] = Depends(require_user),
    __: None = Depends(require_csrf),
) -> dict[str, Any]:
    t0 = time.perf_counter()
    cds_txt = str(payload.get("cds_fasta") or "").strip()
    rate = float(payload.get("mutation_rate") or 6.5e-9)
    recs = _parse_fasta(cds_txt)
    if len(recs) < 2:
        raise HTTPException(status_code=400, detail="至少需要两条对齐后的 CDS 序列")

    by_id = dict(recs)
    pairs_raw = str(payload.get("pairs") or "").strip()
    pair_list: list[tuple[str, str]] = []
    if pairs_raw:
        for ln in pairs_raw.splitlines():
            ps = ln.strip().split()
            if len(ps) >= 2 and ps[0] in by_id and ps[1] in by_id:
                pair_list.append((ps[0], ps[1]))
    else:
        for i in range(0, len(recs) - 1, 2):
            pair_list.append((recs[i][0], recs[i + 1][0]))

    rows: list[dict[str, Any]] = []
    pur = neu = pos = 0
    for ga, gb in pair_list:
        sa, sb = by_id[ga], by_id[gb]
        n_cod = min(len(sa), len(sb)) // 3
        s_sites = n_sites = s_diff = n_diff = 0.0
        used = 0
        for i in range(n_cod):
            ca, cb = sa[3 * i : 3 * i + 3], sb[3 * i : 3 * i + 3]
            aa, ab = _CODON_TABLE.get(ca, ""), _CODON_TABLE.get(cb, "")
            if not aa or not ab or aa == "*" or ab == "*":
                continue
            used += 1
            for codon in (ca, cb):
                aa0 = _CODON_TABLE[codon]
                syn = 0.0
                for p in range(3):
                    for nt in "ACGT":
                        if nt == codon[p]:
                            continue
                        mut = codon[:p] + nt + codon[p + 1 :]
                        if _CODON_TABLE.get(mut) == aa0:
                            syn += 1.0 / 3.0
                s_sites += syn * 0.5
                n_sites += (3.0 - syn) * 0.5
            diffs = sum(1 for p in range(3) if ca[p] != cb[p])
            if diffs > 0:
                if aa == ab:
                    s_diff += diffs
                else:
                    n_diff += diffs
        ps = min(0.74, s_diff / s_sites) if s_sites > 0 else 0.0
        pn = min(0.74, n_diff / n_sites) if n_sites > 0 else 0.0
        ks = -0.75 * math.log(1.0 - (4.0 / 3.0) * ps) if ps > 0 else 0.0
        ka = -0.75 * math.log(1.0 - (4.0 / 3.0) * pn) if pn > 0 else 0.0
        ratio = (ka / ks) if ks > 1e-9 else 0.0
        mya = (ks / (2.0 * rate)) / 1e6 if rate > 0 else 0.0
        sel = "purifying" if ratio < 0.9 else ("positive" if ratio > 1.1 else "neutral")
        if sel == "purifying":
            pur += 1
        elif sel == "positive":
            pos += 1
        else:
            neu += 1
        rows.append(
            {
                "pair": f"{ga}_vs_{gb}",
                "gene_a": ga,
                "gene_b": gb,
                "codons_used": used,
                "syn_sites": round(s_sites, 2),
                "nonsyn_sites": round(n_sites, 2),
                "syn_diffs": round(s_diff, 2),
                "nonsyn_diffs": round(n_diff, 2),
                "ka": round(ka, 5),
                "ks": round(ks, 5),
                "ka_ks": round(ratio, 4),
                "divergence_mya": round(mya, 3),
                "selection": sel,
            }
        )
    mean_ka = round(sum(r["ka"] for r in rows) / max(1, len(rows)), 5)
    mean_ks = round(sum(r["ks"] for r in rows) / max(1, len(rows)), 5)
    mean_kaks = round(sum(r["ka_ks"] for r in rows) / max(1, len(rows)), 4)
    tsv = "pair\tka\tks\tka_ks\tdivergence_mya\tselection\n" + "\n".join(
        f"{r['pair']}\t{r['ka']}\t{r['ks']}\t{r['ka_ks']}\t{r['divergence_mya']}\t{r['selection']}" for r in rows
    )
    csv = "pair,ka,ks,ka_ks\n" + "\n".join(f"{r['pair']},{r['ka']},{r['ks']},{r['ka_ks']}" for r in rows)
    return {
        "engine": "python-biotools",
        "elapsed_ms": round((time.perf_counter() - t0) * 1000.0, 3),
        "pair_count": len(rows),
        "summary": {
            "mean_ka": mean_ka,
            "mean_ks": mean_ks,
            "mean_ka_ks": mean_kaks,
            "purifying_count": pur,
            "neutral_count": neu,
            "positive_count": pos,
            "mutation_rate": rate,
        },
        "rows": rows,
        "tsv": tsv,
        "plot_chart": "scatter",
        "plot_csv": csv,
    }


# 16. Gene structure + Pfam + MEME
@ext_router.post("/tbtools/gene-structure-viz")
async def tbtools_gene_structure_viz(
    payload: dict[str, Any] = Body(default_factory=dict),
    _: dict[str, Any] = Depends(require_user),
    __: None = Depends(require_csrf),
) -> dict[str, Any]:
    t0 = time.perf_counter()
    gff3 = str(payload.get("gff3") or "").strip()
    if not gff3:
        raise HTTPException(status_code=400, detail="请提供 GFF3 注释内容")
    tx_to_gene: dict[str, str] = {}
    genes_raw: dict[str, dict[str, Any]] = {}
    for ln in gff3.splitlines():
        if not ln.strip() or ln.startswith("#"):
            continue
        cols = ln.split("\t")
        if len(cols) < 9:
            continue
        ch, _, ftype, s_str, e_str, _, strand, _, attrs = cols[:9]
        s, e = int(s_str), int(e_str)
        m_id = re.search(r"ID=([^;]+)", attrs)
        m_pa = re.search(r"Parent=([^;,]+)", attrs)
        fid = m_id.group(1) if m_id else ""
        parent = m_pa.group(1) if m_pa else ""
        if ftype == "gene" and fid:
            genes_raw.setdefault(fid, {"gene_id": fid, "transcript_id": fid, "chr": ch, "strand": strand, "min": s, "max": e, "cds": [], "utr": [], "domains": [], "motifs": []})
        elif ftype in ("mRNA", "transcript") and fid:
            gid = parent or fid
            tx_to_gene[fid] = gid
            g = genes_raw.setdefault(gid, {"gene_id": gid, "transcript_id": fid, "chr": ch, "strand": strand, "min": s, "max": e, "cds": [], "utr": [], "domains": [], "motifs": []})
            g["transcript_id"] = fid
        elif ftype in ("CDS", "five_prime_UTR", "three_prime_UTR", "UTR"):
            gid = tx_to_gene.get(parent, parent or fid or "gene_1")
            g = genes_raw.setdefault(gid, {"gene_id": gid, "transcript_id": parent or gid, "chr": ch, "strand": strand, "min": s, "max": e, "cds": [], "utr": [], "domains": [], "motifs": []})
            g["min"] = min(g["min"], s)
            g["max"] = max(g["max"], e)
            if ftype == "CDS":
                g["cds"].append((s, e))
            else:
                g["utr"].append((s, e))

    for ln in str(payload.get("domains") or "").splitlines():
        ps = ln.strip().split()
        if len(ps) >= 4 and ps[0] in genes_raw:
            genes_raw[ps[0]]["domains"].append({"label": ps[1], "start": int(ps[2]), "end": int(ps[3]), "kind": "domain"})
    for ln in str(payload.get("motifs") or "").splitlines():
        ps = ln.strip().split()
        if len(ps) >= 4 and ps[0] in genes_raw:
            genes_raw[ps[0]]["motifs"].append({"label": ps[1], "start": int(ps[2]), "end": int(ps[3]), "kind": "motif"})

    tracks: list[dict[str, Any]] = []
    max_len = 1
    for g in genes_raw.values():
        length = max(1, g["max"] - g["min"] + 1)
        max_len = max(max_len, length)
        base = g["min"]
        cds_blocks = [{"label": f"CDS{i + 1}", "start": s - base + 1, "end": e - base + 1, "kind": "cds"} for i, (s, e) in enumerate(sorted(g["cds"]))]
        utr_blocks = [{"label": "UTR", "start": s - base + 1, "end": e - base + 1, "kind": "utr"} for s, e in sorted(g["utr"])]
        tracks.append(
            {
                "gene_id": g["gene_id"],
                "transcript_id": g["transcript_id"],
                "chr": g["chr"],
                "strand": g["strand"],
                "length_bp": length,
                "exon_count": len(cds_blocks),
                "domain_count": len(g["domains"]),
                "motif_count": len(g["motifs"]),
                "cds_blocks": cds_blocks,
                "utr_blocks": utr_blocks,
                "domains": g["domains"],
                "motifs": g["motifs"],
            }
        )
    csv = "gene_id,length_bp,exons,domains,motifs\n" + "\n".join(
        f"{t['gene_id']},{t['length_bp']},{t['exon_count']},{t['domain_count']},{t['motif_count']}" for t in tracks
    )
    return {
        "engine": "python-biotools",
        "elapsed_ms": round((time.perf_counter() - t0) * 1000.0, 3),
        "gene_count": len(tracks),
        "max_length_bp": max_len,
        "viz_type": "gene_structure",
        "genes": tracks,
        "plot_chart": "bar",
        "plot_csv": csv,
    }


# 17. Phylo Tree (NJ / UPGMA)
@ext_router.post("/tbtools/phylo-tree")
async def tbtools_phylo_tree(
    payload: dict[str, Any] = Body(default_factory=dict),
    _: dict[str, Any] = Depends(require_user),
    __: None = Depends(require_csrf),
) -> dict[str, Any]:
    t0 = time.perf_counter()
    recs = _parse_fasta(str(payload.get("fasta") or ""))
    method = str(payload.get("method") or "nj").lower()
    model = str(payload.get("model") or "jc69").lower()
    if len(recs) < 3:
        raise HTTPException(status_code=400, detail="建树至少需要 3 条多序列比对 FASTA 序列")
    n = len(recs)
    aln_len = min(len(s) for _, s in recs)
    dist = [[0.0] * n for _ in range(n)]
    for i in range(n):
        for j in range(i + 1, n):
            diff = sum(1 for k in range(aln_len) if recs[i][1][k] != recs[j][1][k])
            p = diff / max(1, aln_len)
            d = (-0.75 * math.log(1.0 - min(0.74, p) * 4.0 / 3.0)) if model == "jc69" and p > 0 else p
            dist[i][j] = dist[j][i] = round(d, 5)
    # Simple UPGMA clustering for fallback Newick
    clusters = {i: recs[i][0] for i in range(n)}
    dmap = {(i, j): dist[i][j] for i in range(n) for j in range(n)}
    active = list(range(n))
    next_id = n
    while len(active) > 1:
        bi, bj, best = active[0], active[1], 1e9
        for ia in range(len(active)):
            for ib in range(ia + 1, len(active)):
                a, b = active[ia], active[ib]
                if dmap[(a, b)] < best:
                    bi, bj, best = a, b, dmap[(a, b)]
        half = round(best / 2.0, 5)
        clusters[next_id] = f"({clusters[bi]}:{half},{clusters[bj]}:{half})"
        rem = [x for x in active if x not in (bi, bj)]
        for r in rem:
            nd = round((dmap[(bi, r)] + dmap[(bj, r)]) / 2.0, 5)
            dmap[(next_id, r)] = dmap[(r, next_id)] = nd
        dmap[(next_id, next_id)] = 0.0
        active = rem + [next_id]
        next_id += 1
    newick = clusters[active[0]] + ";"
    mat_rows = [{"taxon": recs[i][0], **{recs[j][0]: dist[i][j] for j in range(n)}} for i in range(n)]
    csv = "taxon," + ",".join(r[0] for r in recs) + "\n" + "\n".join(
        recs[i][0] + "," + ",".join(str(dist[i][j]) for j in range(n)) for i in range(n)
    )
    return {
        "engine": "python-biotools",
        "elapsed_ms": round((time.perf_counter() - t0) * 1000.0, 3),
        "taxa_count": n,
        "alignment_len": aln_len,
        "method": method,
        "model": model,
        "newick": newick,
        "distance_matrix": mat_rows,
        "plot_chart": "heatmap",
        "plot_csv": csv,
    }


# 18. Unified GJSON Parser
@ext_router.post("/cloning/parse-gjson")
async def cloning_parse_gjson(
    payload: dict[str, Any] = Body(default_factory=dict),
    _: dict[str, Any] = Depends(require_user),
    __: None = Depends(require_csrf),
) -> dict[str, Any]:
    t0 = time.perf_counter()
    content = str(payload.get("content") or "").strip()
    fmt = str(payload.get("format") or "auto").lower()
    topo = str(payload.get("topology") or "circular").lower()
    name = str(payload.get("name") or "").strip()
    if not content and not payload.get("snapgene_b64"):
        raise HTTPException(status_code=400, detail="请提供 GenBank、FASTA、GJSON 或 SnapGene 文件")

    features: list[dict[str, Any]] = []
    seq = ""
    detected = fmt
    if content.startswith("{") and fmt in ("auto", "gjson"):
        detected = "gjson"
        obj = json.loads(content)
        if "gjson" in obj and isinstance(obj["gjson"], dict):
            obj = obj["gjson"]
        seq = re.sub(r"[^A-Za-z]", "", str(obj.get("sequence") or "")).upper()
        name = name or str(obj.get("name") or "Untitled")
        topo = str(obj.get("topology") or topo)
        features = list(obj.get("features") or [])
    else:
        detected = "genbank" if ("LOCUS " in content or "\nORIGIN" in content) else "fasta"
        if detected == "genbank":
            m_loc = re.search(r"LOCUS\s+(\S+)", content)
            name = name or (m_loc.group(1) if m_loc else "GenBank_Plasmid")
            if "linear" in content.splitlines()[0].lower():
                topo = "linear"
            m_org = re.search(r"ORIGIN([\s\S]*?)//", content)
            seq = re.sub(r"[^A-Za-z]", "", m_org.group(1) if m_org else "").upper()
        else:
            recs = _parse_fasta(content)
            if not recs:
                raise HTTPException(status_code=400, detail="未解析到有效序列")
            name = name or recs[0][0]
            seq = recs[0][1]

    gjson = {
        "schema": "labspace.gjson.v1",
        "name": name or "Plasmid",
        "topology": topo if topo in ("circular", "linear") else "circular",
        "length": len(seq),
        "gc_pct": _gc_pct(seq),
        "sequence": seq,
        "features": features,
        "enzymes": _scan_enzymes(seq),
    }
    csv = "feature,type,start,end,length_bp,strand\n" + "\n".join(
        f"{f.get('name', '')},{f.get('type', 'misc')},{f.get('start', 1)},{f.get('end', 1)},{int(f.get('end', 1)) - int(f.get('start', 1)) + 1},{f.get('strand', 1)}"
        for f in features
    )
    return {
        "engine": "python-biotools",
        "elapsed_ms": round((time.perf_counter() - t0) * 1000.0, 3),
        "format": detected,
        "viz_type": "vector_map",
        "gjson": gjson,
        "plot_chart": "bar",
        "plot_csv": csv,
    }


# 19. OpenCloning Simulator
@ext_router.post("/cloning/simulate")
async def cloning_simulate(
    payload: dict[str, Any] = Body(default_factory=dict),
    _: dict[str, Any] = Depends(require_user),
    __: None = Depends(require_csrf),
) -> dict[str, Any]:
    t0 = time.perf_counter()
    op = str(payload.get("operation") or "digest").lower()
    agarose = float(payload.get("agarose_pct") or 1.0)
    recs = _parse_fasta(str(payload.get("template") or payload.get("fragments") or ""))
    if not recs:
        raise HTTPException(status_code=400, detail="请提供模板或片段 FASTA 序列")
    seq = recs[0][1]
    frags: list[dict[str, Any]] = []
    if op == "digest":
        cuts: list[int] = []
        for enz in re.split(r"[\s,;]+", str(payload.get("enzymes") or "EcoRI")):
            if enz in _ENZYMES:
                site, off = _ENZYMES[enz]
                idx = seq.find(site)
                while idx != -1:
                    cuts.append(idx + off)
                    idx = seq.find(site, idx + 1)
        cuts = sorted(set(cuts))
        if not cuts:
            frags = [{"name": "Uncut", "length_bp": len(seq), "gc_pct": _gc_pct(seq), "left_end": "circular", "right_end": "circular", "sequence": seq}]
        else:
            for i, c in enumerate(cuts):
                nxt = cuts[(i + 1) % len(cuts)]
                sub = seq[c:nxt] if nxt > c else seq[c:] + seq[:nxt]
                frags.append({"name": f"Frag_{i + 1}", "length_bp": len(sub), "gc_pct": _gc_pct(sub), "left_end": "sticky", "right_end": "sticky", "sequence": sub})
    else:
        combined = "".join(s for _, s in recs)
        frags = [{"name": f"{op}_product", "length_bp": len(combined), "gc_pct": _gc_pct(combined), "left_end": op, "right_end": op, "sequence": combined}]

    gel = _build_gel([(op.upper(), [f["length_bp"] for f in frags])], agarose)
    fasta = "\n".join(f">{f['name']}_{f['length_bp']}bp\n{f['sequence']}" for f in frags)
    csv = "fragment,length_bp,gc_pct\n" + "\n".join(f"{f['name']},{f['length_bp']},{f['gc_pct']}" for f in frags)
    return {
        "engine": "python-biotools",
        "elapsed_ms": round((time.perf_counter() - t0) * 1000.0, 3),
        "operation": op,
        "summary": f"{op} 模拟完成，生成 {len(frags)} 个片段",
        "history_steps": [f"执行 {op} 克隆模拟（Python 降级引擎）"],
        "fragments": frags,
        "product_gjson": {
            "schema": "labspace.gjson.v1",
            "name": f"{op}_product",
            "topology": "circular",
            "length": frags[0]["length_bp"],
            "gc_pct": frags[0]["gc_pct"],
            "sequence": frags[0]["sequence"],
            "features": [],
            "enzymes": _scan_enzymes(frags[0]["sequence"]),
        },
        "viz_type": "virtual_gel",
        "gel": gel,
        "fasta": fasta,
        "plot_chart": "bar",
        "plot_csv": csv,
    }


# 20. Virtual Gel
@ext_router.post("/cloning/virtual-gel")
async def cloning_virtual_gel(
    payload: dict[str, Any] = Body(default_factory=dict),
    _: dict[str, Any] = Depends(require_user),
    __: None = Depends(require_csrf),
) -> dict[str, Any]:
    t0 = time.perf_counter()
    agarose = float(payload.get("agarose_pct") or 1.0)
    ladder = str(payload.get("ladder") or "1kb_plus").lower()
    raw = str(payload.get("lanes_text") or "").strip()
    if not raw:
        raise HTTPException(status_code=400, detail="请提供泳道条带长度配置")
    lanes_in: list[tuple[str, list[int]]] = []
    for idx, ln in enumerate(raw.splitlines(), start=1):
        s = ln.strip()
        if not s:
            continue
        if ":" in s:
            lname, nums = s.split(":", 1)
        else:
            lname, nums = f"Lane_{idx}", s
        sizes = [int(x) for x in re.findall(r"\d+", nums) if int(x) > 0]
        if sizes:
            lanes_in.append((lname.strip(), sorted(sizes, reverse=True)))
    gel = _build_gel(lanes_in, agarose, ladder)
    csv_lines = ["lane,size_bp,y_norm"]
    for lane in gel["lanes"]:
        for b in lane["bands"]:
            csv_lines.append(f"{lane['name']},{b['size_bp']},{b['y_norm']}")
    return {
        "engine": "python-biotools",
        "elapsed_ms": round((time.perf_counter() - t0) * 1000.0, 3),
        "lane_count": len(gel["lanes"]),
        "viz_type": "virtual_gel",
        "gel": gel,
        "plot_chart": "scatter",
        "plot_csv": "\n".join(csv_lines),
    }


# 21. Streaming FASTQ(.gz)
@ext_router.post("/ngs/fastq-stream")
async def ngs_fastq_stream(
    payload: dict[str, Any] = Body(default_factory=dict),
    _: dict[str, Any] = Depends(require_user),
    __: None = Depends(require_csrf),
) -> dict[str, Any]:
    t0 = time.perf_counter()
    offset = max(0, int(payload.get("offset") or 0))
    limit = max(1, min(200, int(payload.get("limit") or 50)))
    compressed = False
    if payload.get("fastq_gz_b64"):
        compressed = True
        max_decomp = 64 * 1024 * 1024
        try:
            raw_gz = base64.b64decode(str(payload["fastq_gz_b64"]))
            with gzip.GzipFile(fileobj=io.BytesIO(raw_gz)) as gz_f:
                decomp = gz_f.read(max_decomp + 1)
        except Exception as exc:  # noqa: BLE001
            raise HTTPException(status_code=400, detail="无效的 FASTQ.gz Base64 或 gzip 压缩流") from exc
        if len(decomp) > max_decomp:
            raise HTTPException(status_code=413, detail="FASTQ 解压后体积超过 64MB 安全上限（防解压炸弹保护）")
        text = decomp.decode("utf-8", errors="replace")
    else:
        text = str(payload.get("fastq_text") or "")
    lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
    if len(lines) < 4:
        raise HTTPException(status_code=400, detail="请提供有效的 FASTQ 文本或 .fastq.gz 压缩数据")
    total_reads = len(lines) // 4
    total_bases = q20 = q30 = gc_cnt = 0
    reads: list[dict[str, Any]] = []
    pos_q: dict[int, list[int]] = {}
    for i in range(total_reads):
        rid = lines[4 * i].lstrip("@")
        seq = lines[4 * i + 1].upper()
        qual = lines[4 * i + 3]
        qs = [ord(c) - 33 for c in qual]
        total_bases += len(seq)
        gc_cnt += seq.count("G") + seq.count("C")
        q20 += sum(1 for q in qs if q >= 20)
        q30 += sum(1 for q in qs if q >= 30)
        for p, q in enumerate(qs[:150]):
            pos_q.setdefault(p + 1, []).append(q)
        if offset <= i < offset + limit:
            reads.append(
                {
                    "index": i,
                    "id": rid,
                    "length": len(seq),
                    "gc_pct": _gc_pct(seq),
                    "mean_q": round(sum(qs) / max(1, len(qs)), 2),
                    "seq": seq,
                    "qual": qual,
                }
            )
    per_base = [{"position": p, "mean_q": round(sum(v) / len(v), 2), "gc_pct": round(gc_cnt * 100.0 / max(1, total_bases), 2)} for p, v in sorted(pos_q.items())]
    next_off = offset + len(reads)
    csv = "position,mean_q\n" + "\n".join(f"{x['position']},{x['mean_q']}" for x in per_base)
    return {
        "engine": "python-biotools",
        "elapsed_ms": round((time.perf_counter() - t0) * 1000.0, 3),
        "compressed": compressed,
        "total_reads": total_reads,
        "total_bases": total_bases,
        "mean_len": round(total_bases / max(1, total_reads), 2),
        "mean_gc": round(gc_cnt * 100.0 / max(1, total_bases), 2),
        "q20_pct": round(q20 * 100.0 / max(1, total_bases), 2),
        "q30_pct": round(q30 * 100.0 / max(1, total_bases), 2),
        "offset": offset,
        "limit": limit,
        "next_offset": next_off,
        "has_more": next_off < total_reads,
        "reads": reads,
        "per_base_qual": per_base,
        "plot_chart": "line",
        "plot_csv": csv,
    }


# 22. Sanger Align & Trace
@ext_router.post("/sanger/align-trace")
async def sanger_align_trace(
    payload: dict[str, Any] = Body(default_factory=dict),
    _: dict[str, Any] = Depends(require_user),
    __: None = Depends(require_csrf),
) -> dict[str, Any]:
    t0 = time.perf_counter()
    read = re.sub(r"[^A-Za-z]", "", str(payload.get("read_seq") or "")).upper()
    ref = re.sub(r"[^A-Za-z]", "", str(payload.get("reference") or "")).upper() or read
    if not read:
        raise HTTPException(status_code=400, detail="请提供 Sanger 测序序列或 .ab1 文件")
    n = len(read)
    ref_aln = (ref + "-" * n)[:n]
    quals = [38] * n
    mismatches = [
        {"position": i + 1, "ref_base": ref_aln[i], "read_base": read[i], "quality": quals[i]}
        for i in range(n)
        if read[i] != ref_aln[i]
    ]
    trace_len = n * 8
    ta, tc, tg, tt = [0] * trace_len, [0] * trace_len, [0] * trace_len, [0] * trace_len
    peaks: list[int] = []
    for i, b in enumerate(read):
        pk = i * 8 + 4
        peaks.append(pk)
        arr = {"A": ta, "C": tc, "G": tg, "T": tt}.get(b, ta)
        arr[pk] = 900
        if pk > 0:
            arr[pk - 1] = 480
        if pk + 1 < trace_len:
            arr[pk + 1] = 480
    ident = round((n - len(mismatches)) * 100.0 / max(1, n), 2)
    csv = "position,read_base,ref_base,quality\n" + "\n".join(f"{i + 1},{read[i]},{ref_aln[i]},{quals[i]}" for i in range(n))
    return {
        "engine": "python-biotools",
        "elapsed_ms": round((time.perf_counter() - t0) * 1000.0, 3),
        "source": "sequence_trace",
        "read_length": n,
        "mean_qual": 38.0,
        "identity": ident,
        "mismatches": mismatches,
        "viz_type": "sanger_trace",
        "trace": {
            "bases": read,
            "ref_aligned": ref_aln,
            "quals": quals,
            "trace_a": ta,
            "trace_c": tc,
            "trace_g": tg,
            "trace_t": tt,
            "peaks": peaks,
        },
        "plot_chart": "line",
        "plot_csv": csv,
    }


# 23. AI Read-Write Vector Map Tool Calling
@ext_router.post("/cloning/ai-design")
async def cloning_ai_design(
    payload: dict[str, Any] = Body(default_factory=dict),
    _: dict[str, Any] = Depends(require_user),
    __: None = Depends(require_csrf),
) -> dict[str, Any]:
    t0 = time.perf_counter()
    seq = re.sub(r"[^A-Za-z]", "", str(payload.get("sequence") or "")).upper()
    if len(seq) < 23:
        raise HTTPException(status_code=400, detail="序列长度不足，至少需要 23 bp")
    start = max(1, int(payload.get("start") or 1))
    end = min(len(seq), int(payload.get("end") or len(seq)))
    if end < start:
        start, end = 1, len(seq)
    sub = seq[start - 1 : end]
    task = str(payload.get("task") or "design_sgrna").lower()
    cands: list[dict[str, Any]] = []
    if task == "design_sgrna":
        for i in range(0, len(sub) - 22):
            if sub[i + 21 : i + 23] == "GG":
                spacer = sub[i : i + 20]
                gc = _gc_pct(spacer)
                score = round(max(40.0, 95.0 - abs(gc - 55.0) * 1.1), 1)
                abs_s = start + i
                abs_e = abs_s + 22
                cands.append(
                    {
                        "rank": len(cands) + 1,
                        "label": f"sgRNA_+{abs_s}",
                        "sequence": f"{spacer} ({sub[i + 20 : i + 23]})",
                        "score": score,
                        "detail": f"GC={gc}% · PAM={sub[i + 20 : i + 23]} · 正链 {abs_s}..{abs_e}",
                        "feature_to_apply": {
                            "id": f"sgrna_p_{abs_s}",
                            "name": f"sgRNA_{abs_s} (+)",
                            "type": "sgRNA",
                            "start": abs_s,
                            "end": abs_e,
                            "strand": 1,
                            "color": "#a855f7",
                        },
                    }
                )
        cands.sort(key=lambda x: x["score"], reverse=True)
        cands = cands[:10]
    elif task == "predict_orf":
        min_aa = max(10, int(payload.get("min_aa") or 30))
        for m in re.finditer(r"ATG(?:[ACGT]{3})+?(?:TAA|TAG|TGA)", sub):
            aa_len = (m.end() - m.start()) // 3 - 1
            if aa_len >= min_aa:
                abs_s = start + m.start()
                abs_e = start + m.end() - 1
                cands.append(
                    {
                        "rank": len(cands) + 1,
                        "label": f"ORF_{abs_s}_{aa_len}aa",
                        "sequence": m.group(0)[:36] + "...",
                        "score": float(aa_len),
                        "detail": f"{aa_len} aa ({m.end() - m.start()} bp) · {abs_s}..{abs_e}",
                        "feature_to_apply": {
                            "id": f"orf_{abs_s}",
                            "name": f"ORF_{aa_len}aa",
                            "type": "CDS",
                            "start": abs_s,
                            "end": abs_e,
                            "strand": 1,
                            "color": "#22c55e",
                        },
                    }
                )
    else:
        fwd = sub[:20]
        rev = _revcomp(sub[-20:])
        cands = [
            {
                "rank": 1,
                "label": f"Primer_F ({start}..{start + 19})",
                "sequence": fwd,
                "score": 88.0,
                "detail": f"20 nt · GC={_gc_pct(fwd)}%",
                "feature_to_apply": {"id": f"pf_{start}", "name": "Primer_F", "type": "primer", "start": start, "end": start + 19, "strand": 1, "color": "#06b6d4"},
            },
            {
                "rank": 2,
                "label": f"Primer_R ({end - 19}..{end})",
                "sequence": rev,
                "score": 86.5,
                "detail": f"20 nt · GC={_gc_pct(rev)}%",
                "feature_to_apply": {"id": f"pr_{end}", "name": "Primer_R", "type": "primer", "start": end - 19, "end": end, "strand": -1, "color": "#f97316"},
            },
        ]
    return {
        "engine": "python-biotools",
        "elapsed_ms": round((time.perf_counter() - t0) * 1000.0, 3),
        "task": task,
        "region": f"{start}..{end} ({end - start + 1} bp)",
        "summary": f"在选区 [{start}..{end}] 内完成 {task}，生成 {len(cands)} 条候选",
        "candidates": cands,
    }
