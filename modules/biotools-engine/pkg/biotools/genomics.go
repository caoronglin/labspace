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

// ---------- 4. Coordinate-based Promoter Extract ----------

type PromoterExtractRequest struct {
	GenomeFasta string `json:"genome_fasta"`
	Coords      string `json:"coords"`
	Upstream    int    `json:"upstream"`
}

type PromoterRecord struct {
	Gene   string `json:"gene"`
	Chr    string `json:"chr"`
	Start  int    `json:"start"`
	End    int    `json:"end"`
	Strand string `json:"strand"`
	Length int    `json:"length"`
	GCPct  float64 `json:"gc_pct"`
}

type PromoterExtractResponse struct {
	Engine    string           `json:"engine"`
	ElapsedMS float64          `json:"elapsed_ms"`
	Count     int              `json:"count"`
	Upstream  int              `json:"upstream"`
	Records   []PromoterRecord `json:"records"`
	Fasta     string           `json:"fasta"`
}

func PromoterExtract(req PromoterExtractRequest) (PromoterExtractResponse, error) {
	t0 := time.Now()
	if strings.TrimSpace(req.GenomeFasta) == "" {
		return PromoterExtractResponse{}, errors.New("请提供染色体/基因组 FASTA")
	}
	if strings.TrimSpace(req.Coords) == "" {
		return PromoterExtractResponse{}, errors.New("请提供基因坐标（chr start end strand gene_id）")
	}
	upstream := req.Upstream
	if upstream <= 0 {
		upstream = 2000
	}
	if upstream > 50000 {
		upstream = 50000
	}

	genome := make(map[string]string)
	for _, r := range ParseFASTA(req.GenomeFasta) {
		genome[r.ID] = r.Seq
	}
	if len(genome) == 0 {
		return PromoterExtractResponse{}, errors.New("未解析到任何参考染色体序列")
	}

	var fastaRecs []Record
	var items []PromoterRecord

	for idx, rawLine := range strings.Split(req.Coords, "\n") {
		line := strings.TrimSpace(rawLine)
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		parts := strings.FieldsFunc(line, func(r rune) bool {
			return r == ' ' || r == '\t' || r == ','
		})
		if len(parts) < 4 {
			continue
		}
		chr := parts[0]
		seq, ok := genome[chr]
		if !ok {
			continue
		}
		gStart, err1 := strconv.Atoi(parts[1])
		gEnd, err2 := strconv.Atoi(parts[2])
		if err1 != nil || err2 != nil {
			continue
		}
		if gStart > gEnd {
			gStart, gEnd = gEnd, gStart
		}
		strand := parts[3]
		if strand != "-" {
			strand = "+"
		}
		gene := fmt.Sprintf("gene_%d", idx+1)
		if len(parts) >= 5 {
			gene = parts[4]
		}

		var pStart, pEnd int
		var sub string
		if strand == "+" {
			pEnd = gStart - 1
			pStart = maxInt(1, gStart-upstream)
			if pEnd < 1 || pStart > len(seq) {
				continue
			}
			if pEnd > len(seq) {
				pEnd = len(seq)
			}
			sub = seq[pStart-1 : pEnd]
		} else {
			pStart = gEnd + 1
			pEnd = minInt(len(seq), gEnd+upstream)
			if pStart > len(seq) || pEnd < pStart {
				continue
			}
			sub = ReverseComplement(seq[pStart-1 : pEnd])
		}

		headerID := fmt.Sprintf("%s_promoter_%s:%d-%d(%s)", gene, chr, pStart, pEnd, strand)
		fastaRecs = append(fastaRecs, Record{ID: headerID, Seq: sub})
		items = append(items, PromoterRecord{
			Gene:   gene,
			Chr:    chr,
			Start:  pStart,
			End:    pEnd,
			Strand: strand,
			Length: len(sub),
			GCPct:  GCPercent(sub),
		})
	}

	if len(items) == 0 {
		return PromoterExtractResponse{}, errors.New("未提取到有效启动子，请检查染色体名称与 1-based 坐标范围")
	}

	return PromoterExtractResponse{
		Engine:    EngineName,
		ElapsedMS: roundTo(float64(time.Since(t0).Microseconds())/1000.0, 3),
		Count:     len(items),
		Upstream:  upstream,
		Records:   items,
		Fasta:     FormatFASTA(fastaRecs, 0),
	}, nil
}

