"""TBtools / BioXMD / Alignment 后端接口单元测试。"""

from __future__ import annotations

import asyncio

import pytest
from fastapi import HTTPException

from app import biotools


def _run(coro):
    return asyncio.run(coro)


def test_tbtools_fasta_extract_rename_and_exclude():
    fasta = ">gene1\nATGCGT\n>gene2\nGGGCCCAAA\n>gene3\nTTTT\n"
    # 提取 + 重命名 + 缺失 ID 报告
    res = _run(
        biotools.tbtools_fasta_extract(
            {"fasta": fasta, "ids": "gene2 ZmGene2\ngene1\ngene99", "exclude": False},
            _={"username": "u"},
            __=None,
        )
    )
    assert res["total_input"] == 3
    assert res["extracted_count"] == 2
    assert res["missing_ids"] == ["gene99"]
    assert ">ZmGene2\nGGGCCCAAA" in res["fasta"]
    assert ">gene1\nATGCGT" in res["fasta"]

    # 反向排除模式
    res_ex = _run(
        biotools.tbtools_fasta_extract(
            {"fasta": fasta, "ids": "gene2", "exclude": True},
            _={"username": "u"},
            __=None,
        )
    )
    assert res_ex["extracted_count"] == 2
    assert "gene2" not in res_ex["fasta"]
    assert "gene3" in res_ex["fasta"]


def test_tbtools_fasta_stats_n50_and_plot_csv():
    fasta = ">c1\n" + "G" * 100 + "\n>c2\n" + "A" * 60 + "\n>c3\n" + "C" * 40 + "\n"
    res = _run(biotools.tbtools_fasta_stats({"fasta": fasta}, _={"username": "u"}, __=None))
    assert res["count"] == 3
    assert res["total_bp"] == 200
    assert res["n50"] == 100
    assert res["l50"] == 1
    assert res["n90"] == 40
    assert res["l90"] == 3
    assert res["gc_pct"] == 70.0
    assert res["plot_chart"] == "bar"
    assert "id,length,gc_pct" in res["plot_csv"]


def test_tbtools_table_merge_left_and_inner():
    left = "gene,fpkm_ck,fpkm_treat\ng1,10,25\ng2,5,6\n"
    right = "gene\tpathway\ng1\tABA\ng3\tAUXIN\n"
    res_left = _run(
        biotools.tbtools_table_merge(
            {"left_table": left, "right_table": right, "key": "gene", "how": "left"},
            _={"username": "u"},
            __=None,
        )
    )
    assert res_left["merged_rows"] == 2
    assert res_left["columns"] == ["gene", "fpkm_ck", "fpkm_treat", "pathway"]
    assert res_left["rows"][0]["pathway"] == "ABA"
    assert res_left["rows"][1]["pathway"] == ""
    assert res_left["plot_chart"] == "heatmap"

    res_inner = _run(
        biotools.tbtools_table_merge(
            {"left_table": left, "right_table": right, "key": "gene", "how": "inner"},
            _={"username": "u"},
            __=None,
        )
    )
    assert res_inner["merged_rows"] == 1


def test_tbtools_promoter_extract_plus_and_minus_strand():
    # 1-based positions: 1..10 = AAAAAAAAAA, 11..20 = CCCCCCCCCC, 21..30 = TTTTTGGGGG
    genome = ">chr1\n" + "A" * 10 + "C" * 10 + "TTTTTGGGGG" + "\n"
    coords = "chr1 11 20 + gene_plus\nchr1 11 20 - gene_minus\n"
    res = _run(
        biotools.tbtools_promoter_extract(
            {"genome_fasta": genome, "coords": coords, "upstream": 10},
            _={"username": "u"},
            __=None,
        )
    )
    assert res["count"] == 2
    # + strand upstream of 11..20 is 1..10 -> AAAAAAAAAA
    assert ">gene_plus_promoter_chr1:1-10(+)\nAAAAAAAAAA" in res["fasta"]
    # - strand upstream of 11..20 is 21..30 (TTTTTGGGGG) -> revcomp = CCCCCAAAAA
    assert ">gene_minus_promoter_chr1:21-30(-)\nCCCCCAAAAA" in res["fasta"]


def test_tbtools_motif_scan_iupac():
    fasta = ">p1\nNNTATAAAANNACGTNN\n>p2\nGGGGGG\n"
    motifs = "TATA_box TATAWAW\nABRE ACGT\n"
    res = _run(
        biotools.tbtools_motif_scan({"fasta": fasta, "motifs": motifs}, _={"username": "u"}, __=None)
    )
    assert res["sequences"] == 2
    assert res["total_hits"] == 2
    assert res["plot_chart"] == "heatmap"
    assert "p1,1,1" in res["plot_csv"]
    assert "p2,0,0" in res["plot_csv"]


