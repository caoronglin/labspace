package biotools

import (
	"errors"
	"fmt"
	"math"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

// ============================================================================
// 14. TBtools MCScanX Collinearity & Circos Synteny Analyzer
// ============================================================================

type MCScanXRequest struct {
	Collinearity string `json:"collinearity"`
	GFF          string `json:"gff"`
	MinPairs     int    `json:"min_pairs"`
}

type SyntenyChrom struct {
	Name   string `json:"name"`
	Length int    `json:"length"`
	Genes  int    `json:"genes"`
}

type SyntenyBlock struct {
	BlockID     string  `json:"block_id"`
	ChrA        string  `json:"chr_a"`
	StartA      int     `json:"start_a"`
	EndA        int     `json:"end_a"`
	ChrB        string  `json:"chr_b"`
	StartB      int     `json:"start_b"`
	EndB        int     `json:"end_b"`
	Orientation string  `json:"orientation"` // plus | minus
	PairCount   int     `json:"pair_count"`
	Score       float64 `json:"score"`
	EValue      string  `json:"e_value"`
}

type CircosVizData struct {
	Chroms  []SyntenyChrom `json:"chroms"`
	Ribbons []SyntenyBlock `json:"ribbons"`
}

type MCScanXResponse struct {
	Engine       string           `json:"engine"`
	ElapsedMS    float64          `json:"elapsed_ms"`
	BlockCount   int              `json:"block_count"`
	TotalPairs   int              `json:"total_pairs"`
	ChromCount   int              `json:"chrom_count"`
	Blocks       []SyntenyBlock   `json:"blocks"`
	PairMatrix   []map[string]any `json:"pair_matrix"`
	VizType      string           `json:"viz_type"`
	Circos       CircosVizData    `json:"circos"`
	TSV          string           `json:"tsv"`
	PlotChart    string           `json:"plot_chart"`
	PlotCSV      string           `json:"plot_csv"`
}

type geneCoord struct {
	chr   string
	start int
	end   int
}

func parseSyntenyGFF(raw string) (map[string]geneCoord, map[string]int, map[string]int) {
	coords := make(map[string]geneCoord)
	chrMax := make(map[string]int)
	chrGenes := make(map[string]int)
	for _, line := range strings.Split(strings.ReplaceAll(raw, "\r\n", "\n"), "\n") {
		line = strings.TrimSpace(line)
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		cols := strings.Split(line, "\t")
		if len(cols) < 4 {
			cols = strings.Fields(line)
		}
		if len(cols) >= 9 {
			// Standard GFF3: chr src type start end score strand phase attrs
			ft := strings.ToLower(cols[2])
			if ft != "gene" && ft != "mrna" && ft != "transcript" {
				continue
			}
			st, err1 := strconv.Atoi(cols[3])
			en, err2 := strconv.Atoi(cols[4])
			if err1 != nil || err2 != nil {
				continue
			}
			id, _, gid, tid := parseGFFAttrs(cols[8])
			name := id
			if name == "" {
				name = gid
			}
			if name == "" {
				name = tid
			}
			if name == "" {
				continue
			}
			if st > en {
				st, en = en, st
			}
			coords[name] = geneCoord{chr: cols[0], start: st, end: en}
			chrGenes[cols[0]]++
			if en > chrMax[cols[0]] {
				chrMax[cols[0]] = en
			}
		} else if len(cols) >= 4 {
			// MCScanX 4-col .gff: chr gene_id start end
			st, err1 := strconv.Atoi(cols[2])
			en, err2 := strconv.Atoi(cols[3])
			if err1 != nil || err2 != nil {
				continue
			}
			if st > en {
				st, en = en, st
			}
			coords[cols[1]] = geneCoord{chr: cols[0], start: st, end: en}
			chrGenes[cols[0]]++
			if en > chrMax[cols[0]] {
				chrMax[cols[0]] = en
			}
		}
	}
	return coords, chrMax, chrGenes
}

func MCScanXCollinearity(req MCScanXRequest) (MCScanXResponse, error) {
	t0 := time.Now()
	raw := strings.TrimSpace(req.Collinearity)
	if raw == "" {
		return MCScanXResponse{}, errors.New("请提供 MCScanX .collinearity 文件内容或共线性区块表")
	}
	minPairs := req.MinPairs
	if minPairs <= 0 {
		minPairs = 1
	}

	geneMap, chrMax, chrGenes := parseSyntenyGFF(req.GFF)
	var blocks []SyntenyBlock

	lines := strings.Split(strings.ReplaceAll(raw, "\r\n", "\n"), "\n")
	isMCScanX := strings.Contains(raw, "## Alignment")

	if isMCScanX {
		type curBlock struct {
			id      string
			chrA    string
			chrB    string
			orient  string
			score   float64
			evalue  string
			minA    int
			maxA    int
			minB    int
			maxB    int
			pairs   int
			hasPosA bool
			hasPosB bool
		}
		var cur *curBlock
		flush := func() {
			if cur == nil || cur.pairs < minPairs {
				cur = nil
				return
			}
			if !cur.hasPosA {
				cur.minA, cur.maxA = 1, cur.pairs*10000
			}
			if !cur.hasPosB {
				cur.minB, cur.maxB = 1, cur.pairs*10000
			}
			if cur.maxA > chrMax[cur.chrA] {
				chrMax[cur.chrA] = cur.maxA
			}
			if cur.maxB > chrMax[cur.chrB] {
				chrMax[cur.chrB] = cur.maxB
			}
			blocks = append(blocks, SyntenyBlock{
				BlockID:     cur.id,
				ChrA:        cur.chrA,
				StartA:      cur.minA,
				EndA:        cur.maxA,
				ChrB:        cur.chrB,
				StartB:      cur.minB,
				EndB:        cur.maxB,
				Orientation: cur.orient,
				PairCount:   cur.pairs,
				Score:       roundTo(cur.score, 2),
				EValue:      cur.evalue,
			})
			cur = nil
		}

		for _, rawLn := range lines {
			ln := strings.TrimSpace(rawLn)
			if ln == "" {
				continue
			}
			if strings.HasPrefix(ln, "## Alignment") {
				flush()
				// Example: ## Alignment 0: score=540.0 e_value=1.2e-50 N=12 chr1&chr5 plus
				rest := strings.TrimPrefix(ln, "## Alignment")
				colon := strings.IndexByte(rest, ':')
				bid := "0"
				meta := rest
				if colon >= 0 {
					bid = strings.TrimSpace(rest[:colon])
					meta = strings.TrimSpace(rest[colon+1:])
				}
				cb := &curBlock{id: "Block_" + bid, orient: "plus", evalue: "0"}
				for _, tok := range strings.Fields(meta) {
					if strings.HasPrefix(tok, "score=") {
						cb.score, _ = strconv.ParseFloat(strings.TrimPrefix(tok, "score="), 64)
					} else if strings.HasPrefix(tok, "e_value=") {
						cb.evalue = strings.TrimPrefix(tok, "e_value=")
					} else if strings.Contains(tok, "&") {
						parts := strings.SplitN(tok, "&", 2)
						cb.chrA, cb.chrB = parts[0], parts[1]
					} else if tok == "plus" || tok == "minus" {
						cb.orient = tok
					}
				}
				cur = cb
				continue
			}
			if strings.HasPrefix(ln, "#") || cur == nil {
				continue
			}
			// Pair line: "  0-  0:\tgeneA\tgeneB\t  1e-45"
			colon := strings.IndexByte(ln, ':')
			if colon < 0 {
				continue
			}
			fields := strings.Fields(ln[colon+1:])
			if len(fields) < 2 {
				continue
			}
			gA, gB := fields[0], fields[1]
			cur.pairs++
			if cA, ok := geneMap[gA]; ok {
				if cur.chrA == "" {
					cur.chrA = cA.chr
				}
				if !cur.hasPosA || cA.start < cur.minA {
					cur.minA = cA.start
				}
				if !cur.hasPosA || cA.end > cur.maxA {
					cur.maxA = cA.end
				}
				cur.hasPosA = true
			}
			if cB, ok := geneMap[gB]; ok {
				if cur.chrB == "" {
					cur.chrB = cB.chr
				}
				if !cur.hasPosB || cB.start < cur.minB {
					cur.minB = cB.start
				}
				if !cur.hasPosB || cB.end > cur.maxB {
					cur.maxB = cB.end
				}
				cur.hasPosB = true
			}
		}
		flush()
	} else {
		// Direct synteny block table: chrA startA endA chrB startB endB [pairs] [orientation] [score]
		idx := 0
		for _, rawLn := range lines {
			ln := strings.TrimSpace(rawLn)
			if ln == "" || strings.HasPrefix(ln, "#") {
				continue
			}
			cols := strings.Split(ln, "\t")
			if len(cols) < 6 {
				cols = strings.Split(ln, ",")
			}
			if len(cols) < 6 {
				cols = strings.Fields(ln)
			}
			if len(cols) < 6 {
				continue
			}
			sA, e1 := strconv.Atoi(strings.TrimSpace(cols[1]))
			eA, e2 := strconv.Atoi(strings.TrimSpace(cols[2]))
			sB, e3 := strconv.Atoi(strings.TrimSpace(cols[4]))
			eB, e4 := strconv.Atoi(strings.TrimSpace(cols[5]))
			if e1 != nil || e2 != nil || e3 != nil || e4 != nil {
				continue
			}
			if sA > eA {
				sA, eA = eA, sA
			}
			if sB > eB {
				sB, eB = eB, sB
			}
			pairs := 10
			if len(cols) >= 7 {
				if v, err := strconv.Atoi(strings.TrimSpace(cols[6])); err == nil && v > 0 {
					pairs = v
				}
			}
			if pairs < minPairs {
				continue
			}
			orient := "plus"
			if len(cols) >= 8 && strings.ToLower(strings.TrimSpace(cols[7])) == "minus" {
				orient = "minus"
			}
			score := float64(pairs) * 50.0
			if len(cols) >= 9 {
				if v, err := strconv.ParseFloat(strings.TrimSpace(cols[8]), 64); err == nil {
					score = v
				}
			}
			chrA, chrB := strings.TrimSpace(cols[0]), strings.TrimSpace(cols[3])
			if eA > chrMax[chrA] {
				chrMax[chrA] = eA
			}
			if eB > chrMax[chrB] {
				chrMax[chrB] = eB
			}
			blocks = append(blocks, SyntenyBlock{
				BlockID:     fmt.Sprintf("Block_%d", idx),
				ChrA:        chrA,
				StartA:      sA,
				EndA:        eA,
				ChrB:        chrB,
				StartB:      sB,
				EndB:        eB,
				Orientation: orient,
				PairCount:   pairs,
				Score:       roundTo(score, 2),
				EValue:      "0",
			})
			idx++
		}
	}

	if len(blocks) == 0 {
		return MCScanXResponse{}, errors.New("未解析到满足最小基因对数阈值的共线性区块")
	}

	// Collect chromosomes involved
	chrSet := make(map[string]bool)
	totalPairs := 0
	pairCounts := make(map[string]map[string]int)
	for _, b := range blocks {
		chrSet[b.ChrA] = true
		chrSet[b.ChrB] = true
		totalPairs += b.PairCount
		if pairCounts[b.ChrA] == nil {
			pairCounts[b.ChrA] = make(map[string]int)
		}
		if pairCounts[b.ChrB] == nil {
			pairCounts[b.ChrB] = make(map[string]int)
		}
		pairCounts[b.ChrA][b.ChrB] += b.PairCount
		if b.ChrA != b.ChrB {
			pairCounts[b.ChrB][b.ChrA] += b.PairCount
		}
	}

	chrNames := make([]string, 0, len(chrSet))
	for c := range chrSet {
		chrNames = append(chrNames, c)
	}
	sort.Strings(chrNames)

	chroms := make([]SyntenyChrom, 0, len(chrNames))
	for _, c := range chrNames {
		ln := chrMax[c]
		if ln <= 0 {
			ln = 100000
		}
		chroms = append(chroms, SyntenyChrom{Name: c, Length: ln, Genes: chrGenes[c]})
	}

	// Build chromosome-pair density matrix & PlotStudio heatmap CSV
	matrix := make([]map[string]any, 0, len(chrNames))
	var csvBuf strings.Builder
	csvBuf.WriteString("chromosome")
	for _, c := range chrNames {
		csvBuf.WriteByte(',')
		csvBuf.WriteString(c)
	}
	csvBuf.WriteByte('\n')
	for _, cA := range chrNames {
		row := map[string]any{"chromosome": cA}
		csvBuf.WriteString(cA)
		for _, cB := range chrNames {
			cnt := pairCounts[cA][cB]
			row[cB] = cnt
			fmt.Fprintf(&csvBuf, ",%d", cnt)
		}
		csvBuf.WriteByte('\n')
		matrix = append(matrix, row)
	}

	var tsvBuf strings.Builder
	tsvBuf.WriteString("block_id\tchr_a\tstart_a\tend_a\tchr_b\tstart_b\tend_b\torientation\tpair_count\tscore\te_value\n")
	for _, b := range blocks {
		fmt.Fprintf(&tsvBuf, "%s\t%s\t%d\t%d\t%s\t%d\t%d\t%s\t%d\t%.2f\t%s\n",
			b.BlockID, b.ChrA, b.StartA, b.EndA, b.ChrB, b.StartB, b.EndB, b.Orientation, b.PairCount, b.Score, b.EValue)
	}

	return MCScanXResponse{
		Engine:     EngineName,
		ElapsedMS:  roundTo(float64(time.Since(t0).Microseconds())/1000.0, 3),
		BlockCount: len(blocks),
		TotalPairs: totalPairs,
		ChromCount: len(chroms),
		Blocks:     blocks,
		PairMatrix: matrix,
		VizType:    "circos_synteny",
		Circos:     CircosVizData{Chroms: chroms, Ribbons: blocks},
		TSV:        strings.TrimRight(tsvBuf.String(), "\n"),
		PlotChart:  "heatmap",
		PlotCSV:    strings.TrimRight(csvBuf.String(), "\n"),
	}, nil
}

// ============================================================================
// 15. TBtools Ka/Ks Calculator (Exact Nei-Gojobori 1986 + Jukes-Cantor)
// ============================================================================

type KaKsRequest struct {
	CDSFasta     string  `json:"cds_fasta"`
	Pairs        string  `json:"pairs"`         // Optional: "geneA geneB" per line; if empty, pairs adjacent sequences
	MutationRate float64 `json:"mutation_rate"` // Default 6.5e-9 (grass/plant synonymous rate/site/year)
}

type KaKsRow struct {
	Pair          string  `json:"pair"`
	GeneA         string  `json:"gene_a"`
	GeneB         string  `json:"gene_b"`
	CodonsUsed    int     `json:"codons_used"`
	SynSites      float64 `json:"syn_sites"`
	NonsynSites   float64 `json:"nonsyn_sites"`
	SynDiffs      float64 `json:"syn_diffs"`
	NonsynDiffs   float64 `json:"nonsyn_diffs"`
	Ka            float64 `json:"ka"`
	Ks            float64 `json:"ks"`
	KaKs          float64 `json:"ka_ks"`
	DivergenceMya float64 `json:"divergence_mya"`
	Selection     string  `json:"selection"`
}

type KaKsSummary struct {
	MeanKa        float64 `json:"mean_ka"`
	MeanKs        float64 `json:"mean_ks"`
	MeanKaKs      float64 `json:"mean_ka_ks"`
	PurifyingCnt  int     `json:"purifying_count"`
	NeutralCnt    int     `json:"neutral_count"`
	PositiveCnt   int     `json:"positive_count"`
	MutationRate  float64 `json:"mutation_rate"`
}

type KaKsResponse struct {
	Engine    string      `json:"engine"`
	ElapsedMS float64     `json:"elapsed_ms"`
	PairCount int         `json:"pair_count"`
	Summary   KaKsSummary `json:"summary"`
	Rows      []KaKsRow   `json:"rows"`
	TSV       string      `json:"tsv"`
	PlotChart string      `json:"plot_chart"`
	PlotCSV   string      `json:"plot_csv"`
}

var (
	ngSynSites    = map[string]float64{}
	ngNonsynSites = map[string]float64{}
	dnaBases4     = [4]byte{'A', 'C', 'G', 'T'}
)

func init() {
	// Precompute exact Nei-Gojobori (1986) synonymous & nonsynonymous site counts per sense codon
	for codon, aa := range standardCodonTable {
		if aa == '*' {
			continue
		}
		var synFrac float64
		for pos := 0; pos < 3; pos++ {
			synMut := 0
			nonStopMut := 0
			for _, b := range dnaBases4 {
				if b == codon[pos] {
					continue
				}
				var mut [3]byte
				copy(mut[:], codon)
				mut[pos] = b
				mutAA := standardCodonTable[string(mut[:])]
				if mutAA == '*' {
					continue
				}
				nonStopMut++
				if mutAA == aa {
					synMut++
				}
			}
			if nonStopMut > 0 {
				synFrac += float64(synMut) / float64(nonStopMut)
			}
		}
		ngSynSites[codon] = synFrac
		ngNonsynSites[codon] = 3.0 - synFrac
	}
}

func ngCodonDiff(c1, c2 string) (sd, nd float64) {
	if c1 == c2 {
		return 0, 0
	}
	var diffPos []int
	for i := 0; i < 3; i++ {
		if c1[i] != c2[i] {
			diffPos = append(diffPos, i)
		}
	}
	evalPath := func(order []int) (float64, float64, bool) {
		cur := []byte(c1)
		var ps, pn float64
		for _, pos := range order {
			prevAA := standardCodonTable[string(cur)]
			cur[pos] = c2[pos]
			nextAA := standardCodonTable[string(cur)]
			if nextAA == '*' {
				return 0, 0, false
			}
			if prevAA == nextAA {
				ps++
			} else {
				pn++
			}
		}
		return ps, pn, true
	}

	var paths [][]int
	switch len(diffPos) {
	case 1:
		paths = [][]int{{diffPos[0]}}
	case 2:
		paths = [][]int{
			{diffPos[0], diffPos[1]},
			{diffPos[1], diffPos[0]},
		}
	case 3:
		paths = [][]int{
			{0, 1, 2}, {0, 2, 1}, {1, 0, 2},
			{1, 2, 0}, {2, 0, 1}, {2, 1, 0},
		}
	}

	var sumS, sumN float64
	valid := 0
	for _, p := range paths {
		ps, pn, ok := evalPath(p)
		if ok {
			sumS += ps
			sumN += pn
			valid++
		}
	}
	if valid == 0 {
		// All paths hit stop codon: fall back to counting all diffs as nonsynonymous
		return 0, float64(len(diffPos))
	}
	return sumS / float64(valid), sumN / float64(valid)
}

func jc69Correct(p float64) float64 {
	if p <= 0 {
		return 0
	}
	if p >= 0.7499 {
		// Saturated substitution cap for numerical stability
		return 3.0
	}
	return -0.75 * math.Log(1.0-(4.0/3.0)*p)
}

func KaKsCalc(req KaKsRequest) (KaKsResponse, error) {
	t0 := time.Now()
	if strings.TrimSpace(req.CDSFasta) == "" {
		return KaKsResponse{}, errors.New("请提供比对后的同源基因 CDS FASTA 序列")
	}
	records := ParseFASTA(req.CDSFasta)
	if len(records) < 2 {
		return KaKsResponse{}, errors.New("Ka/Ks 计算至少需要 2 条同源 CDS 序列")
	}
	mu := req.MutationRate
	if mu <= 0 {
		mu = 6.5e-9
	}

	recMap := make(map[string]Record, len(records))
	for _, r := range records {
		recMap[r.ID] = r
	}

	type genePair struct {
		a Record
		b Record
	}
	var pairs []genePair
	if strings.TrimSpace(req.Pairs) != "" {
		for _, rawLn := range strings.Split(strings.ReplaceAll(req.Pairs, "\r\n", "\n"), "\n") {
			ln := strings.TrimSpace(rawLn)
			if ln == "" || strings.HasPrefix(ln, "#") {
				continue
			}
			fields := strings.FieldsFunc(ln, func(r rune) bool {
				return r == '\t' || r == ',' || r == ' '
			})
			if len(fields) < 2 {
				continue
			}
			rA, okA := recMap[fields[0]]
			rB, okB := recMap[fields[1]]
			if okA && okB {
				pairs = append(pairs, genePair{a: rA, b: rB})
			}
		}
	} else {
		for i := 0; i+1 < len(records); i += 2 {
			pairs = append(pairs, genePair{a: records[i], b: records[i+1]})
		}
	}
	if len(pairs) == 0 {
		return KaKsResponse{}, errors.New("未匹配到任何有效的同源基因对（请检查基因 ID 与 FASTA 头是否一致）")
	}

	rows := make([]KaKsRow, len(pairs))
	nw := workerCount(len(pairs))
	jobs := make(chan int, len(pairs))
	for i := range pairs {
		jobs <- i
	}
	close(jobs)

	var wg sync.WaitGroup
	for w := 0; w < nw; w++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for idx := range jobs {
				gp := pairs[idx]
				s1 := strings.ToUpper(strings.ReplaceAll(gp.a.Seq, "U", "T"))
				s2 := strings.ToUpper(strings.ReplaceAll(gp.b.Seq, "U", "T"))
				minLen := len(s1)
				if len(s2) < minLen {
					minLen = len(s2)
				}
				var S, N, Sd, Nd float64
				codons := 0
				for i := 0; i+3 <= minLen; i += 3 {
					c1 := s1[i : i+3]
					c2 := s2[i : i+3]
					aa1, ok1 := standardCodonTable[c1]
					aa2, ok2 := standardCodonTable[c2]
					if !ok1 || !ok2 || aa1 == '*' || aa2 == '*' {
						continue
					}
					codons++
					S += 0.5 * (ngSynSites[c1] + ngSynSites[c2])
					N += 0.5 * (ngNonsynSites[c1] + ngNonsynSites[c2])
					ds, dn := ngCodonDiff(c1, c2)
					Sd += ds
					Nd += dn
				}
				pS, pN := 0.0, 0.0
				if S > 0 {
					pS = Sd / S
				}
				if N > 0 {
					pN = Nd / N
				}
				ks := jc69Correct(pS)
				ka := jc69Correct(pN)
				omega := 0.0
				if ks > 1e-9 {
					omega = ka / ks
				} else if ka > 0 {
					omega = 9.999
				}
				divMya := ks / (2.0 * mu * 1e6)
				sel := "Neutral (中性)"
				if ks < 1e-9 && ka < 1e-9 {
					sel = "Identical (无变异)"
				} else if omega < 0.8 {
					sel = "Purifying (负选择)"
				} else if omega > 1.2 {
					sel = "Positive (正选择)"
				}
				rows[idx] = KaKsRow{
					Pair:          gp.a.ID + "_vs_" + gp.b.ID,
					GeneA:         gp.a.ID,
					GeneB:         gp.b.ID,
					CodonsUsed:    codons,
					SynSites:      roundTo(S, 2),
					NonsynSites:   roundTo(N, 2),
					SynDiffs:      roundTo(Sd, 2),
					NonsynDiffs:   roundTo(Nd, 2),
					Ka:            roundTo(ka, 5),
					Ks:            roundTo(ks, 5),
					KaKs:          roundTo(omega, 4),
					DivergenceMya: roundTo(divMya, 2),
					Selection:     sel,
				}
			}
		}()
	}
	wg.Wait()

	var sumKa, sumKs, sumOmega float64
	var pur, neu, pos int
	var tsvBuf, csvBuf strings.Builder
	tsvBuf.WriteString("pair\tgene_a\tgene_b\tcodons\tka\tks\tka_ks\tdivergence_mya\tselection\n")
	csvBuf.WriteString("pair,ks,ka,ka_ks,divergence_mya\n")
	for _, r := range rows {
		sumKa += r.Ka
		sumKs += r.Ks
		sumOmega += r.KaKs
		switch {
		case strings.HasPrefix(r.Selection, "Purifying"):
			pur++
		case strings.HasPrefix(r.Selection, "Positive"):
			pos++
		default:
			neu++
		}
		fmt.Fprintf(&tsvBuf, "%s\t%s\t%s\t%d\t%.5f\t%.5f\t%.4f\t%.2f\t%s\n",
			r.Pair, r.GeneA, r.GeneB, r.CodonsUsed, r.Ka, r.Ks, r.KaKs, r.DivergenceMya, r.Selection)
		fmt.Fprintf(&csvBuf, "%s,%.5f,%.5f,%.4f,%.2f\n",
			strings.ReplaceAll(r.Pair, ",", ";"), r.Ks, r.Ka, r.KaKs, r.DivergenceMya)
	}
	cnt := float64(len(rows))
	return KaKsResponse{
		Engine:    EngineName,
		ElapsedMS: roundTo(float64(time.Since(t0).Microseconds())/1000.0, 3),
		PairCount: len(rows),
		Summary: KaKsSummary{
			MeanKa:       roundTo(sumKa/cnt, 5),
			MeanKs:       roundTo(sumKs/cnt, 5),
			MeanKaKs:     roundTo(sumOmega/cnt, 4),
			PurifyingCnt: pur,
			NeutralCnt:   neu,
			PositiveCnt:  pos,
			MutationRate: mu,
		},
		Rows:      rows,
		TSV:       strings.TrimRight(tsvBuf.String(), "\n"),
		PlotChart: "scatter",
		PlotCSV:   strings.TrimRight(csvBuf.String(), "\n"),
	}, nil
}