// ---------- 5. TBtools GFF3/GTF Gene Structure, Spliced CDS & Promoter Extractor ----------

type GFF3ExtractRequest struct {
	GenomeFasta string `json:"genome_fasta"`
	GFF3        string `json:"gff3"`
	Mode        string `json:"mode"` // cds | protein | promoter | gene_structure
	Upstream    int    `json:"upstream"`
	GeneIDs     string `json:"gene_ids"`
}

type GeneStructureSummary struct {
	GeneID       string  `json:"gene_id"`
	TranscriptID string  `json:"transcript_id"`
	Chr          string  `json:"chr"`
	Start        int     `json:"start"`
	End          int     `json:"end"`
	Strand       string  `json:"strand"`
	ExonCount    int     `json:"exon_count"`
	CDSLengthBP  int     `json:"cds_length_bp"`
	ProteinAA    int     `json:"protein_aa"`
	GCPct        float64 `json:"gc_pct"`
}

type GFF3ExtractResponse struct {
	Engine     string                 `json:"engine"`
	ElapsedMS  float64                `json:"elapsed_ms"`
	Mode       string                 `json:"mode"`
	Count      int                    `json:"count"`
	Structures []GeneStructureSummary `json:"structures"`
	Fasta      string                 `json:"fasta"`
	PlotChart  string                 `json:"plot_chart"`
	PlotCSV    string                 `json:"plot_csv"`
}

type gffFeature struct {
	seqID   string
	fType   string
	start   int
	end     int
	strand  string
	id      string
	parent  string
	geneID  string
	txID    string
}

func parseGFFAttrs(attr string) (id, parent, geneID, txID string) {
	// Handles both GFF3 (key=value;key2=value2) and GTF (key "value";)
	for _, item := range strings.Split(attr, ";") {
		item = strings.TrimSpace(item)
		if item == "" {
			continue
		}
		var k, v string
		if eq := strings.IndexByte(item, '='); eq > 0 {
			k = strings.ToLower(strings.TrimSpace(item[:eq]))
			v = strings.Trim(strings.TrimSpace(item[eq+1:]), `"`)
		} else if sp := strings.IndexByte(item, ' '); sp > 0 {
			k = strings.ToLower(strings.TrimSpace(item[:sp]))
			v = strings.Trim(strings.TrimSpace(item[sp+1:]), `"`)
		} else {
			continue
		}
		switch k {
		case "id":
			id = v
		case "parent":
			if idx := strings.IndexByte(v, ','); idx > 0 {
				v = v[:idx]
			}
			parent = v
		case "gene_id", "gene":
			geneID = v
		case "transcript_id":
			txID = v
		}
	}
	return
}

