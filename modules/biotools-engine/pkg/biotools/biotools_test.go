package biotools

import (
	"fmt"
	"math"
	"strings"
	"testing"
)

func TestFastaExtractRenameAndExclude(t *testing.T) {
	fasta := ">gene1\nATGCGT\n>gene2\nGGGCCCAAA\n>gene3\nTTTT\n"
	res, err := FastaExtract(FastaExtractRequest{
		Fasta:   fasta,
		IDs:     "gene2 ZmGene2\ngene1\ngene99",
		Exclude: false,
	})
	if err != nil {
		t.Fatalf("unexpected err: %v", err)
	}
	if res.Engine != EngineName || res.TotalInput != 3 || res.ExtractedCount != 2 {
		t.Fatalf("unexpected stats: %+v", res)
	}
	if len(res.MissingIDs) != 1 || res.MissingIDs[0] != "gene99" {
		t.Fatalf("expected missing gene99, got %v", res.MissingIDs)
	}
	if !strings.Contains(res.Fasta, ">ZmGene2\nGGGCCCAAA") || !strings.Contains(res.Fasta, ">gene1\nATGCGT") {
		t.Fatalf("unexpected fasta:\n%s", res.Fasta)
	}

	resEx, err := FastaExtract(FastaExtractRequest{
		Fasta:   fasta,
		IDs:     "gene2",
		Exclude: true,
	})
	if err != nil || resEx.ExtractedCount != 2 || strings.Contains(resEx.Fasta, "gene2") {
		t.Fatalf("exclude failed: %+v, err=%v", resEx, err)
	}
}

func TestFastaStatsN50(t *testing.T) {
	fasta := ">c1\n" + strings.Repeat("G", 100) + "\n>c2\n" + strings.Repeat("A", 60) + "\n>c3\n" + strings.Repeat("C", 40) + "\n"
	res, err := FastaStats(FastaStatsRequest{Fasta: fasta})
	if err != nil {
		t.Fatalf("unexpected err: %v", err)
	}
	if res.Count != 3 || res.TotalBP != 200 || res.N50 != 100 || res.L50 != 1 || res.N90 != 40 || res.L90 != 3 || res.GCPct != 70.0 {
		t.Fatalf("unexpected n50 stats: %+v", res)
	}
}

func TestFastaManipulateOperations(t *testing.T) {
	fasta := ">s1\nATGGCTTAA\n>s2\nATGGCTTAA\n>s3\nATG\n"
	rc, err := FastaManipulate(FastaManipulateRequest{Fasta: ">a\nATGCG\n", Operation: "revcomp"})
	if err != nil || !strings.Contains(rc.Fasta, "CGCAT") {
		t.Fatalf("revcomp failed: %+v err=%v", rc, err)
	}

	tr, err := FastaManipulate(FastaManipulateRequest{Fasta: ">a\nATGGCTTAA\n", Operation: "translate"})
	if err != nil || !strings.Contains(tr.Fasta, ">a\nMA") {
		t.Fatalf("translate failed: %+v err=%v", tr, err)
	}

	dd, err := FastaManipulate(FastaManipulateRequest{Fasta: fasta, Operation: "dedup_seq", MinLen: 6})
	if err != nil || dd.OutputCount != 1 || dd.RemovedCount != 2 {
		t.Fatalf("dedup+filter failed: %+v err=%v", dd, err)
	}
}