// ============================================================================
// 16. TBtools Gene Structure / Domain / Motif Triple Track SVG Data Engine
// ============================================================================

type GeneStructureVizRequest struct {
	GFF3    string `json:"gff3"`
	Domains string `json:"domains"` // gene_id domain_name start_aa end_aa [evalue]
	Motifs  string `json:"motifs"`  // gene_id motif_name start end
	GeneIDs string `json:"gene_ids"`
}

type TrackSpan struct {
	Label string `json:"label"`
	Start int    `json:"start"`
	End   int    `json:"end"`
	Kind  string `json:"kind"` // cds | utr | exon | domain | motif
}

type GeneVisualTrack struct {
	GeneID       string      `json:"gene_id"`
	TranscriptID string      `json:"transcript_id"`
	Chr          string      `json:"chr"`
	Strand       string      `json:"strand"`
	LengthBP     int         `json:"length_bp"`
	ExonCount    int         `json:"exon_count"`
	DomainCount  int         `json:"domain_count"`
	MotifCount   int         `json:"motif_count"`
	CDSBlocks    []TrackSpan `json:"cds_blocks"`
	UTRBlocks    []TrackSpan `json:"utr_blocks"`
	Domains      []TrackSpan `json:"domains"`
	Motifs       []TrackSpan `json:"motifs"`
}