func GFF3Extract(req GFF3ExtractRequest) (GFF3ExtractResponse, error) {
	t0 := time.Now()
	if strings.TrimSpace(req.GFF3) == "" {
		return GFF3ExtractResponse{}, errors.New("请提供 GFF3 / GTF 注释文本")
	}
	mode := strings.ToLower(strings.TrimSpace(req.Mode))
	if mode == "" {
		mode = "cds"
	}
	upstream := req.Upstream
	if upstream <= 0 {
		upstream = 2000
	}

	genome := make(map[string]string)
	if strings.TrimSpace(req.GenomeFasta) != "" {
		for _, r := range ParseFASTA(req.GenomeFasta) {
			genome[r.ID] = r.Seq
		}
	}
	if mode != "gene_structure" && len(genome) == 0 {
		return GFF3ExtractResponse{}, errors.New("提取 CDS / 蛋白 / 启动子需要同时提供参考基因组 FASTA")
	}

	filterSet := make(map[string]bool)
	for _, tok := range strings.FieldsFunc(req.GeneIDs, func(r rune) bool {
		return r == '\n' || r == '\r' || r == ',' || r == ' ' || r == '\t'
	}) {
		if tok != "" {
			filterSet[tok] = true
		}
	}

	genes := make(map[string]gffFeature)
	txToGene := make(map[string]string)
	txMeta := make(map[string]gffFeature)
	cdsByTx := make(map[string][]gffFeature)
	exonsByTx := make(map[string][]gffFeature)
	var txOrder []string
	txSeen := make(map[string]bool)

	addTx := func(txID string) {
		if !txSeen[txID] {
			txSeen[txID] = true
			txOrder = append(txOrder, txID)
		}
	}

	for _, rawLine := range strings.Split(req.GFF3, "\n") {
		line := strings.TrimSpace(rawLine)
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		cols := strings.Split(line, "\t")
		if len(cols) < 9 {
			// Tolerate whitespace-separated pasted lines
			cols = strings.Fields(line)
			if len(cols) < 9 {
				continue
			}
			cols[8] = strings.Join(cols[8:], " ")
		}
		start, err1 := strconv.Atoi(cols[3])
		end, err2 := strconv.Atoi(cols[4])
		if err1 != nil || err2 != nil {
			continue
		}
		if start > end {
			start, end = end, start
		}
		strand := cols[6]
		if strand != "-" {
			strand = "+"
		}
		id, parent, geneID, txID := parseGFFAttrs(cols[8])
		ft := gffFeature{
			seqID:  cols[0],
			fType:  strings.ToLower(cols[2]),
			start:  start,
			end:    end,
			strand: strand,
			id:     id,
			parent: parent,
			geneID: geneID,
			txID:   txID,
		}

		switch ft.fType {
		case "gene":
			gid := ft.id
			if gid == "" {
				gid = ft.geneID
			}
			if gid != "" {
				genes[gid] = ft
			}
		case "mrna", "transcript":
			tid := ft.id
			if tid == "" {
				tid = ft.txID
			}
			if tid == "" {
				continue
			}
			gid := ft.parent
			if gid == "" {
				gid = ft.geneID
			}
			if gid == "" {
				gid = tid
			}
			txToGene[tid] = gid
			txMeta[tid] = ft
			addTx(tid)
		case "cds":
			tid := ft.parent
			if tid == "" {
				tid = ft.txID
			}
			if tid == "" {
				tid = ft.geneID
			}
			if tid == "" {
				tid = ft.id
			}
			if tid == "" {
				continue
			}
			cdsByTx[tid] = append(cdsByTx[tid], ft)
			if ft.geneID != "" && txToGene[tid] == "" {
				txToGene[tid] = ft.geneID
			}
			addTx(tid)
		case "exon":
			tid := ft.parent
			if tid == "" {
				tid = ft.txID
			}
			if tid == "" {
				tid = ft.geneID
			}
			if tid == "" {
				continue
			}
			exonsByTx[tid] = append(exonsByTx[tid], ft)
			if ft.geneID != "" && txToGene[tid] == "" {
				txToGene[tid] = ft.geneID
			}
			addTx(tid)
		}
	}

	// If GFF3 only has gene records (e.g. promoter extraction without mRNA/CDS)
	if len(txOrder) == 0 && len(genes) > 0 {
		for gid, gf := range genes {
			txToGene[gid] = gid
			txMeta[gid] = gf
			addTx(gid)
		}
		sort.Strings(txOrder)
	}

	var structures []GeneStructureSummary
	var fastaRecs []Record
	var csvBuf strings.Builder
	csvBuf.WriteString("gene_id,exon_count,cds_length_bp,gc_pct\n")

	for _, tid := range txOrder {
		gid := txToGene[tid]
		if gid == "" {
			gid = tid
		}
		if len(filterSet) > 0 && !filterSet[gid] && !filterSet[tid] {
			continue
		}

		cdsList := cdsByTx[tid]
		exonList := exonsByTx[tid]
		if len(exonList) == 0 {
			exonList = cdsList
		}

		var chr, strand string
		gStart, gEnd := math.MaxInt, 0

		if tm, ok := txMeta[tid]; ok {
			chr, strand, gStart, gEnd = tm.seqID, tm.strand, tm.start, tm.end
		} else if gm, ok := genes[gid]; ok {
			chr, strand, gStart, gEnd = gm.seqID, gm.strand, gm.start, gm.end
		} else if len(cdsList) > 0 {
			chr, strand = cdsList[0].seqID, cdsList[0].strand
			for _, f := range cdsList {
				if f.start < gStart {
					gStart = f.start
				}
				if f.end > gEnd {
					gEnd = f.end
				}
			}
		} else if len(exonList) > 0 {
			chr, strand = exonList[0].seqID, exonList[0].strand
			for _, f := range exonList {
				if f.start < gStart {
					gStart = f.start
				}
				if f.end > gEnd {
					gEnd = f.end
				}
			}
		}
		if chr == "" || gEnd == 0 {
			continue
		}

		// Sort CDS fragments in genomic ascending order, concatenate, and revcomp for '-' strand
		sort.Slice(cdsList, func(i, j int) bool { return cdsList[i].start < cdsList[j].start })
		var cdsSeq strings.Builder
		chrSeq := genome[chr]
		for _, c := range cdsList {
			if chrSeq == "" {
				continue
			}
			s := maxInt(1, c.start)
			e := minInt(len(chrSeq), c.end)
			if s <= e {
				cdsSeq.WriteString(chrSeq[s-1 : e])
			}
		}
		splicedCDS := cdsSeq.String()
		if strand == "-" && splicedCDS != "" {
			splicedCDS = ReverseComplement(splicedCDS)
		}
		prot := ""
		if splicedCDS != "" {
			prot = TranslateDNA(splicedCDS, 0, true)
		}

		cdsLen := len(splicedCDS)
		if cdsLen == 0 {
			for _, c := range cdsList {
				cdsLen += c.end - c.start + 1
			}
		}
		gc := GCPercent(splicedCDS)

		switch mode {
		case "cds":
			if splicedCDS != "" {
				fastaRecs = append(fastaRecs, Record{
					ID:   tid,
					Desc: fmt.Sprintf("gene=%s %s:%d-%d(%s) cds_len=%d", gid, chr, gStart, gEnd, strand, len(splicedCDS)),
					Seq:  splicedCDS,
				})
			}
		case "protein":
			if prot != "" {
				fastaRecs = append(fastaRecs, Record{
					ID:   tid,
					Desc: fmt.Sprintf("gene=%s %s:%d-%d(%s) aa_len=%d", gid, chr, gStart, gEnd, strand, len(prot)),
					Seq:  prot,
				})
			}
		case "promoter":
			if chrSeq != "" {
				var pStart, pEnd int
				var sub string
				if strand == "+" {
					pEnd = gStart - 1
					pStart = maxInt(1, gStart-upstream)
					if pEnd >= 1 && pStart <= len(chrSeq) {
						if pEnd > len(chrSeq) {
							pEnd = len(chrSeq)
						}
						sub = chrSeq[pStart-1 : pEnd]
					}
				} else {
					pStart = gEnd + 1
					pEnd = minInt(len(chrSeq), gEnd+upstream)
					if pStart <= len(chrSeq) && pEnd >= pStart {
						sub = ReverseComplement(chrSeq[pStart-1 : pEnd])
					}
				}
				if sub != "" {
					gc = GCPercent(sub)
					fastaRecs = append(fastaRecs, Record{
						ID:   fmt.Sprintf("%s_promoter", gid),
						Desc: fmt.Sprintf("%s:%d-%d(%s) len=%d", chr, pStart, pEnd, strand, len(sub)),
						Seq:  sub,
					})
				}
			}
		case "gene_structure":
			// summary only
		default:
			return GFF3ExtractResponse{}, fmt.Errorf("不支持的提取模式: %s", mode)
		}

		st := GeneStructureSummary{
			GeneID:       gid,
			TranscriptID: tid,
			Chr:          chr,
			Start:        gStart,
			End:          gEnd,
			Strand:       strand,
			ExonCount:    len(exonList),
			CDSLengthBP:  cdsLen,
			ProteinAA:    len(prot),
			GCPct:        gc,
		}
		structures = append(structures, st)
		fmt.Fprintf(&csvBuf, "%s,%d,%d,%.2f\n", gid, st.ExonCount, st.CDSLengthBP, st.GCPct)
	}

	if len(structures) == 0 {
		return GFF3ExtractResponse{}, errors.New("未从 GFF3/GTF 中解析出有效基因/转录本结构")
	}

	return GFF3ExtractResponse{
		Engine:     EngineName,
		ElapsedMS:  roundTo(float64(time.Since(t0).Microseconds())/1000.0, 3),
		Mode:       mode,
		Count:      len(structures),
		Structures: structures,
		Fasta:      FormatFASTA(fastaRecs, 0),
		PlotChart:  "bar",
		PlotCSV:    strings.TrimRight(csvBuf.String(), "\n"),
	}, nil
}