def test_bioxmd_pdb_stats_rg_and_disulfide():
    pdb = "\n".join(
        [
            "ATOM      1  CA  CYS A   1       0.000   0.000   0.000  1.00 20.00           C",
            "ATOM      2  SG  CYS A   1       1.000   0.000   0.000  1.00 22.00           S",
            "ATOM      3  CA  ALA A   2       4.000   0.000   0.000  1.00 30.00           C",
            "ATOM      4  CA  CYS A   3       2.000   0.000   0.000  1.00 24.00           C",
            "ATOM      5  SG  CYS A   3       3.000   0.000   0.000  1.00 26.00           S",
        ]
    )
    res = _run(biotools.bioxmd_pdb_stats({"pdb": pdb}, _={"username": "u"}, __=None))
    assert res["atom_count"] == 5
    assert res["residue_count"] == 3
    assert res["chain_count"] == 1
    assert res["radius_of_gyration_angstrom"] > 0
    assert res["bfactor_max"] == 30.0
    assert len(res["disulfide_candidates"]) == 1
    assert res["disulfide_candidates"][0]["distance_angstrom"] == 2.0
    assert ">chain_A (len=3)\nCAC" in res["fasta"]


def test_bioxmd_xvg_analyze_equilibrium_and_plot_csv():
    xvg = "\n".join(
        [
            "# GROMACS RMSD",
            '@    title "Backbone RMSD"',
            '@    xaxis  label "Time (ns)"',
            '@    yaxis  label "RMSD (nm)"',
            "0.0  0.10",
            "1.0  0.20",
            "2.0  0.30",
            "3.0  0.30",
        ]
    )
    res = _run(biotools.bioxmd_xvg_analyze({"xvg": xvg}, _={"username": "u"}, __=None))
    assert res["title"] == "Backbone RMSD"
    assert res["points"] == 4
    assert res["equilibrium_tail_mean"] == 0.3
    assert res["equilibrium_tail_sd"] == 0.0
    assert res["plot_chart"] == "line"
    assert "x,y\n0.0,0.1" in res["plot_csv"]


def test_existing_alignment_and_error_handling():
    res = _run(
        biotools.align_pairwise(
            {"query": "ATGCGTACGT", "reference": "ATGCGAACGT", "mode": "global"},
            _={"username": "u"},
        )
    )
    assert res["identity"] == 0.9

    with pytest.raises(HTTPException) as exc_info:
        _run(biotools.bioxmd_pdb_stats({"pdb": "NOT A PDB"}, _={"username": "u"}, __=None))
    assert exc_info.value.status_code == 400


def test_tbtools_six_new_modules():
    # 1. fasta-manipulate (revcomp + filter)
    fa = ">s1\nATGGCC\n>s2\nATATATATATAT\n"
    m_res = _run(
        biotools.tbtools_fasta_manipulate(
            {"fasta": fa, "operation": "revcomp"},
            _={"username": "u"},
            __=None,
        )
    )
    assert m_res["output_count"] == 2
    assert "GGCCAT" in m_res["fasta"]

    # 2. gff3-extract (spliced CDS + protein)
    genome = ">chr1\n" + "AAA" + "ATGGCC" + "TTTT" + "CGCTAA" + "GGG\n"
    gff3 = "\n".join([
        "chr1\tsrc\tmRNA\t4\t19\t.\t+\t.\tID=tx1;Parent=gene1",
        "chr1\tsrc\tCDS\t4\t9\t.\t+\t0\tID=c1;Parent=tx1",
        "chr1\tsrc\tCDS\t14\t19\t.\t+\t0\tID=c2;Parent=tx1",
    ])
    g_res = _run(
        biotools.tbtools_gff3_extract(
            {"genome_fasta": genome, "gff3": gff3, "mode": "cds"},
            _={"username": "u"},
            __=None,
        )
    )
    assert g_res["count"] == 1
    assert "ATGGCCCGCTAA" in g_res["fasta"]
    assert g_res["structures"][0]["protein_aa"] == 3

    # 3. protein-batch
    p_res = _run(
        biotools.tbtools_protein_batch(
            {"fasta": ">p1\nMKTAYIAKQRQISFVKSHFSRQ\n>p2\nACDEFGHIKLMNPQRSTVWY\n"},
            _={"username": "u"},
            __=None,
        )
    )
    assert p_res["count"] == 2
    assert p_res["rows"][0]["mw_kda"] > 2.0
    assert p_res["plot_chart"] == "scatter"

    # 4. venn-sets
    v_res = _run(
        biotools.tbtools_venn_sets(
            {"sets_text": ">Drought\nG1\nG2\nG3\n>Salt\nG2\nG3\nG4\n>Cold\nG3\nG5\n"},
            _={"username": "u"},
            __=None,
        )
    )
    assert v_res["set_count"] == 3
    assert v_res["core_items"] == ["G3"]
    assert v_res["union_count"] == 5

    # 5. enrichment-ora
    bg = "\n".join([
        "G1\tGO:0001\tAbiotic_Stress",
        "G2\tGO:0001\tAbiotic_Stress",
        "G3\tGO:0001\tAbiotic_Stress",
        "G4\tGO:0001\tAbiotic_Stress",
        "G5\tGO:0002\tCell_Wall",
        "G6\tGO:0002\tCell_Wall",
        "G7\tGO:0002\tCell_Wall",
        "G8\tGO:0002\tCell_Wall",
        "G9\tGO:0003\tTransport",
        "G10\tGO:0003\tTransport",
    ])
    o_res = _run(
        biotools.tbtools_enrichment_ora(
            {"foreground_genes": "G1\nG2\nG3\nG4", "background_table": bg, "p_adjust_cutoff": 0.05},
            _={"username": "u"},
            __=None,
        )
    )
    assert o_res["significant_terms"] == 1
    assert o_res["results"][0]["term_id"] == "GO:0001"
    assert o_res["results"][0]["p_adjust_bh"] < 0.05

    # 6. expr-normalize (tpm + zscore)
    mat = "gene,length_bp,ck,treat\nG1,1000,100,400\nG2,2000,200,200\n"
    e_res = _run(
        biotools.tbtools_expr_normalize(
            {"matrix": mat, "method": "tpm"},
            _={"username": "u"},
            __=None,
        )
    )
    assert e_res["genes"] == 2
    assert e_res["samples"] == 2
    assert e_res["plot_chart"] == "heatmap"