type GeneStructureVizResponse struct {
	Engine      string            `json:"engine"`
	ElapsedMS   float64           `json:"elapsed_ms"`
	GeneCount   int               `json:"gene_count"`
	MaxLengthBP int               `json:"max_length_bp"`
	VizType     string            `json:"viz_type"`
	Genes       []GeneVisualTrack `json:"genes"`
	PlotChart   string            `json:"plot_chart"`
	PlotCSV     string            `json:"plot_csv"`
}

func GeneStructureViz(req GeneStructureVizRequest) (GeneStructureVizResponse, error) {
	t0 := time.Now()
	if strings.TrimSpace(req.GFF3) == "" {
		return GeneStructureVizResponse{}, errors.New("请提供 GFF3 / GTF 基因结构注释文本")
	}

	filterSet := make(map[string]bool)
	for _, tok := range strings.FieldsFunc(req.GeneIDs, func(r rune) bool {
		return r == '\n' || r == '\r' || r == ',' || r == ' ' || r == '\t'
	}) {
		if tok != "" {
			filterSet[tok] = true
		}
	}

	// Parse optional domains (Pfam/HMMER) and motifs (MEME)
	parseHits := func(raw, kind string) map[string][]TrackSpan {
		out := make(map[string][]TrackSpan)
		for _, rawLn := range strings.Split(strings.ReplaceAll(raw, "\r\n", "\n"), "\n") {
			ln := strings.TrimSpace(rawLn)
			if ln == "" || strings.HasPrefix(ln, "#") {
				continue
			}
			cols := strings.Split(ln, "\t")
			if len(cols) < 4 {
				cols = strings.Split(ln, ",")
			}
			if len(cols) < 4 {
				cols = strings.Fields(ln)
			}
			if len(cols) < 4 {
				continue
			}
			st, e1 := strconv.Atoi(strings.TrimSpace(cols[2]))
			en, e2 := strconv.Atoi(strings.TrimSpace(cols[3]))
			if e1 != nil || e2 != nil {
				continue
			}
			if st > en {
				st, en = en, st
			}
			gid := strings.TrimSpace(cols[0])
			out[gid] = append(out[gid], TrackSpan{
				Label: strings.TrimSpace(cols[1]),
				Start: st,
				End:   en,
				Kind:  kind,
			})
		}
		return out
	}
	domainMap := parseHits(req.Domains, "domain")
	motifMap := parseHits(req.Motifs, "motif")

	type txData struct {
		geneID string
		txID   string
		chr    string
		strand string
		minPos int
		maxPos int
		cds    []gffFeature
		utr    []gffFeature
		exons  []gffFeature
	}
	txMap := make(map[string]*txData)
	var txOrder []string

	ensureTx := func(txID, geneID, chr, strand string, st, en int) *txData {
		td, ok := txMap[txID]
		if !ok {
			td = &txData{
				geneID: geneID,
				txID:   txID,
				chr:    chr,
				strand: strand,
				minPos: st,
				maxPos: en,
			}
			txMap[txID] = td
			txOrder = append(txOrder, txID)
		}
		if geneID != "" && td.geneID == td.txID {
			td.geneID = geneID
		}
		if st < td.minPos {
			td.minPos = st
		}
		if en > td.maxPos {
			td.maxPos = en
		}
		return td
	}

	for _, rawLn := range strings.Split(strings.ReplaceAll(req.GFF3, "\r\n", "\n"), "\n") {
		ln := strings.TrimSpace(rawLn)
		if ln == "" || strings.HasPrefix(ln, "#") {
			continue
		}
		cols := strings.Split(ln, "\t")
		if len(cols) < 9 {
			cols = strings.Fields(ln)
			if len(cols) < 9 {
				continue
			}
			cols[8] = strings.Join(cols[8:], " ")
		}
		st, e1 := strconv.Atoi(cols[3])
		en, e2 := strconv.Atoi(cols[4])
		if e1 != nil || e2 != nil {
			continue
		}
		if st > en {
			st, en = en, st
		}
		strand := "+"
		if cols[6] == "-" {
			strand = "-"
		}
		ft := strings.ToLower(cols[2])
		id, parent, gid, tid := parseGFFAttrs(cols[8])
		f := gffFeature{seqID: cols[0], fType: ft, start: st, end: en, strand: strand}

		switch ft {
		case "mrna", "transcript":
			tx := id
			if tx == "" {
				tx = tid
			}
			if tx != "" {
				g := parent
				if g == "" {
					g = gid
				}
				if g == "" {
					g = tx
				}
				ensureTx(tx, g, cols[0], strand, st, en)
			}
		case "cds":
			tx := parent
			if tx == "" {
				tx = tid
			}
			if tx == "" {
				tx = id
			}
			if tx != "" {
				td := ensureTx(tx, gid, cols[0], strand, st, en)
				td.cds = append(td.cds, f)
			}
		case "five_prime_utr", "three_prime_utr", "utr":
			tx := parent
			if tx == "" {
				tx = tid
			}
			if tx != "" {
				td := ensureTx(tx, gid, cols[0], strand, st, en)
				td.utr = append(td.utr, f)
			}
		case "exon":
			tx := parent
			if tx == "" {
				tx = tid
			}
			if tx != "" {
				td := ensureTx(tx, gid, cols[0], strand, st, en)
				td.exons = append(td.exons, f)
			}
		}
	}

	if len(txOrder) == 0 {
		return GeneStructureVizResponse{}, errors.New("未在 GFF3/GTF 中解析到有效转录本结构（mRNA / CDS / exon）")
	}

	tracks := make([]GeneVisualTrack, 0, len(txOrder))
	maxLen := 0
	var csvBuf strings.Builder
	csvBuf.WriteString("gene_id,length_bp,exon_count,domain_count,motif_count\n")

	for _, txID := range txOrder {
		td := txMap[txID]
		gLabel := td.geneID
		if gLabel == "" {
			gLabel = txID
		}
		if len(filterSet) > 0 && !filterSet[txID] && !filterSet[gLabel] {
			continue
		}
		length := td.maxPos - td.minPos + 1
		if length <= 0 {
			length = 1
		}
		if length > maxLen {
			maxLen = length
		}

		normalize := func(list []gffFeature, kind string) []TrackSpan {
			out := make([]TrackSpan, 0, len(list))
			for _, f := range list {
				var relS, relE int
				if td.strand == "+" {
					relS = f.start - td.minPos
					relE = f.end - td.minPos + 1
				} else {
					relS = td.maxPos - f.end
					relE = td.maxPos - f.start + 1
				}
				out = append(out, TrackSpan{Label: kind, Start: relS, End: relE, Kind: kind})
			}
			sort.Slice(out, func(i, j int) bool { return out[i].Start < out[j].Start })
			return out
		}

		cdsSpans := normalize(td.cds, "cds")
		if len(cdsSpans) == 0 && len(td.exons) > 0 {
			cdsSpans = normalize(td.exons, "exon")
		}
		utrSpans := normalize(td.utr, "utr")

		doms := append([]TrackSpan{}, domainMap[txID]...)
		if txID != gLabel {
			doms = append(doms, domainMap[gLabel]...)
		}
		mots := append([]TrackSpan{}, motifMap[txID]...)
		if txID != gLabel {
			mots = append(mots, motifMap[gLabel]...)
		}

		exonCnt := len(td.exons)
		if exonCnt == 0 {
			exonCnt = len(td.cds)
		}

		tracks = append(tracks, GeneVisualTrack{
			GeneID:       gLabel,
			TranscriptID: txID,
			Chr:          td.chr,
			Strand:       td.strand,
			LengthBP:     length,
			ExonCount:    exonCnt,
			DomainCount:  len(doms),
			MotifCount:   len(mots),
			CDSBlocks:    cdsSpans,
			UTRBlocks:    utrSpans,
			Domains:      doms,
			Motifs:       mots,
		})
		fmt.Fprintf(&csvBuf, "%s,%d,%d,%d,%d\n", gLabel, length, exonCnt, len(doms), len(mots))
	}

	return GeneStructureVizResponse{
		Engine:      EngineName,
		ElapsedMS:   roundTo(float64(time.Since(t0).Microseconds())/1000.0, 3),
		GeneCount:   len(tracks),
		MaxLengthBP: maxLen,
		VizType:     "gene_structure",
		Genes:       tracks,
		PlotChart:   "bar",
		PlotCSV:     strings.TrimRight(csvBuf.String(), "\n"),
	}, nil
}

