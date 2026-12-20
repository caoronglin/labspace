// Package biotools implements LabSpace's native Golang bioinformatics compute engine.
//
// Benchmarked against Java TBtools, every routine here is pure Go (zero JVM,
// zero CGO, zero external dependencies) with goroutine parallelism for batch
// FASTA, GFF3/GTF, promoter/motif, protein physicochemical, Venn, GO/KEGG ORA,
// expression normalization, and BioXMD structural/trajectory workflows.
package biotools

import (
	"errors"
	"fmt"
	"math"
	"runtime"
	"sort"
	"strings"
	"time"
)

const EngineName = "labgo-golang"

// Record represents a single FASTA entry.
type Record struct {
	ID   string
	Desc string
	Seq  string
}

// ParseFASTA parses raw FASTA text (also tolerates a single headerless sequence).
func ParseFASTA(text string) []Record {
	var records []Record
	var curID, curDesc string
	var buf strings.Builder

	flush := func() {
		if curID != "" || buf.Len() > 0 {
			id := curID
			if id == "" {
				id = "seq1"
			}
			records = append(records, Record{
				ID:   id,
				Desc: curDesc,
				Seq:  buf.String(),
			})
		}
		curID = ""
		curDesc = ""
		buf.Reset()
	}

	for _, rawLine := range strings.Split(text, "\n") {
		line := strings.TrimSpace(rawLine)
		if line == "" {
			continue
		}
		if strings.HasPrefix(line, ">") {
			flush()
			header := strings.TrimSpace(line[1:])
			if header == "" {
				curID = fmt.Sprintf("seq%d", len(records)+1)
				continue
			}
			fields := strings.Fields(header)
			curID = fields[0]
			if len(fields) > 1 {
				curDesc = strings.TrimSpace(header[len(curID):])
			}
			continue
		}
		// Keep non-whitespace characters, uppercase
		for i := 0; i < len(line); i++ {
			c := line[i]
			if c == ' ' || c == '\t' || c == '\r' {
				continue
			}
			if c >= 'a' && c <= 'z' {
				c -= 32
			}
			buf.WriteByte(c)
		}
	}
	flush()
	return records
}

// FormatFASTA wraps sequences to wrapWidth (<=0 disables wrapping).
func FormatFASTA(records []Record, wrapWidth int) string {
	var b strings.Builder
	for idx, rec := range records {
		if idx > 0 {
			b.WriteByte('\n')
		}
		b.WriteByte('>')
		b.WriteString(rec.ID)
		if rec.Desc != "" {
			b.WriteByte(' ')
			b.WriteString(rec.Desc)
		}
		b.WriteByte('\n')
		if wrapWidth <= 0 || len(rec.Seq) <= wrapWidth {
			b.WriteString(rec.Seq)
		} else {
			for i := 0; i < len(rec.Seq); i += wrapWidth {
				end := i + wrapWidth
				if end > len(rec.Seq) {
					end = len(rec.Seq)
				}
				if i > 0 {
					b.WriteByte('\n')
				}
				b.WriteString(rec.Seq[i:end])
			}
		}
	}
	return b.String()
}

var iupacComp = [256]byte{}

func init() {
	for i := range iupacComp {
		iupacComp[i] = byte(i)
	}
	pairs := [][2]byte{
		{'A', 'T'}, {'T', 'A'}, {'U', 'A'},
		{'C', 'G'}, {'G', 'C'},
		{'R', 'Y'}, {'Y', 'R'},
		{'K', 'M'}, {'M', 'K'},
		{'B', 'V'}, {'V', 'B'},
		{'D', 'H'}, {'H', 'D'},
		{'S', 'S'}, {'W', 'W'}, {'N', 'N'},
	}
	for _, p := range pairs {
		iupacComp[p[0]] = p[1]
		iupacComp[p[0]+32] = p[1] + 32
	}
}