func TestPromoterAndGFF3Extract(t *testing.T) {
	genome := ">chr1\n" + strings.Repeat("A", 10) + "ATGGCT" + "NNNN" + "GGTTAA" + "TTTTTGGGGG" + "\n"
	// CDS exons: 11..16 (ATGGCT) + 21..26 (GGTTAA) -> ATGGCTGGTTAA -> MAG*
	gff := strings.Join([]string{
		"chr1\tref\tgene\t11\t26\t.\t+\t.\tID=ZmRA3",
		"chr1\tref\tmRNA\t11\t26\t.\t+\t.\tID=ZmRA3.1;Parent=ZmRA3",
		"chr1\tref\tCDS\t11\t16\t.\t+\t0\tID=cds1;Parent=ZmRA3.1",
		"chr1\tref\tCDS\t21\t26\t.\t+\t0\tID=cds2;Parent=ZmRA3.1",
	}, "\n")

	cdsRes, err := GFF3Extract(GFF3ExtractRequest{GenomeFasta: genome, GFF3: gff, Mode: "cds"})
	if err != nil {
		t.Fatalf("gff3 cds err: %v", err)
	}
	if !strings.Contains(cdsRes.Fasta, "ATGGCTGGTTAA") {
		t.Fatalf("expected spliced CDS ATGGCTGGTTAA, got:\n%s", cdsRes.Fasta)
	}

	protRes, err := GFF3Extract(GFF3ExtractRequest{GenomeFasta: genome, GFF3: gff, Mode: "protein"})
	if err != nil || !strings.Contains(protRes.Fasta, "\nMAG") {
		t.Fatalf("expected protein MAG, got:\n%s err=%v", protRes.Fasta, err)
	}

	promRes, err := PromoterExtract(PromoterExtractRequest{
		GenomeFasta: ">chr1\n" + strings.Repeat("A", 10) + strings.Repeat("C", 10) + "TTTTTGGGGG",
		Coords:      "chr1 11 20 + g_plus\nchr1 11 20 - g_minus\n",
		Upstream:    10,
	})
	if err != nil || promRes.Count != 2 {
		t.Fatalf("promoter err: %v %+v", err, promRes)
	}
	if !strings.Contains(promRes.Fasta, "AAAAAAAAAA") || !strings.Contains(promRes.Fasta, "CCCCCAAAAA") {
		t.Fatalf("unexpected promoter fasta:\n%s", promRes.Fasta)
	}
}

func TestMotifScanParallel(t *testing.T) {
	fasta := ">p1\nNNTATAAAANNACGTNN\n>p2\nGGGGGG\n"
	res, err := MotifScan(MotifScanRequest{
		Fasta:  fasta,
		Motifs: "TATA_box TATAWAW\nABRE ACGT\n",
	})
	if err != nil {
		t.Fatalf("motif scan err: %v", err)
	}
	if res.Sequences != 2 || res.TotalHits != 2 || !strings.Contains(res.PlotCSV, "p1,1,1") {
		t.Fatalf("unexpected motif result: %+v", res)
	}
}

func TestProteinBatchAndTableStats(t *testing.T) {
	prot, err := ProteinBatch(ProteinBatchRequest{
		Fasta: ">ZmRA3\nMKVLAAGIVGLKDRYW\n>BasicPep\nKKKKRRRR\n",
	})
	if err != nil || prot.Count != 2 {
		t.Fatalf("protein batch err: %v %+v", err, prot)
	}
	if prot.Proteins[1].TheoreticalPI < 11.0 {
		t.Fatalf("expected high pI for basic peptide, got %.2f", prot.Proteins[1].TheoreticalPI)
	}

	// Venn sets
	venn, err := VennSets(VennSetsRequest{
		SetsText: ">Drought\ng1\ng2\ng3\n>Salt\ng2\ng3\ng4\n>ABA\ng2\ng5\n",
	})
	if err != nil || venn.CoreIntersection != 1 || venn.CoreItems[0] != "g2" || venn.UnionCount != 5 {
		t.Fatalf("venn failed: %+v err=%v", venn, err)
	}

	// Enrichment ORA
	var bg strings.Builder
	for i := 1; i <= 5; i++ {
		fmt.Fprintf(&bg, "g%d\tGO:0009414\tResponse to water deprivation\n", i)
	}
	for i := 6; i <= 100; i++ {
		fmt.Fprintf(&bg, "g%d\tGO:0008150\tOther metabolic process\n", i)
	}
	ora, err := EnrichmentORA(EnrichmentORARequest{
		ForegroundGenes: "g1, g2, g3, g4, g6",
		BackgroundTable: bg.String(),
		PAdjustCutoff:   0.05,
	})
	if err != nil || ora.SignificantTerms < 1 || ora.Results[0].TermID != "GO:0009414" || ora.Results[0].PAdjustBH >= 0.001 {
		t.Fatalf("enrichment failed: %+v err=%v", ora, err)
	}

	// Expression TPM normalization sums to ~1e6 per sample
	expr, err := ExprNormalize(ExprNormalizeRequest{
		Matrix: "gene,length_bp,S1,S2\ng1,2000,100,100\ng2,4000,200,200\ng3,1000,50,500\n",
		Method: "tpm",
	})
	if err != nil || expr.Genes != 3 {
		t.Fatalf("expr normalize err: %v %+v", err, expr)
	}
	sumS1 := 0.0
	for _, r := range expr.Rows {
		sumS1 += r["S1"].(float64)
	}
	if math.Abs(sumS1-1e6) > 5.0 {
		t.Fatalf("expected TPM sum ~1e6, got %.2f", sumS1)
	}
}