// ============================================================================
// 17. TBtools Fast Parallel Distance Matrix & NJ / UPGMA Phylogenetic Tree
// ============================================================================

type PhyloTreeRequest struct {
	Fasta  string `json:"fasta"`
	Method string `json:"method"` // nj | upgma
	Model  string `json:"model"`  // jc69 | p_dist | poisson
}

type PhyloTreeResponse struct {
	Engine         string           `json:"engine"`
	ElapsedMS      float64          `json:"elapsed_ms"`
	TaxaCount      int              `json:"taxa_count"`
	AlignmentLen   int              `json:"alignment_len"`
	Method         string           `json:"method"`
	Model          string           `json:"model"`
	Newick         string           `json:"newick"`
	DistanceMatrix []map[string]any `json:"distance_matrix"`
	PlotChart      string           `json:"plot_chart"`
	PlotCSV        string           `json:"plot_csv"`
}

func pairwiseDist(s1, s2, model string) float64 {
	n := len(s1)
	if len(s2) < n {
		n = len(s2)
	}
	diff, valid := 0, 0
	for i := 0; i < n; i++ {
		a, b := s1[i], s2[i]
		if a == '-' || b == '-' || a == 'N' || b == 'N' || a == 'X' || b == 'X' {
			continue
		}
		valid++
		if a != b {
			diff++
		}
	}
	if valid == 0 {
		return 0
	}
	p := float64(diff) / float64(valid)
	switch model {
	case "p_dist":
		return p
	case "poisson":
		if p >= 0.95 {
			return 3.0
		}
		return -math.Log(1.0 - p)
	default: // jc69
		return jc69Correct(p)
	}
}