// ---------- 6. Parallel IUPAC Cis-Element / Motif Scanner ----------

type MotifScanRequest struct {
	Fasta       string `json:"fasta"`
	Motifs      string `json:"motifs"`
	BothStrands bool   `json:"both_strands"`
}

type MotifHit struct {
	Sequence string `json:"sequence"`
	Motif    string `json:"motif"`
	Pattern  string `json:"pattern"`
	Strand   string `json:"strand"`
	Start    int    `json:"start"`
	End      int    `json:"end"`
	Matched  string `json:"matched"`
}

type MotifScanResponse struct {
	Engine    string           `json:"engine"`
	ElapsedMS float64          `json:"elapsed_ms"`
	Sequences int              `json:"sequences"`
	Motifs    int              `json:"motifs"`
	TotalHits int              `json:"total_hits"`
	Hits      []MotifHit       `json:"hits"`
	Matrix    []map[string]any `json:"matrix"`
	PlotChart string           `json:"plot_chart"`
	PlotCSV   string           `json:"plot_csv"`
}

var iupacBitmask = [256]uint8{}

func init() {
	// A=1, C=2, G=4, T/U=8
	m := map[byte]uint8{
		'A': 1, 'C': 2, 'G': 4, 'T': 8, 'U': 8,
		'R': 1 | 4, 'Y': 2 | 8, 'S': 2 | 4, 'W': 1 | 8,
		'K': 4 | 8, 'M': 1 | 2,
		'B': 2 | 4 | 8, 'D': 1 | 4 | 8, 'H': 1 | 2 | 8, 'V': 1 | 2 | 4,
		'N': 1 | 2 | 4 | 8,
	}
	for k, v := range m {
		iupacBitmask[k] = v
		iupacBitmask[k+32] = v
	}
}