func TestBioXMDPDBAndXVG(t *testing.T) {
	pdb := strings.Join([]string{
		"ATOM      1  CA  CYS A   1       0.000   0.000   0.000  1.00 20.00           C",
		"ATOM      2  SG  CYS A   1       1.000   0.000   0.000  1.00 22.00           S",
		"ATOM      3  CA  ALA A   2       4.000   0.000   0.000  1.00 30.00           C",
		"ATOM      4  CA  CYS A   3       2.000   0.000   0.000  1.00 24.00           C",
		"ATOM      5  SG  CYS A   3       3.000   0.000   0.000  1.00 26.00           S",
	}, "\n")
	res, err := PDBStats(PDBStatsRequest{PDB: pdb})
	if err != nil || res.AtomCount != 5 || len(res.DisulfideCandidates) != 1 || res.DisulfideCandidates[0].DistanceAngstrom != 2.0 {
		t.Fatalf("pdb stats failed: %+v err=%v", res, err)
	}

	xvg := "@ title \"Backbone RMSD\"\n0.0 0.10\n1.0 0.20\n2.0 0.30\n3.0 0.30\n"
	xres, err := XVGAnalyze(XVGAnalyzeRequest{XVG: xvg})
	if err != nil || xres.Title != "Backbone RMSD" || xres.EquilibriumTailMean != 0.3 {
		t.Fatalf("xvg failed: %+v err=%v", xres, err)
	}
}

func BenchmarkMotifScan500Promoters(b *testing.B) {
	var sb strings.Builder
	seq := strings.Repeat("ATCGATCGATATAAAACGTCCGACGTAGCTAGCTAG", 56) // ~2016 bp promoter
	for i := 0; i < 500; i++ {
		fmt.Fprintf(&sb, ">ZmGene_%04d\n%s\n", i, seq)
	}
	req := MotifScanRequest{
		Fasta:       sb.String(),
		Motifs:      "TATA_box TATAWAW\nABRE ACGT\nDRE CCGAC\nMYB CNGTTR\nW_box TTGACC\n",
		BothStrands: true,
	}
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		if _, err := MotifScan(req); err != nil {
			b.Fatal(err)
		}
	}
}

func BenchmarkProteinBatch1000Seqs(b *testing.B) {
	var sb strings.Builder
	pep := strings.Repeat("MKVLAAGIVGLKDRYWCPHSTNEQF", 16) // 400 aa protein
	for i := 0; i < 1000; i++ {
		fmt.Fprintf(&sb, ">Prot_%04d\n%s\n", i, pep)
	}
	req := ProteinBatchRequest{Fasta: sb.String()}
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		if _, err := ProteinBatch(req); err != nil {
			b.Fatal(err)
		}
	}
}