func buildNJNewick(labels []string, dist [][]float64) string {
	n := len(labels)
	active := make([]int, n)
	names := make([]string, n)
	d := make([][]float64, n)
	for i := 0; i < n; i++ {
		active[i] = i
		names[i] = labels[i]
		d[i] = make([]float64, n)
		copy(d[i], dist[i])
	}

	for len(active) > 2 {
		m := len(active)
		r := make([]float64, m)
		for i := 0; i < m; i++ {
			sum := 0.0
			for j := 0; j < m; j++ {
				if i != j {
					sum += d[active[i]][active[j]]
				}
			}
			r[i] = sum
		}

		bestI, bestJ := 0, 1
		bestQ := math.Inf(1)
		for i := 0; i < m; i++ {
			for j := i + 1; j < m; j++ {
				q := float64(m-2)*d[active[i]][active[j]] - r[i] - r[j]
				if q < bestQ {
					bestQ = q
					bestI, bestJ = i, j
				}
			}
		}

		u, v := active[bestI], active[bestJ]
		duv := d[u][v]
		lu := 0.5*duv + (r[bestI]-r[bestJ])/(2.0*float64(m-2))
		lv := duv - lu
		if lu < 0 {
			lu = 0
		}
		if lv < 0 {
			lv = 0
		}

		newIdx := len(names)
		names = append(names, fmt.Sprintf("(%s:%.5f,%s:%.5f)", names[u], lu, names[v], lv))
		newRow := make([]float64, newIdx+1)
		for i := range d {
			d[i] = append(d[i], 0)
		}
		for _, k := range active {
			if k == u || k == v {
				continue
			}
			dk := 0.5 * (d[u][k] + d[v][k] - duv)
			if dk < 0 {
				dk = 0
			}
			newRow[k] = dk
			d[k][newIdx] = dk
		}
		d = append(d, newRow)

		nextActive := make([]int, 0, m-1)
		for _, k := range active {
			if k != u && k != v {
				nextActive = append(nextActive, k)
			}
		}
		nextActive = append(nextActive, newIdx)
		active = nextActive
	}

	u, v := active[0], active[1]
	half := d[u][v] / 2.0
	if half < 0 {
		half = 0
	}
	return fmt.Sprintf("(%s:%.5f,%s:%.5f);", names[u], half, names[v], half)
}