func matchIUPACAt(seq string, pos int, patMask []uint8) bool {
	for j, pm := range patMask {
		sb := iupacBitmask[seq[pos+j]]
		// Subset inclusion: every base represented by sequence char must be permitted by pattern mask.
		// Prevents 'N' in target sequence from falsely matching concrete motif bases like 'T' or 'A'.
		if sb == 0 || (sb&pm) != sb {
			return false
		}
	}
	return true
}

func MotifScan(req MotifScanRequest) (MotifScanResponse, error) {
	t0 := time.Now()
	if strings.TrimSpace(req.Fasta) == "" {
		return MotifScanResponse{}, errors.New("请提供待扫描的 FASTA 序列")
	}
	records := ParseFASTA(req.Fasta)
	if len(records) == 0 {
		return MotifScanResponse{}, errors.New("未解析到任何 FASTA 序列")
	}

	type motifSpec struct {
		name    string
		pattern string
		mask    []uint8
		rcMask  []uint8
	}
	var specs []motifSpec
	for idx, rawLine := range strings.Split(req.Motifs, "\n") {
		line := strings.TrimSpace(rawLine)
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		parts := strings.Fields(line)
		name := fmt.Sprintf("motif_%d", idx+1)
		pat := strings.ToUpper(parts[0])
		if len(parts) >= 2 {
			name = parts[0]
			pat = strings.ToUpper(parts[1])
		}
		mask := make([]uint8, len(pat))
		valid := len(pat) > 0
		for i := 0; i < len(pat); i++ {
			b := iupacBitmask[pat[i]]
			if b == 0 {
				valid = false
				break
			}
			mask[i] = b
		}
		if !valid {
			continue
		}
		rc := ReverseComplement(pat)
		rcMask := make([]uint8, len(rc))
		for i := 0; i < len(rc); i++ {
			rcMask[i] = iupacBitmask[rc[i]]
		}
		specs = append(specs, motifSpec{name: name, pattern: pat, mask: mask, rcMask: rcMask})
	}
	if len(specs) == 0 {
		return MotifScanResponse{}, errors.New("请提供至少一条合法的 IUPAC Motif（如 TATA_box TATAWAW）")
	}

	// Parallel scan across sequences with goroutine workers
	type seqScanOut struct {
		hits   []MotifHit
		counts []int
	}
	perSeq := make([]seqScanOut, len(records))
	nw := workerCount(len(records))
	jobs := make(chan int, len(records))
	for i := range records {
		jobs <- i
	}
	close(jobs)

	var wg sync.WaitGroup
	for w := 0; w < nw; w++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for idx := range jobs {
				rec := records[idx]
				seq := rec.Seq
				counts := make([]int, len(specs))
				var localHits []MotifHit
				for mIdx, sp := range specs {
					mlen := len(sp.mask)
					if len(seq) < mlen {
						continue
					}
					for pos := 0; pos <= len(seq)-mlen; pos++ {
						if matchIUPACAt(seq, pos, sp.mask) {
							counts[mIdx]++
							if len(localHits) < 500 {
								localHits = append(localHits, MotifHit{
									Sequence: rec.ID,
									Motif:    sp.name,
									Pattern:  sp.pattern,
									Strand:   "+",
									Start:    pos + 1,
									End:      pos + mlen,
									Matched:  seq[pos : pos+mlen],
								})
							}
						} else if req.BothStrands && matchIUPACAt(seq, pos, sp.rcMask) {
							counts[mIdx]++
							if len(localHits) < 500 {
								localHits = append(localHits, MotifHit{
									Sequence: rec.ID,
									Motif:    sp.name,
									Pattern:  sp.pattern,
									Strand:   "-",
									Start:    pos + 1,
									End:      pos + mlen,
									Matched:  seq[pos : pos+mlen],
								})
							}
						}
					}
				}
				perSeq[idx] = seqScanOut{hits: localHits, counts: counts}
			}
		}()
	}
	wg.Wait()

	var allHits []MotifHit
	matrix := make([]map[string]any, 0, len(records))
	var csvBuf strings.Builder
	csvBuf.WriteString("sequence")
	for _, sp := range specs {
		csvBuf.WriteByte(',')
		csvBuf.WriteString(sp.name)
	}
	csvBuf.WriteByte('\n')

	totalHits := 0
	for i, r := range records {
		row := map[string]any{"sequence": r.ID}
		csvBuf.WriteString(r.ID)
		for mIdx, sp := range specs {
			c := perSeq[i].counts[mIdx]
			totalHits += c
			row[sp.name] = c
			fmt.Fprintf(&csvBuf, ",%d", c)
		}
		csvBuf.WriteByte('\n')
		matrix = append(matrix, row)
		for _, h := range perSeq[i].hits {
			if len(allHits) < 500 {
				allHits = append(allHits, h)
			}
		}
	}

	return MotifScanResponse{
		Engine:    EngineName,
		ElapsedMS: roundTo(float64(time.Since(t0).Microseconds())/1000.0, 3),
		Sequences: len(records),
		Motifs:    len(specs),
		TotalHits: totalHits,
		Hits:      allHits,
		Matrix:    matrix,
		PlotChart: "heatmap",
		PlotCSV:   strings.TrimRight(csvBuf.String(), "\n"),
	}, nil
}