// ReverseComplement computes the IUPAC-aware DNA reverse complement.
func ReverseComplement(seq string) string {
	n := len(seq)
	out := make([]byte, n)
	for i := 0; i < n; i++ {
		out[n-1-i] = iupacComp[seq[i]]
	}
	return string(out)
}

var standardCodonTable = map[string]byte{
	"TTT": 'F', "TTC": 'F', "TTA": 'L', "TTG": 'L',
	"TCT": 'S', "TCC": 'S', "TCA": 'S', "TCG": 'S',
	"TAT": 'Y', "TAC": 'Y', "TAA": '*', "TAG": '*',
	"TGT": 'C', "TGC": 'C', "TGA": '*', "TGG": 'W',
	"CTT": 'L', "CTC": 'L', "CTA": 'L', "CTG": 'L',
	"CCT": 'P', "CCC": 'P', "CCA": 'P', "CCG": 'P',
	"CAT": 'H', "CAC": 'H', "CAA": 'Q', "CAG": 'Q',
	"CGT": 'R', "CGC": 'R', "CGA": 'R', "CGG": 'R',
	"ATT": 'I', "ATC": 'I', "ATA": 'I', "ATG": 'M',
	"ACT": 'T', "ACC": 'T', "ACA": 'T', "ACG": 'T',
	"AAT": 'N', "AAC": 'N', "AAA": 'K', "AAG": 'K',
	"AGT": 'S', "AGC": 'S', "AGA": 'R', "AGG": 'R',
	"GTT": 'V', "GTC": 'V', "GTA": 'V', "GTG": 'V',
	"GCT": 'A', "GCC": 'A', "GCA": 'A', "GCG": 'A',
	"GAT": 'D', "GAC": 'D', "GAA": 'E', "GAG": 'E',
	"GGT": 'G', "GGC": 'G', "GGA": 'G', "GGG": 'G',
}

// TranslateDNA translates a DNA/RNA sequence starting at 0-based frame (0, 1, 2).
func TranslateDNA(seq string, frame int, stopAtFirst bool) string {
	if frame < 0 || frame > 2 {
		frame = 0
	}
	clean := strings.ReplaceAll(strings.ToUpper(seq), "U", "T")
	if len(clean) <= frame {
		return ""
	}
	var out strings.Builder
	out.Grow((len(clean) - frame) / 3)
	for i := frame; i+3 <= len(clean); i += 3 {
		aa, ok := standardCodonTable[clean[i:i+3]]
		if !ok {
			aa = 'X'
		}
		if stopAtFirst && aa == '*' {
			break
		}
		out.WriteByte(aa)
	}
	return out.String()
}

// GCPercent computes GC percentage over A/C/G/T/U/N bases.
func GCPercent(seq string) float64 {
	if len(seq) == 0 {
		return 0
	}
	var gc, total int
	for i := 0; i < len(seq); i++ {
		switch seq[i] {
		case 'G', 'C', 'g', 'c':
			gc++
			total++
		case 'A', 'T', 'U', 'a', 't', 'u', 'N', 'n':
			total++
		}
	}
	if total == 0 {
		return 0
	}
	return roundTo(float64(gc)*100.0/float64(total), 2)
}

func roundTo(val float64, decimals int) float64 {
	pow := math.Pow(10, float64(decimals))
	return math.Round(val*pow) / pow
}

// ---------- 1. FASTA Extract / Exclude / Batch Rename ----------

type FastaExtractRequest struct {
	Fasta   string `json:"fasta"`
	IDs     string `json:"ids"`
	Exclude bool   `json:"exclude"`
}

type FastaExtractResponse struct {
	Engine         string   `json:"engine"`
	ElapsedMS      float64  `json:"elapsed_ms"`
	TotalInput     int      `json:"total_input"`
	ExtractedCount int      `json:"extracted_count"`
	MissingIDs     []string `json:"missing_ids"`
	Fasta          string   `json:"fasta"`
}