func buildUPGMANewick(labels []string, dist [][]float64) string {
	n := len(labels)
	active := make([]int, n)
	names := make([]string, n)
	sizes := make([]int, n)
	heights := make([]float64, n)
	d := make([][]float64, n)
	for i := 0; i < n; i++ {
		active[i] = i
		names[i] = labels[i]
		sizes[i] = 1
		d[i] = make([]float64, n)
		copy(d[i], dist[i])
	}

	for len(active) > 1 {
		bestI, bestJ := 0, 1
		bestD := math.Inf(1)
		for i := 0; i < len(active); i++ {
			for j := i + 1; j < len(active); j++ {
				val := d[active[i]][active[j]]
				if val < bestD {
					bestD = val
					bestI, bestJ = i, j
				}
			}
		}
		u, v := active[bestI], active[bestJ]
		newH := bestD / 2.0
		lu := math.Max(0, newH-heights[u])
		lv := math.Max(0, newH-heights[v])

		newIdx := len(names)
		names = append(names, fmt.Sprintf("(%s:%.5f,%s:%.5f)", names[u], lu, names[v], lv))
		sizes = append(sizes, sizes[u]+sizes[v])
		heights = append(heights, newH)
		newRow := make([]float64, newIdx+1)
		for i := range d {
			d[i] = append(d[i], 0)
		}
		for _, k := range active {
			if k == u || k == v {
				continue
			}
			dk := (float64(sizes[u])*d[u][k] + float64(sizes[v])*d[v][k]) / float64(sizes[u]+sizes[v])
			newRow[k] = dk
			d[k][newIdx] = dk
		}
		d = append(d, newRow)

		nextActive := make([]int, 0, len(active)-1)
		for _, k := range active {
			if k != u && k != v {
				nextActive = append(nextActive, k)
			}
		}
		nextActive = append(nextActive, newIdx)
		active = nextActive
	}
	return names[active[0]] + ";"
}