// ---------- 7. TBtools Batch Protein Physicochemical Calculator ----------

type ProteinBatchRequest struct {
	Fasta string `json:"fasta"`
}

type ProteinParamRow struct {
	ID              string  `json:"id"`
	LengthAA        int     `json:"length_aa"`
	MWDa            float64 `json:"mw_da"`
	MWkDa           float64 `json:"mw_kda"`
	TheoreticalPI   float64 `json:"theoretical_pi"`
	GRAVY           float64 `json:"gravy"`
	AliphaticIndex  float64 `json:"aliphatic_index"`
	Aromaticity     float64 `json:"aromaticity"`
	ExtCoeffReduced int     `json:"ext_coeff_reduced"`
	ExtCoeffCystine int     `json:"ext_coeff_cystine"`
	NetChargePH7    float64 `json:"net_charge_ph7"`
}

type ProteinBatchResponse struct {
	Engine    string            `json:"engine"`
	ElapsedMS float64           `json:"elapsed_ms"`
	Count     int               `json:"count"`
	Proteins  []ProteinParamRow `json:"proteins"`
	PlotChart string            `json:"plot_chart"`
	PlotCSV   string            `json:"plot_csv"`
}

// Average residue molecular weights (Da, water-subtracted)
var aaMW = map[byte]float64{
	'A': 71.0788, 'R': 156.1875, 'N': 114.1038, 'D': 115.0886,
	'C': 103.1388, 'E': 129.1155, 'Q': 128.1307, 'G': 57.0519,
	'H': 137.1411, 'I': 113.1594, 'L': 113.1594, 'K': 128.1741,
	'M': 131.1926, 'F': 147.1766, 'P': 97.1167, 'S': 87.0782,
	'T': 101.1051, 'W': 186.2132, 'Y': 163.1760, 'V': 99.1326,
}