def test_extended_10_python_fallback_modules():
    from app import biotools_ext

    mc = _run(
        biotools_ext.tbtools_mcscanx_collinearity(
            {
                "collinearity": "## Alignment 0: score=120 e_value=1e-12 N=2 Chr1&Chr2 plus\n 0- 0:\tG1\tH1\t1e-20\n 0- 1:\tG2\tH2\t1e-18\n",
                "gff": "Chr1\tG1\t100\t500\nChr1\tG2\t600\t900\nChr2\tH1\t100\t450\nChr2\tH2\t550\t850\n",
            },
            _={"username": "u"},
            __=None,
        )
    )
    assert mc["block_count"] == 1 and mc["viz_type"] == "circos_synteny"

    kk = _run(
        biotools_ext.tbtools_kaks_calc(
            {"cds_fasta": ">A\nATGGCTGCTTCCGGAACCTAA\n>B\nATGGCAGCATCAGGGACATAA\n"},
            _={"username": "u"},
            __=None,
        )
    )
    assert kk["pair_count"] == 1 and kk["rows"][0]["ks"] > 0

    gs = _run(
        biotools_ext.tbtools_gene_structure_viz(
            {
                "gff3": "chr1\tref\tgene\t1\t500\t.\t+\t.\tID=G1\nchr1\tref\tCDS\t50\t200\t.\t+\t0\tParent=G1\n",
                "domains": "G1 Kinase 10 50",
            },
            _={"username": "u"},
            __=None,
        )
    )
    assert gs["gene_count"] == 1 and gs["genes"][0]["domain_count"] == 1

    pt = _run(
        biotools_ext.tbtools_phylo_tree(
            {"fasta": ">A\nATGGCT\n>B\nATGGCC\n>C\nATGTTT\n"},
            _={"username": "u"},
            __=None,
        )
    )
    assert pt["taxa_count"] == 3 and pt["newick"].endswith(";")

    pg = _run(
        biotools_ext.cloning_parse_gjson(
            {"content": '{"name":"pTest","topology":"circular","sequence":"ATGGAATTCGCTAGCGGATCC"}'},
            _={"username": "u"},
            __=None,
        )
    )
    assert pg["format"] == "gjson" and pg["gjson"]["length"] == 21

    sim = _run(
        biotools_ext.cloning_simulate(
            {"operation": "digest", "template": ">p\nAAAGAATTCGGGGGGATCCAAA", "enzymes": "EcoRI, BamHI"},
            _={"username": "u"},
            __=None,
        )
    )
    assert len(sim["fragments"]) == 2 and len(sim["gel"]["lanes"]) == 2

    gel = _run(
        biotools_ext.cloning_virtual_gel(
            {"lanes_text": "L1: 2000, 800", "ladder": "dl2000"},
            _={"username": "u"},
            __=None,
        )
    )
    assert gel["lane_count"] == 2

    fq = _run(
        biotools_ext.ngs_fastq_stream(
            {"fastq_text": "@r1\nATGCATGC\n+\nIIIIIIII\n@r2\nGCATGCAT\n+\nIIIIIIII\n", "offset": 0, "limit": 1},
            _={"username": "u"},
            __=None,
        )
    )
    assert fq["total_reads"] == 2 and fq["has_more"] is True and fq["q30_pct"] == 100.0

    sg = _run(
        biotools_ext.sanger_align_trace(
            {"read_seq": "ATGGCTAGCG", "reference": "ATGGCAAGCG"},
            _={"username": "u"},
            __=None,
        )
    )
    assert sg["read_length"] == 10 and len(sg["mismatches"]) == 1

    ai = _run(
        biotools_ext.cloning_ai_design(
            {"sequence": "ATGGCTAGCGCTAGCGCTAGCGCTAGCAGGTTCCGG", "task": "design_sgrna"},
            _={"username": "u"},
            __=None,
        )
    )
    assert len(ai["candidates"]) >= 1 and ai["candidates"][0]["feature_to_apply"]["type"] == "sgRNA"