func PhyloTree(req PhyloTreeRequest) (PhyloTreeResponse, error) {
	t0 := time.Now()
	if strings.TrimSpace(req.Fasta) == "" {
		return PhyloTreeResponse{}, errors.New("请提供多序列比对后的 FASTA 序列")
	}
	records := ParseFASTA(req.Fasta)
	if len(records) < 3 {
		return PhyloTreeResponse{}, errors.New("构建进化树至少需要 3 条序列")
	}
	method := strings.ToLower(strings.TrimSpace(req.Method))
	if method == "" {
		method = "nj"
	}
	if method != "nj" && method != "upgma" {
		return PhyloTreeResponse{}, fmt.Errorf("不支持的建树方法：%s（可选 nj / upgma）", method)
	}
	model := strings.ToLower(strings.TrimSpace(req.Model))
	if model == "" {
		model = "jc69"
	}

	n := len(records)
	labels := make([]string, n)
	seqs := make([]string, n)
	alignLen := 0
	for i, r := range records {
		labels[i] = r.ID
		seqs[i] = strings.ToUpper(r.Seq)
		if len(seqs[i]) > alignLen {
			alignLen = len(seqs[i])
		}
	}

	dist := make([][]float64, n)
	for i := 0; i < n; i++ {
		dist[i] = make([]float64, n)
	}

	// Parallel pairwise distance computation
	nw := workerCount(n)
	jobs := make(chan int, n)
	for i := 0; i < n; i++ {
		jobs <- i
	}
	close(jobs)
	var wg sync.WaitGroup
	for w := 0; w < nw; w++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for i := range jobs {
				for j := i + 1; j < n; j++ {
					val := roundTo(pairwiseDist(seqs[i], seqs[j], model), 5)
					dist[i][j] = val
					dist[j][i] = val
				}
			}
		}()
	}
	wg.Wait()

	var newick string
	if method == "upgma" {
		newick = buildUPGMANewick(labels, dist)
	} else {
		newick = buildNJNewick(labels, dist)
	}

	mat := make([]map[string]any, 0, n)
	var csvBuf strings.Builder
	csvBuf.WriteString("taxon")
	for _, lb := range labels {
		csvBuf.WriteByte(',')
		csvBuf.WriteString(lb)
	}
	csvBuf.WriteByte('\n')
	for i := 0; i < n; i++ {
		row := map[string]any{"taxon": labels[i]}
		csvBuf.WriteString(labels[i])
		for j := 0; j < n; j++ {
			row[labels[j]] = dist[i][j]
			fmt.Fprintf(&csvBuf, ",%.5f", dist[i][j])
		}
		csvBuf.WriteByte('\n')
		mat = append(mat, row)
	}

	return PhyloTreeResponse{
		Engine:         EngineName,
		ElapsedMS:      roundTo(float64(time.Since(t0).Microseconds())/1000.0, 3),
		TaxaCount:      n,
		AlignmentLen:   alignLen,
		Method:         method,
		Model:          model,
		Newick:         newick,
		DistanceMatrix: mat,
		PlotChart:      "tree",
		PlotCSV:        strings.TrimRight(csvBuf.String(), "\n"),
	}, nil
}
