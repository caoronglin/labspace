package biotools

import (
	"bytes"
	"compress/gzip"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"strings"
	"testing"
)

func buildSyntheticSnapGene(seq string, circular bool) []byte {
	var buf bytes.Buffer
	// Cookie packet (type 0x09, len 14)
	cookie := []byte("SnapGene\x00\x01\x00\x0f\x00\x11")
	buf.WriteByte(0x09)
	_ = binary.Write(&buf, binary.BigEndian, uint32(len(cookie)))
	buf.Write(cookie)

	// DNA packet (type 0x00, 1 flags byte + seq)
	var flags byte = 0x00
	if circular {
		flags = 0x01
	}
	dnaPayload := append([]byte{flags}, []byte(seq)...)
	buf.WriteByte(0x00)
	_ = binary.Write(&buf, binary.BigEndian, uint32(len(dnaPayload)))
	buf.Write(dnaPayload)

	// Features XML packet (type 0x0A)
	featXML := `<Features><Feature name="GFP" type="CDS" directionality="1"><Segment range="1-18" color="#22c55e" type="standard"/></Feature></Features>`
	buf.WriteByte(0x0A)
	_ = binary.Write(&buf, binary.BigEndian, uint32(len(featXML)))
	buf.WriteString(featXML)
	return buf.Bytes()
}

func buildSyntheticAB1(bases string, quals []byte) []byte {
	// Minimal valid ABIF binary with PBAS/1, PCON/1, PLOC/1, DATA/9..12
	n := len(bases)
	traceLen := n * 10
	type entrySpec struct {
		tag     [4]byte
		num     uint32
		elType  uint16
		elSize  uint16
		numEl   uint32
		payload []byte
	}
	packI16 := func(vals []int16) []byte {
		var b bytes.Buffer
		for _, v := range vals {
			_ = binary.Write(&b, binary.BigEndian, v)
		}
		return b.Bytes()
	}
	ploc := make([]int16, n)
	traces := [4][]int16{
		make([]int16, traceLen),
		make([]int16, traceLen),
		make([]int16, traceLen),
		make([]int16, traceLen),
	}
	// ABIF standard DATA9=G, DATA10=A, DATA11=T, DATA12=C
	for i := 0; i < n; i++ {
		pk := i*10 + 5
		ploc[i] = int16(pk)
		ch := 0
		switch bases[i] {
		case 'G':
			ch = 0
		case 'A':
			ch = 1
		case 'T':
			ch = 2
		case 'C':
			ch = 3
		}
		traces[ch][pk] = 950
		if pk > 0 {
			traces[ch][pk-1] = 520
		}
		if pk+1 < traceLen {
			traces[ch][pk+1] = 520
		}
	}

	entries := []entrySpec{
		{tag: [4]byte{'P', 'B', 'A', 'S'}, num: 1, elType: 2, elSize: 1, numEl: uint32(n), payload: []byte(bases)},
		{tag: [4]byte{'P', 'C', 'O', 'N'}, num: 1, elType: 2, elSize: 1, numEl: uint32(len(quals)), payload: quals},
		{tag: [4]byte{'P', 'L', 'O', 'C'}, num: 1, elType: 4, elSize: 2, numEl: uint32(n), payload: packI16(ploc)},
		{tag: [4]byte{'D', 'A', 'T', 'A'}, num: 9, elType: 4, elSize: 2, numEl: uint32(traceLen), payload: packI16(traces[0])},
		{tag: [4]byte{'D', 'A', 'T', 'A'}, num: 10, elType: 4, elSize: 2, numEl: uint32(traceLen), payload: packI16(traces[1])},
		{tag: [4]byte{'D', 'A', 'T', 'A'}, num: 11, elType: 4, elSize: 2, numEl: uint32(traceLen), payload: packI16(traces[2])},
		{tag: [4]byte{'D', 'A', 'T', 'A'}, num: 12, elType: 4, elSize: 2, numEl: uint32(traceLen), payload: packI16(traces[3])},
	}

	// Header is 128 bytes; payloads follow starting at offset 128; directory at end
	var dataBuf bytes.Buffer
	offsets := make([]uint32, len(entries))
	for i, e := range entries {
		offsets[i] = uint32(128 + dataBuf.Len())
		dataBuf.Write(e.payload)
	}
	dirOffset := uint32(128 + dataBuf.Len())

	header := make([]byte, 128)
	copy(header[0:4], "ABIF")
	binary.BigEndian.PutUint16(header[4:6], 101)
	// Root directory entry at bytes 6..34
	copy(header[6:10], "tdir")
	binary.BigEndian.PutUint32(header[10:14], 1)
	binary.BigEndian.PutUint16(header[14:16], 1023)
	binary.BigEndian.PutUint16(header[16:18], 28)
	binary.BigEndian.PutUint32(header[18:22], uint32(len(entries)))
	binary.BigEndian.PutUint32(header[22:26], uint32(len(entries)*28))
	binary.BigEndian.PutUint32(header[26:30], dirOffset)

	var out bytes.Buffer
	out.Write(header)
	out.Write(dataBuf.Bytes())
	for i, e := range entries {
		var dir [28]byte
		copy(dir[0:4], e.tag[:])
		binary.BigEndian.PutUint32(dir[4:8], e.num)
		binary.BigEndian.PutUint16(dir[8:10], e.elType)
		binary.BigEndian.PutUint16(dir[10:12], e.elSize)
		binary.BigEndian.PutUint32(dir[12:16], e.numEl)
		binary.BigEndian.PutUint32(dir[16:20], uint32(len(e.payload)))
		if len(e.payload) <= 4 {
			copy(dir[20:24], e.payload)
		} else {
			binary.BigEndian.PutUint32(dir[20:24], offsets[i])
		}
		out.Write(dir[:])
	}
	return out.Bytes()
}