func FastaExtract(req FastaExtractRequest) (FastaExtractResponse, error) {
	t0 := time.Now()
	if strings.TrimSpace(req.Fasta) == "" {
		return FastaExtractResponse{}, errors.New("请提供有效的 FASTA 序列")
	}
	records := ParseFASTA(req.Fasta)
	if len(records) == 0 {
		return FastaExtractResponse{}, errors.New("未解析到任何 FASTA 记录")
	}

	renameMap := make(map[string]string)
	var orderedIDs []string
	seenOrder := make(map[string]bool)

	for _, rawLine := range strings.Split(req.IDs, "\n") {
		line := strings.TrimSpace(rawLine)
		if line == "" {
			continue
		}
		// Allow comma-separated IDs on a single line when no rename pair is given
		if strings.Contains(line, ",") && !strings.ContainsAny(line, " \t") {
			for _, tok := range strings.Split(line, ",") {
				id := strings.TrimSpace(tok)
				if id == "" {
					continue
				}
				if !seenOrder[id] {
					seenOrder[id] = true
					orderedIDs = append(orderedIDs, id)
				}
				renameMap[id] = id
			}
			continue
		}
		parts := strings.Fields(line)
		oldID := parts[0]
		newID := oldID
		if len(parts) >= 2 {
			newID = parts[1]
		}
		if !seenOrder[oldID] {
			seenOrder[oldID] = true
			orderedIDs = append(orderedIDs, oldID)
		}
		renameMap[oldID] = newID
	}

	recMap := make(map[string]Record, len(records))
	for _, r := range records {
		recMap[r.ID] = r
	}

	var selected []Record
	missing := []string{}
	if req.Exclude {
		for _, r := range records {
			if _, drop := renameMap[r.ID]; !drop {
				selected = append(selected, r)
			}
		}
	} else {
		for _, id := range orderedIDs {
			r, ok := recMap[id]
			if !ok {
				missing = append(missing, id)
				continue
			}
			selected = append(selected, Record{
				ID:   renameMap[id],
				Desc: "",
				Seq:  r.Seq,
			})
		}
	}

	return FastaExtractResponse{
		Engine:         EngineName,
		ElapsedMS:      roundTo(float64(time.Since(t0).Microseconds())/1000.0, 3),
		TotalInput:     len(records),
		ExtractedCount: len(selected),
		MissingIDs:     missing,
		Fasta:          FormatFASTA(selected, 0),
	}, nil
}

// ---------- 2. FASTA Assembly Stats (N50/L50/N90/L90) ----------

type FastaStatsRequest struct {
	Fasta string `json:"fasta"`
}

type FastaSeqStat struct {
	ID     string  `json:"id"`
	Length int     `json:"length"`
	GCPct  float64 `json:"gc_pct"`
	NCount int     `json:"n_count"`
}

type FastaStatsResponse struct {
	Engine    string         `json:"engine"`
	ElapsedMS float64        `json:"elapsed_ms"`
	Count     int            `json:"count"`
	TotalBP   int            `json:"total_bp"`
	MinLen    int            `json:"min_len"`
	MaxLen    int            `json:"max_len"`
	MeanLen   float64        `json:"mean_len"`
	N50       int            `json:"n50"`
	L50       int            `json:"l50"`
	N90       int            `json:"n90"`
	L90       int            `json:"l90"`
	GCPct     float64        `json:"gc_pct"`
	Records   []FastaSeqStat `json:"records"`
	PlotChart string         `json:"plot_chart"`
	PlotCSV   string         `json:"plot_csv"`
}

