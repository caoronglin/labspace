"""原生基因组与 SNP-index 浏览器后端测试（MutMap/QTL-seq 滑窗 + GFF3/BED/VCF 多轨道 + CSRF 鉴权）。"""

from __future__ import annotations

from fastapi.testclient import TestClient

from app.genome_browser import (
    DEMOS,
    SnpIndexAnalyzeRequest,
    TrackParseRequest,
    parse_genome_track,
    run_snpindex_analysis,
)
from app.main import app


def test_qtlseq_sliding_window_and_candidate_detection():
    demo = DEMOS["qtlseq_rice_blast"]
    res = run_snpindex_analysis(
        SnpIndexAnalyzeRequest(
            text=demo["snpIndexText"],
            window_kb=2000,
            step_kb=200,
            min_depth=5,
            max_depth=500,
            include_indels=True,
        )
    )
    assert res["tool"] == "qtlseq"
    assert res["twoSided"] is True
    assert "Chr06" in res["chroms"]
    assert len(res["windows"]) > 20
    assert len(res["candidates"]) >= 1
    c0 = res["candidates"][0]
    assert c0["chrom"] == "Chr06"
    assert c0["sigLevel"] == "p99"
    assert c0["highImpactCount"] >= 1
    assert any("Pi9" in g for g in c0["candidateGenes"])
    assert len(res["depthHistogram"]) == 12


def test_mutmap_single_sided_and_indel_filter():
    demo = DEMOS["mutmap_rice_pl1"]
    res = run_snpindex_analysis(
        SnpIndexAnalyzeRequest(
            text=demo["snpIndexText"],
            window_kb=1500,
            step_kb=200,
            min_depth=10,
            max_depth=200,
            include_indels=False,
        )
    )
    assert res["tool"] == "mutmap"
    assert res["twoSided"] is False
    assert res["chroms"] == ["Chr10"]
    assert len(res["candidates"]) >= 1
    assert any("OsCAO1" in g for c in res["candidates"] for g in c["candidateGenes"])


def test_gff3_hierarchy_exon_cds_and_lane_packing():
    demo = DEMOS["qtlseq_rice_blast"]
    res = parse_genome_track(
        TrackParseRequest(
            text=demo["gff3Text"],
            format="auto",
            chrom="Chr06",
            start=9_000_000,
            end=11_600_000,
        )
    )
    assert res["format"] == "gff3"
    assert res["totalMatched"] == 5
    pi9 = next(f for f in res["features"] if "Pi9" in f["name"])
    assert len(pi9["exons"]) == 3
    assert len(pi9["cds"]) == 3
    assert pi9["strand"] == "+"
    assert "lane" in pi9


def test_bed_and_vcf_track_parsing():
    bed_text = "Chr06\t10200000\t10550000\tQTL_Peak_1\t980\t+\nChr06\t10300000\t10600000\tQTL_Peak_2\t850\t-\n"
    bed_res = parse_genome_track(TrackParseRequest(text=bed_text, format="auto"))
    assert bed_res["format"] == "bed"
    assert bed_res["totalMatched"] == 2
    # 重叠区间必须自动分入不同泳道
    lanes = {f["lane"] for f in bed_res["features"]}
    assert len(lanes) == 2

    vcf_text = (
        "##fileformat=VCFv4.2\n"
        "#CHROM\tPOS\tID\tREF\tALT\tQUAL\tFILTER\tINFO\n"
        "Chr06\t10380000\trs1\tG\tA\t99\tPASS\tANN=A|stop_gained|HIGH|Os06g0286700|g1\n"
    )
    vcf_res = parse_genome_track(TrackParseRequest(text=vcf_text, format="auto", query="Os06g0286700"))
    assert vcf_res["format"] == "vcf"
    assert vcf_res["totalMatched"] == 1
    assert vcf_res["features"][0]["impact"] == "HIGH"


def test_http_endpoints_require_auth_and_csrf():
    client = TestClient(app)
    assert client.get("/api/genome-browser/demos").status_code == 401
    assert (
        client.post(
            "/api/genome-browser/snpindex/analyze",
            json={"text": DEMOS["mutmap_rice_pl1"]["snpIndexText"]},
        ).status_code
        in (401, 403)
    )
    assert (
        client.post(
            "/api/genome-browser/export/igv",
            json={"track_name": "test", "windows": []},
        ).status_code
        in (401, 403)
    )