func TestEvolutionModules14To17(t *testing.T) {
	// 14. MCScanX collinearity
	gff := strings.Join([]string{
		"ZmChr1\tZmG1\t1000\t2500",
		"ZmChr1\tZmG2\t3000\t4800",
		"ZmChr1\tZmG3\t6000\t7500",
		"OsChr3\tOsG1\t1200\t2600",
		"OsChr3\tOsG2\t3400\t4900",
		"OsChr3\tOsG3\t5800\t7200",
	}, "\n")
	col := strings.Join([]string{
		"## Alignment 0: score=245.0 e_value=1.2e-18 N=3 ZmChr1&OsChr3 plus",
		"  0-  0:\tZmG1\tOsG1\t  1e-40",
		"  0-  1:\tZmG2\tOsG2\t  2e-35",
		"  0-  2:\tZmG3\tOsG3\t  5e-30",
	}, "\n")
	mc, err := MCScanXCollinearity(MCScanXRequest{Collinearity: col, GFF: gff, MinPairs: 2})
	if err != nil || mc.BlockCount != 1 || mc.TotalPairs != 3 || len(mc.Circos.Chroms) != 2 {
		t.Fatalf("mcscanx failed: %+v err=%v", mc, err)
	}

	// 15. Ka/Ks Nei-Gojobori
	cds := strings.Join([]string{
		">ZmRA3_A",
		"ATGGCTGCTTCCGGAACCCTGAAGGTTTCCGGAACCCTGAAGGTTTAA",
		">ZmRA3_B",
		"ATGGCAGCATCAGGGACACTAAAAGTATCAGGGACACTAAAAGTATAA", // synonymous 3rd-position changes -> purifying selection
	}, "\n")
	kaks, err := KaKsCalc(KaKsRequest{CDSFasta: cds, MutationRate: 6.5e-9})
	if err != nil || kaks.PairCount != 1 || kaks.Rows[0].Ks <= 0 || kaks.Rows[0].Ka >= kaks.Rows[0].Ks {
		t.Fatalf("kaks failed: %+v err=%v", kaks, err)
	}

	// 16. Gene Structure + Pfam + MEME
	gff3 := strings.Join([]string{
		"chr1\tref\tgene\t100\t1200\t.\t+\t.\tID=ZmRA3",
		"chr1\tref\tmRNA\t100\t1200\t.\t+\t.\tID=ZmRA3.1;Parent=ZmRA3",
		"chr1\tref\tfive_prime_UTR\t100\t180\t.\t+\t.\tParent=ZmRA3.1",
		"chr1\tref\tCDS\t181\t500\t.\t+\t0\tParent=ZmRA3.1",
		"chr1\tref\tCDS\t700\t1100\t.\t+\t0\tParent=ZmRA3.1",
		"chr1\tref\tthree_prime_UTR\t1101\t1200\t.\t+\t.\tParent=ZmRA3.1",
	}, "\n")
	gs, err := GeneStructureViz(GeneStructureVizRequest{
		GFF3:    gff3,
		Domains: "ZmRA3 TPP_enzyme 20 140 1e-32",
		Motifs:  "ZmRA3 Motif_1 185 245",
	})
	if err != nil || gs.GeneCount != 1 || gs.Genes[0].ExonCount != 2 || gs.Genes[0].DomainCount != 1 || gs.Genes[0].MotifCount != 1 {
		t.Fatalf("gene structure viz failed: %+v err=%v", gs, err)
	}

	// 17. Phylo Tree NJ & UPGMA
	aln := strings.Join([]string{
		">ZmRA3", "ATGGCTGCTTCCGGAA",
		">SbRA3", "ATGGCTGCTTCCGGAC",
		">OsTPP", "ATGGCCGCCTCCGGTT",
		">AtTPP", "ATGGCGGCATCGGGTT",
	}, "\n")
	nj, err := PhyloTree(PhyloTreeRequest{Fasta: aln, Method: "nj", Model: "jc69"})
	if err != nil || nj.TaxaCount != 4 || !strings.HasSuffix(nj.Newick, ";") {
		t.Fatalf("phylo NJ failed: %+v err=%v", nj, err)
	}
	upgma, err := PhyloTree(PhyloTreeRequest{Fasta: aln, Method: "upgma", Model: "p_dist"})
	if err != nil || !strings.HasSuffix(upgma.Newick, ";") {
		t.Fatalf("phylo UPGMA failed: %+v err=%v", upgma, err)
	}
}