func FastaStats(req FastaStatsRequest) (FastaStatsResponse, error) {
	t0 := time.Now()
	if strings.TrimSpace(req.Fasta) == "" {
		return FastaStatsResponse{}, errors.New("请提供有效的 FASTA 序列")
	}
	records := ParseFASTA(req.Fasta)
	if len(records) == 0 {
		return FastaStatsResponse{}, errors.New("未解析到任何 FASTA 记录")
	}

	lengths := make([]int, len(records))
	stats := make([]FastaSeqStat, len(records))
	var totalBP, totalGC int

	for i, r := range records {
		l := len(r.Seq)
		lengths[i] = l
		totalBP += l
		var gc, nCount int
		for j := 0; j < l; j++ {
			switch r.Seq[j] {
			case 'G', 'C':
				gc++
			case 'N':
				nCount++
			}
		}
		totalGC += gc
		gcPct := 0.0
		if l > 0 {
			gcPct = roundTo(float64(gc)*100.0/float64(l), 2)
		}
		stats[i] = FastaSeqStat{
			ID:     r.ID,
			Length: l,
			GCPct:  gcPct,
			NCount: nCount,
		}
	}

	sorted := append([]int(nil), lengths...)
	sort.Slice(sorted, func(i, j int) bool { return sorted[i] > sorted[j] })

	nx := func(frac float64) (int, int) {
		target := float64(totalBP) * frac
		acc := 0
		for i, l := range sorted {
			acc += l
			if float64(acc) >= target {
				return l, i + 1
			}
		}
		if len(sorted) == 0 {
			return 0, 0
		}
		return sorted[len(sorted)-1], len(sorted)
	}
	n50, l50 := nx(0.5)
	n90, l90 := nx(0.9)

	var csvBuf strings.Builder
	csvBuf.WriteString("id,length,gc_pct\n")
	limit := len(stats)
	if limit > 100 {
		limit = 100
	}
	for i := 0; i < limit; i++ {
		fmt.Fprintf(&csvBuf, "%s,%d,%.2f\n", stats[i].ID, stats[i].Length, stats[i].GCPct)
	}

	gcTotal := 0.0
	if totalBP > 0 {
		gcTotal = roundTo(float64(totalGC)*100.0/float64(totalBP), 2)
	}

	return FastaStatsResponse{
		Engine:    EngineName,
		ElapsedMS: roundTo(float64(time.Since(t0).Microseconds())/1000.0, 3),
		Count:     len(records),
		TotalBP:   totalBP,
		MinLen:    sorted[len(sorted)-1],
		MaxLen:    sorted[0],
		MeanLen:   roundTo(float64(totalBP)/float64(len(records)), 2),
		N50:       n50,
		L50:       l50,
		N90:       n90,
		L90:       l90,
		GCPct:     gcTotal,
		Records:   stats,
		PlotChart: "bar",
		PlotCSV:   strings.TrimRight(csvBuf.String(), "\n"),
	}, nil
}

// ---------- 3. TBtools Fasta Manipulate (Batch Transform / Dedup / Sort / Filter) ----------

type FastaManipulateRequest struct {
	Fasta      string  `json:"fasta"`
	Operation  string  `json:"operation"` // revcomp | translate | degap | u2t | t2u | uppercase | dedup_id | dedup_seq | sort_len_desc | sort_len_asc | filter
	MinLen     int     `json:"min_len"`
	MaxLen     int     `json:"max_len"`
	MinGC      float64 `json:"min_gc"`
	MaxGC      float64 `json:"max_gc"`
	WrapWidth  int     `json:"wrap_width"`
	IDPrefix   string  `json:"id_prefix"`
	KeepStopAA bool    `json:"keep_stop_aa"`
}

type FastaManipulateResponse struct {
	Engine       string         `json:"engine"`
	ElapsedMS    float64        `json:"elapsed_ms"`
	Operation    string         `json:"operation"`
	InputCount   int            `json:"input_count"`
	OutputCount  int            `json:"output_count"`
	RemovedCount int            `json:"removed_count"`
	Summary      []FastaSeqStat `json:"summary"`
	Fasta        string         `json:"fasta"`
}