// Kyte-Doolittle hydropathy values
var kyteDoolittle = map[byte]float64{
	'A': 1.8, 'R': -4.5, 'N': -3.5, 'D': -3.5, 'C': 2.5,
	'E': -3.5, 'Q': -3.5, 'G': -0.4, 'H': -3.2, 'I': 4.5,
	'L': 3.8, 'K': -3.9, 'M': 1.9, 'F': 2.8, 'P': -1.6,
	'S': -0.8, 'T': -0.7, 'W': -0.9, 'Y': -1.3, 'V': 4.2,
}

// Bjellqvist / ExPASy pKa table for theoretical pI
func proteinChargeAtPH(counts [256]int, nTerm, cTerm byte, pH float64) float64 {
	pkaN := 7.5
	switch nTerm {
	case 'M':
		pkaN = 7.0
	case 'A':
		pkaN = 7.59
	case 'S':
		pkaN = 6.93
	case 'T':
		pkaN = 6.82
	case 'V':
		pkaN = 7.44
	case 'E':
		pkaN = 7.70
	case 'P':
		pkaN = 8.36
	}
	pkaC := 3.55
	if cTerm == 'D' {
		pkaC = 4.55
	} else if cTerm == 'E' {
		pkaC = 4.75
	}

	pos := math.Pow(10, pkaN-pH)/(math.Pow(10, pkaN-pH)+1.0) +
		float64(counts['K'])*math.Pow(10, 10.0-pH)/(math.Pow(10, 10.0-pH)+1.0) +
		float64(counts['R'])*math.Pow(10, 12.0-pH)/(math.Pow(10, 12.0-pH)+1.0) +
		float64(counts['H'])*math.Pow(10, 5.98-pH)/(math.Pow(10, 5.98-pH)+1.0)

	neg := math.Pow(10, pH-pkaC)/(math.Pow(10, pH-pkaC)+1.0) +
		float64(counts['D'])*math.Pow(10, pH-4.05)/(math.Pow(10, pH-4.05)+1.0) +
		float64(counts['E'])*math.Pow(10, pH-4.45)/(math.Pow(10, pH-4.45)+1.0) +
		float64(counts['C'])*math.Pow(10, pH-9.0)/(math.Pow(10, pH-9.0)+1.0) +
		float64(counts['Y'])*math.Pow(10, pH-10.0)/(math.Pow(10, pH-10.0)+1.0)

	return pos - neg
}