func TestCloningNGSSangerAIModules18To23(t *testing.T) {
	// 18a. ParseGJSON - raw GJSON direct read
	rawGJSON := `{"name":"pUC19-Demo","topology":"circular","sequence":"ATGGAATTCGCTAGCGGATCCATGCATGCATGC","features":[{"name":"MCS","type":"misc_feature","start":4,"end":21,"strand":1}]}`
	pg, err := ParseGJSON(ParseGJSONRequest{Content: rawGJSON, Format: "auto"})
	if err != nil || pg.Format != "gjson" || pg.GJSON.Length != 33 || len(pg.GJSON.Features) != 1 || len(pg.GJSON.Enzymes) == 0 {
		t.Fatalf("ParseGJSON direct gjson failed: %+v err=%v", pg, err)
	}

	// 18b. ParseGJSON - SnapGene .dna binary
	sgBytes := buildSyntheticSnapGene("ATGGTGAGCAAGGGCGAGGAATTCGCTAGC", true)
	pgSG, err := ParseGJSON(ParseGJSONRequest{
		SnapGeneB64: base64.StdEncoding.EncodeToString(sgBytes),
		Format:      "snapgene",
		Name:        "pGFP-SnapGene",
	})
	if err != nil || pgSG.Format != "snapgene" || pgSG.GJSON.Length != 30 || len(pgSG.GJSON.Features) != 1 || pgSG.GJSON.Features[0].Name != "GFP" {
		t.Fatalf("ParseGJSON snapgene failed: %+v err=%v", pgSG, err)
	}

	// 19. SimulateCloning - Digest, PCR, Gibson, Golden Gate
	tpl := ">pDemo\n" + strings.Repeat("ATCG", 30) + "GAATTC" + strings.Repeat("GCAT", 40) + "GGATCC" + strings.Repeat("TACG", 30)
	dig, err := SimulateCloning(CloningSimRequest{
		Operation: "digest",
		Template:  tpl,
		Topology:  "circular",
		Enzymes:   "EcoRI, BamHI",
	})
	if err != nil || len(dig.Fragments) != 2 || len(dig.Gel.Lanes) < 2 {
		t.Fatalf("digest failed: %+v err=%v", dig, err)
	}

	pcrTpl := ">amplicon_tpl\nAAAATTTTATGGCTAGCGCTAGCTAGCTAGCTAGCTAGCTAGCTAGCTAGCGATCGATCGTTTTAAAA"
	pcr, err := SimulateCloning(CloningSimRequest{
		Operation:   "pcr",
		Template:    pcrTpl,
		ForwardPrim: "GAATTCATGGCTAGCGCTAGCTAGC",
		ReversePrim: "GGATCCGATCGATCGCTAGCTAGC",
	})
	if err != nil || len(pcr.Fragments) != 1 || pcr.Fragments[0].LengthBP < 40 {
		t.Fatalf("pcr failed: %+v err=%v", pcr, err)
	}

	gibsonFrags := ">Vector\nACGTACGTACGTACGTACGTTTTTTTTTTTGGCCAAGGCCAAGGCCAAGGCCAA\n>Insert\nGGCCAAGGCCAAGGCCAAGGCCAAATATATATATATACGTACGTACGTACGTACGT\n"
	gib, err := SimulateCloning(CloningSimRequest{
		Operation: "gibson",
		Fragments: gibsonFrags,
	})
	if err != nil || gib.ProductGJSON == nil || gib.ProductGJSON.Length < 40 {
		t.Fatalf("gibson failed: %+v err=%v", gib, err)
	}

	// Golden Gate with BsaI (GGTCTC + N + 4bp overhang)
	ggFrags := ">Part1\nAAAGGAGGGTCTCAACTG" + strings.Repeat("ACGT", 20) + "GCTTTGAGACCAAA\n>Part2\nAAAGGTCTCAGCTT" + strings.Repeat("TGCA", 20) + "ACTGTGAGACCAAA\n"
	gg, err := SimulateCloning(CloningSimRequest{
		Operation: "golden_gate",
		Enzymes:   "BsaI",
		Fragments: ggFrags,
	})
	if err != nil || gg.ProductGJSON == nil || gg.ProductGJSON.Length < 80 {
		t.Fatalf("golden gate failed: %+v err=%v", gg, err)
	}

	// 20. VirtualGel
	gel, err := VirtualGel(VirtualGelRequest{
		AgarosePct: 1.2,
		Ladder:     "dl2000",
		LanesText:  "Control: 3500, 1200\nClone_1: 2000, 750, 350",
	})
	if err != nil || gel.LaneCount != 3 || len(gel.Gel.Lanes[1].Bands) != 2 {
		t.Fatalf("virtual gel failed: %+v err=%v", gel, err)
	}

	// 21. FastqStream - gzipped cursor pagination
	var fqBuf strings.Builder
	for i := 0; i < 12; i++ {
		fmt.Fprintf(&fqBuf, "@READ_%03d\nATGCATGCATGCATGCATGC\n+\nIIIIIIIIIIIIIIIIIIII\n", i)
	}
	var gzBuf bytes.Buffer
	gw := gzip.NewWriter(&gzBuf)
	_, _ = gw.Write([]byte(fqBuf.String()))
	_ = gw.Close()
	fqRes, err := FastqStream(FastqStreamRequest{
		FastqGzB64: base64.StdEncoding.EncodeToString(gzBuf.Bytes()),
		Offset:     5,
		Limit:      4,
	})
	if err != nil || !fqRes.Compressed || fqRes.TotalReads != 12 || len(fqRes.Reads) != 4 || !fqRes.HasMore || fqRes.NextOffset != 9 || fqRes.Q30Pct < 99.0 {
		t.Fatalf("fastq stream failed: %+v err=%v", fqRes, err)
	}

	// 22. SangerAlignTrace - synthetic ABIF .ab1 binary
	readBases := "ATGGCTAGCGCTAGCGCTAG"
	refBases := "ATGGCTAGCGCTACCGCTAG" // 1 mismatch at pos 14 (C vs G)
	quals := bytes.Repeat([]byte{40}, len(readBases))
	ab1Bytes := buildSyntheticAB1(readBases, quals)
	sanger, err := SangerAlignTrace(SangerAlignRequest{
		AB1B64:    base64.StdEncoding.EncodeToString(ab1Bytes),
		Reference: refBases,
	})
	if err != nil || sanger.Source != "ab1_binary" || sanger.ReadLength != 20 || len(sanger.Mismatches) != 1 || len(sanger.Trace.TraceA) < 100 {
		t.Fatalf("sanger align ab1 failed: %+v err=%v", sanger, err)
	}

	// 23. AIDesignTools - sgRNA, ORF, Primers
	dna := "AAAGCTAGCATGGCTAGCGCTAGCGCTAGCGCTAGCGCTAGCGCTAGCGCTAGCGCTAGCGCTAGCGCTAGCGCTAGCGCTAGCGCTAGCGCTAGCGCTAGCGCTAGCTAAAGGTTCCGGATCGATCG"
	sgRes, err := AIDesignTools(AIDesignRequest{Sequence: dna, Start: 1, End: len(dna), Task: "design_sgrna", PAM: "NGG"})
	if err != nil || len(sgRes.Candidates) == 0 || sgRes.Candidates[0].FeatureToApply.Type != "sgRNA" {
		t.Fatalf("AI design_sgrna failed: %+v err=%v", sgRes, err)
	}
	orfRes, err := AIDesignTools(AIDesignRequest{Sequence: dna, Task: "predict_orf", MinAA: 20})
	if err != nil || len(orfRes.Candidates) == 0 || orfRes.Candidates[0].FeatureToApply.Type != "CDS" {
		t.Fatalf("AI predict_orf failed: %+v err=%v", orfRes, err)
	}
	primRes, err := AIDesignTools(AIDesignRequest{Sequence: dna, Start: 10, End: 110, Task: "design_primers"})
	if err != nil || len(primRes.Candidates) < 2 {
		t.Fatalf("AI design_primers failed: %+v err=%v", primRes, err)
	}
}