func FastaManipulate(req FastaManipulateRequest) (FastaManipulateResponse, error) {
	t0 := time.Now()
	if strings.TrimSpace(req.Fasta) == "" {
		return FastaManipulateResponse{}, errors.New("请提供有效的 FASTA 序列")
	}
	records := ParseFASTA(req.Fasta)
	if len(records) == 0 {
		return FastaManipulateResponse{}, errors.New("未解析到任何 FASTA 记录")
	}

	op := strings.ToLower(strings.TrimSpace(req.Operation))
	if op == "" {
		op = "revcomp"
	}

	out := make([]Record, 0, len(records))
	seenID := make(map[string]bool)
	seenSeq := make(map[string]bool)

	for _, r := range records {
		id := r.ID
		if req.IDPrefix != "" {
			id = req.IDPrefix + id
		}
		seq := r.Seq

		switch op {
		case "revcomp":
			seq = ReverseComplement(seq)
		case "translate":
			seq = TranslateDNA(seq, 0, !req.KeepStopAA)
		case "degap":
			seq = strings.NewReplacer("-", "", ".", "", "*", "").Replace(seq)
		case "u2t":
			seq = strings.ReplaceAll(seq, "U", "T")
		case "t2u":
			seq = strings.ReplaceAll(seq, "T", "U")
		case "uppercase":
			seq = strings.ToUpper(seq)
		case "dedup_id":
			if seenID[r.ID] {
				continue
			}
			seenID[r.ID] = true
		case "dedup_seq":
			if seenSeq[seq] {
				continue
			}
			seenSeq[seq] = true
		case "sort_len_desc", "sort_len_asc", "filter":
			// handled via filters + sorting below
		default:
			return FastaManipulateResponse{}, fmt.Errorf("不支持的操作类型: %s", op)
		}

		// Optional length & GC filter (active for all operations when thresholds are supplied)
		if req.MinLen > 0 && len(seq) < req.MinLen {
			continue
		}
		if req.MaxLen > 0 && len(seq) > req.MaxLen {
			continue
		}
		if req.MinGC > 0 || (req.MaxGC > 0 && req.MaxGC < 100) {
			gc := GCPercent(seq)
			if req.MinGC > 0 && gc < req.MinGC {
				continue
			}
			if req.MaxGC > 0 && gc > req.MaxGC {
				continue
			}
		}

		out = append(out, Record{ID: id, Desc: r.Desc, Seq: seq})
	}

	if op == "sort_len_desc" {
		sort.SliceStable(out, func(i, j int) bool { return len(out[i].Seq) > len(out[j].Seq) })
	} else if op == "sort_len_asc" {
		sort.SliceStable(out, func(i, j int) bool { return len(out[i].Seq) < len(out[j].Seq) })
	}

	summary := make([]FastaSeqStat, 0, minInt(len(out), 200))
	for i := 0; i < len(out) && i < 200; i++ {
		summary = append(summary, FastaSeqStat{
			ID:     out[i].ID,
			Length: len(out[i].Seq),
			GCPct:  GCPercent(out[i].Seq),
			NCount: strings.Count(out[i].Seq, "N"),
		})
	}

	wrap := req.WrapWidth
	if wrap < 0 {
		wrap = 0
	}

	return FastaManipulateResponse{
		Engine:       EngineName,
		ElapsedMS:    roundTo(float64(time.Since(t0).Microseconds())/1000.0, 3),
		Operation:    op,
		InputCount:   len(records),
		OutputCount:  len(out),
		RemovedCount: len(records) - len(out),
		Summary:      summary,
		Fasta:        FormatFASTA(out, wrap),
	}, nil
}

func minInt(a, b int) int {
	if a < b {
		return a
	}
	return b
}

func workerCount(n int) int {
	w := runtime.GOMAXPROCS(0)
	if w < 1 {
		w = 1
	}
	if w > 8 {
		w = 8
	}
	if n < w {
		return maxInt(1, n)
	}
	return w
}

func maxInt(a, b int) int {
	if a > b {
		return a
	}
	return b
}