func computeProteinParam(rec Record) (ProteinParamRow, bool) {
	var clean []byte
	for i := 0; i < len(rec.Seq); i++ {
		c := rec.Seq[i]
		if c == '*' || c == '-' {
			continue
		}
		if _, ok := aaMW[c]; ok {
			clean = append(clean, c)
		}
	}
	n := len(clean)
	if n == 0 {
		return ProteinParamRow{}, false
	}

	var counts [256]int
	mw := 18.01528 // H2O
	gravySum := 0.0
	for _, aa := range clean {
		counts[aa]++
		mw += aaMW[aa]
		gravySum += kyteDoolittle[aa]
	}

	// Bisection for theoretical pI in [0, 14]
	lo, hi := 0.0, 14.0
	for iter := 0; iter < 40; iter++ {
		mid := 0.5 * (lo + hi)
		if proteinChargeAtPH(counts, clean[0], clean[n-1], mid) > 0 {
			lo = mid
		} else {
			hi = mid
		}
	}
	pi := 0.5 * (lo + hi)
	charge7 := proteinChargeAtPH(counts, clean[0], clean[n-1], 7.0)

	// Ikai (1980) Aliphatic index = X(Ala) + 2.9*X(Val) + 3.9*(X(Ile)+X(Leu))
	nf := float64(n)
	aliphatic := (float64(counts['A'])/nf + 2.9*float64(counts['V'])/nf + 3.9*float64(counts['I']+counts['L'])/nf) * 100.0
	arom := float64(counts['F']+counts['W']+counts['Y']) / nf

	// Pace et al. (1995) Molar extinction coefficient at 280 nm
	extRed := counts['W']*5500 + counts['Y']*1490
	extCys := extRed + (counts['C']/2)*125

	return ProteinParamRow{
		ID:              rec.ID,
		LengthAA:        n,
		MWDa:            roundTo(mw, 2),
		MWkDa:           roundTo(mw/1000.0, 3),
		TheoreticalPI:   roundTo(pi, 2),
		GRAVY:           roundTo(gravySum/nf, 3),
		AliphaticIndex:  roundTo(aliphatic, 2),
		Aromaticity:     roundTo(arom, 3),
		ExtCoeffReduced: extRed,
		ExtCoeffCystine: extCys,
		NetChargePH7:    roundTo(charge7, 2),
	}, true
}

func ProteinBatch(req ProteinBatchRequest) (ProteinBatchResponse, error) {
	t0 := time.Now()
	if strings.TrimSpace(req.Fasta) == "" {
		return ProteinBatchResponse{}, errors.New("请提供蛋白质 FASTA 序列")
	}
	records := ParseFASTA(req.Fasta)
	if len(records) == 0 {
		return ProteinBatchResponse{}, errors.New("未解析到任何蛋白记录")
	}

	rows := make([]ProteinParamRow, len(records))
	valid := make([]bool, len(records))

	nw := workerCount(len(records))
	jobs := make(chan int, len(records))
	for i := range records {
		jobs <- i
	}
	close(jobs)

	var wg sync.WaitGroup
	for w := 0; w < nw; w++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for idx := range jobs {
				if row, ok := computeProteinParam(records[idx]); ok {
					rows[idx] = row
					valid[idx] = true
				}
			}
		}()
	}
	wg.Wait()

	out := make([]ProteinParamRow, 0, len(records))
	var csvBuf strings.Builder
	csvBuf.WriteString("id,length_aa,mw_kda,theoretical_pi,gravy,aliphatic_index\n")
	for i, ok := range valid {
		if !ok {
			continue
		}
		out = append(out, rows[i])
		fmt.Fprintf(&csvBuf, "%s,%d,%.3f,%.2f,%.3f,%.2f\n",
			rows[i].ID, rows[i].LengthAA, rows[i].MWkDa, rows[i].TheoreticalPI, rows[i].GRAVY, rows[i].AliphaticIndex)
	}
	if len(out) == 0 {
		return ProteinBatchResponse{}, errors.New("输入序列中不含有效标准氨基酸残基")
	}

	return ProteinBatchResponse{
		Engine:    EngineName,
		ElapsedMS: roundTo(float64(time.Since(t0).Microseconds())/1000.0, 3),
		Count:     len(out),
		Proteins:  out,
		PlotChart: "scatter",
		PlotCSV:   strings.TrimRight(csvBuf.String(), "\n"),
	}, nil
}