func TestOfflineCLIRunner(t *testing.T) {
	var out, errBuf bytes.Buffer
	code := RunCLI([]string{"list"}, strings.NewReader(""), &out, &errBuf)
	if code != 0 {
		t.Fatalf("CLI list failed code=%d stderr=%s", code, errBuf.String())
	}
	var info EngineInfo
	if err := json.Unmarshal(out.Bytes(), &info); err != nil || len(info.Capabilities) != 23 {
		t.Fatalf("CLI list unexpected output: %s", out.String())
	}

	// Test `run cloning/ai-design` via stdin
	out.Reset()
	errBuf.Reset()
	payload := `{"sequence":"ATGGCTAGCGCTAGCGCTAGCGCTAGCGCTAGCGCTAGCAGGTTCCGG","task":"design_sgrna"}`
	code = RunCLI([]string{"run", "cloning/ai-design"}, strings.NewReader(payload), &out, &errBuf)
	if code != 0 || !strings.Contains(out.String(), `"feature_to_apply"`) {
		t.Fatalf("CLI run ai-design failed code=%d out=%s err=%s", code, out.String(), errBuf.String())
	}
}

func BenchmarkKaKsCalc500Pairs(b *testing.B) {
	var sb strings.Builder
	cdsA := "ATG" + strings.Repeat("GCTGCTTCCGGAACCCTGAAGGTT", 20) + "TAA"
	cdsB := "ATG" + strings.Repeat("GCAGCATCAGGGACACTAAAAGTA", 20) + "TAA"
	for i := 0; i < 500; i++ {
		fmt.Fprintf(&sb, ">G%04d_A\n%s\n>G%04d_B\n%s\n", i, cdsA, i, cdsB)
	}
	req := KaKsRequest{CDSFasta: sb.String(), MutationRate: 6.5e-9}
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		if _, err := KaKsCalc(req); err != nil {
			b.Fatal(err)
		}
	}
}

func BenchmarkFastqStream10kReads(b *testing.B) {
	var sb strings.Builder
	seq := strings.Repeat("ATGCGTACGT", 15) // 150bp Illumina read
	qual := strings.Repeat("I", 150)
	for i := 0; i < 10000; i++ {
		fmt.Fprintf(&sb, "@SIM_%06d\n%s\n+\n%s\n", i, seq, qual)
	}
	var gzBuf bytes.Buffer
	gw := gzip.NewWriter(&gzBuf)
	_, _ = gw.Write([]byte(sb.String()))
	_ = gw.Close()
	req := FastqStreamRequest{
		FastqGzB64: base64.StdEncoding.EncodeToString(gzBuf.Bytes()),
		Offset:     0,
		Limit:      50,
	}
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		if _, err := FastqStream(req); err != nil {
			b.Fatal(err)
		}
	}
}