def test_narrowpeak_bedgraph_wig_genbank_and_custom_tsv():
    # 1. narrowPeak
    np_text = "Chr06\t10200000\t10205000\tH3K4me3_Peak1\t850\t.\t12.4\t18.2\t15.1\t2400\n"
    np_res = parse_genome_track(TrackParseRequest(text=np_text, format="auto", filename="chip.narrowPeak"))
    assert np_res["format"] == "narrowpeak"
    assert np_res["trackKind"] == "feature"
    assert "summit=10202400" in np_res["features"][0]["product"]

    # 2. bedGraph (signal track)
    bg_text = "track type=bedGraph name=ATAC\nChr06\t10000000\t10100000\t4.5\nChr06\t10100000\t10200000\t12.8\n"
    bg_res = parse_genome_track(TrackParseRequest(text=bg_text, format="auto", filename="atac.bedgraph"))
    assert bg_res["format"] == "bedgraph"
    assert bg_res["trackKind"] == "signal"
    assert bg_res["signalStats"] == {"min": 4.5, "max": 12.8}

    # 3. Wiggle (variableStep + fixedStep)
    wig_text = "variableStep chrom=Chr06 span=50000\n10000000\t2.1\n10100000\t8.9\n"
    wig_res = parse_genome_track(TrackParseRequest(text=wig_text, format="auto", filename="cov.wig"))
    assert wig_res["format"] == "wig"
    assert wig_res["trackKind"] == "signal"
    assert wig_res["totalMatched"] == 2

    # 4. GenBank (.gbk) with complement(join(...))
    gbk_text = (
        "LOCUS       Chr06               25000000 bp    DNA     linear   PLN 01-JAN-2026\n"
        "FEATURES             Location/Qualifiers\n"
        "     CDS             complement(join(10220000..10280000,10350000..10440000))\n"
        '                     /gene="Pi9"\n'
        '                     /product="NBS-LRR blast resistance protein"\n'
        "ORIGIN\n//\n"
    )
    gbk_res = parse_genome_track(TrackParseRequest(text=gbk_text, format="auto", filename="rice.gbk"))
    assert gbk_res["format"] == "genbank"
    assert gbk_res["totalMatched"] == 1
    assert gbk_res["features"][0]["strand"] == "-"
    assert len(gbk_res["features"][0]["cds"]) == 2
    assert gbk_res["features"][0]["name"] == "Pi9"

    # 5. Custom CSV annotation table (single-site markers / gRNA)
    csv_text = "chrom,pos,name,strand,desc\nChr06,10380000,KASP_Pi9_1,+,Causal SNP marker\n"
    csv_res = parse_genome_track(TrackParseRequest(text=csv_text, format="auto", filename="markers.csv"))
    assert csv_res["format"] == "csv"
    assert csv_res["totalMatched"] == 1
    assert csv_res["features"][0]["name"] == "KASP_Pi9_1"


def test_upload_gz_track_requires_auth_and_csrf():
    import gzip

    client = TestClient(app)
    gz_bytes = gzip.compress(b"Chr06\t10000000\t10500000\tPeak_GZ\t500\t+\n")
    resp = client.post(
        "/api/genome-browser/tracks/upload",
        files={"file": ("peaks.bed.gz", gz_bytes, "application/gzip")},
    )
    assert resp.status_code in (401, 403)
    assert client.get("/api/genome-browser/formats").status_code == 401


def test_fasta_gz_upload_extract_rc_and_user_isolation():
    import gzip
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from app.genome_browser import router
    from app.security import require_csrf, require_user

    current_user = {"username": "alice", "role": "user"}
    app = FastAPI()
    app.include_router(router)
    app.dependency_overrides[require_user] = lambda: current_user
    app.dependency_overrides[require_csrf] = lambda: None
    client = TestClient(app)

    fasta_text = ">Chr06 rice test\nATGCCCGG\nTTAACCGG\n>Chr01\nGGGGCCCC\n"
    gz_bytes = gzip.compress(fasta_text.encode("utf-8"))

    up = client.post(
        "/api/genome-browser/sequence/upload",
        files={"file": ("rice_ref.fa.gz", gz_bytes, "application/gzip")},
    )
    assert up.status_code == 200, up.text
    meta = up.json()
    assert meta["totalBases"] == 24
    assert len(meta["contigs"]) == 2
    ref_id = meta["refId"]

    # 1-based inclusive slice [3, 10] of ATGCCCGGTTAACCGG => GCCCGGTT
    ex = client.post(
        "/api/genome-browser/sequence/extract",
        json={"ref_id": ref_id, "chrom": "Chr06", "start": 3, "end": 10, "reverse_complement": False},
    )
    assert ex.status_code == 200, ex.text
    d = ex.json()
    assert d["sequence"] == "GCCCGGTT"
    assert d["gcPercent"] == 75.0
    assert d["strand"] == "+"

    # Reverse complement of GCCCGGTT => AACCGGGC
    ex_rc = client.post(
        "/api/genome-browser/sequence/extract",
        json={"ref_id": ref_id, "chrom": "Chr06", "start": 3, "end": 10, "reverse_complement": True},
    )
    assert ex_rc.status_code == 200
    assert ex_rc.json()["sequence"] == "AACCGGGC"
    assert ex_rc.json()["strand"] == "-"

    # Cross-user isolation: bob cannot access alice's ref_id
    current_user["username"] = "bob"
    ex_bob = client.post(
        "/api/genome-browser/sequence/extract",
        json={"ref_id": ref_id, "chrom": "Chr06", "start": 1, "end": 8},
    )
    assert ex_bob.status_code == 404
