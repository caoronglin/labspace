package biotools

import (
	"encoding/csv"
	"errors"
	"fmt"
	"math"
	"sort"
	"strconv"
	"strings"
	"time"
)

func parseDelimitedTable(text string) ([]string, []map[string]string, error) {
	lines := make([]string, 0)
	for _, raw := range strings.Split(strings.ReplaceAll(text, "\r\n", "\n"), "\n") {
		if strings.TrimSpace(raw) != "" {
			lines = append(lines, raw)
		}
	}
	if len(lines) == 0 {
		return nil, nil, errors.New("表格内容为空")
	}
	delim := ','
	if strings.Contains(lines[0], "\t") && !strings.Contains(lines[0], ",") {
		delim = '\t'
	}
	r := csv.NewReader(strings.NewReader(strings.Join(lines, "\n")))
	r.Comma = delim
	r.FieldsPerRecord = -1
	r.LazyQuotes = true
	records, err := r.ReadAll()
	if err != nil || len(records) == 0 {
		return nil, nil, errors.New("无法解析 CSV/TSV 表格")
	}

	headers := make([]string, len(records[0]))
	for i, h := range records[0] {
		h = strings.TrimSpace(h)
		if h == "" {
			h = fmt.Sprintf("col_%d", i+1)
		}
		headers[i] = h
	}
	rows := make([]map[string]string, 0, len(records)-1)
	for _, rec := range records[1:] {
		m := make(map[string]string, len(headers))
		for i, h := range headers {
			if i < len(rec) {
				m[h] = strings.TrimSpace(rec[i])
			} else {
				m[h] = ""
			}
		}
		rows = append(rows, m)
	}
	return headers, rows, nil
}

// ---------- 8. Table Merge (Hash-Join CSV/TSV) ----------

type TableMergeRequest struct {
	LeftTable  string `json:"left_table"`
	RightTable string `json:"right_table"`
	Key        string `json:"key"`
	How        string `json:"how"` // left | inner | outer
}

type TableMergeResponse struct {
	Engine     string              `json:"engine"`
	ElapsedMS  float64             `json:"elapsed_ms"`
	How        string              `json:"how"`
	Key        string              `json:"key"`
	Columns    []string            `json:"columns"`
	MergedRows int                 `json:"merged_rows"`
	Rows       []map[string]string `json:"rows"`
	TSV        string              `json:"tsv"`
	PlotChart  string              `json:"plot_chart"`
	PlotCSV    string              `json:"plot_csv"`
}

func TableMerge(req TableMergeRequest) (TableMergeResponse, error) {
	t0 := time.Now()
	lCols, lRows, err := parseDelimitedTable(req.LeftTable)
	if err != nil {
		return TableMergeResponse{}, fmt.Errorf("左表解析失败: %w", err)
	}
	rCols, rRows, err := parseDelimitedTable(req.RightTable)
	if err != nil {
		return TableMergeResponse{}, fmt.Errorf("右表解析失败: %w", err)
	}
	key := strings.TrimSpace(req.Key)
	if key == "" {
		key = lCols[0]
	}
	how := strings.ToLower(strings.TrimSpace(req.How))
	if how == "" {
		how = "left"
	}
	if how != "left" && how != "inner" && how != "outer" {
		return TableMergeResponse{}, fmt.Errorf("不支持的合并模式: %s", how)
	}

	colSet := make(map[string]bool)
	cols := make([]string, 0, len(lCols)+len(rCols))
	for _, c := range lCols {
		if !colSet[c] {
			colSet[c] = true
			cols = append(cols, c)
		}
	}
	rExtraCols := make([]string, 0, len(rCols))
	for _, c := range rCols {
		if c == key {
			continue
		}
		if !colSet[c] {
			colSet[c] = true
			cols = append(cols, c)
			rExtraCols = append(rExtraCols, c)
		}
	}

	rIndex := make(map[string]map[string]string, len(rRows))
	for _, rr := range rRows {
		k := rr[key]
		if k != "" {
			if _, exists := rIndex[k]; !exists {
				rIndex[k] = rr
			}
		}
	}

	merged := make([]map[string]string, 0, len(lRows))
	seenLeft := make(map[string]bool, len(lRows))
	for _, lr := range lRows {
		k := lr[key]
		seenLeft[k] = true
		rr, matched := rIndex[k]
		if how == "inner" && !matched {
			continue
		}
		row := make(map[string]string, len(cols))
		for _, c := range cols {
			if v, ok := lr[c]; ok {
				row[c] = v
			} else if matched {
				row[c] = rr[c]
			} else {
				row[c] = ""
			}
		}
		merged = append(merged, row)
	}
	if how == "outer" {
		for _, rr := range rRows {
			k := rr[key]
			if seenLeft[k] {
				continue
			}
			row := make(map[string]string, len(cols))
			for _, c := range cols {
				if v, ok := rr[c]; ok {
					row[c] = v
				} else {
					row[c] = ""
				}
			}
			merged = append(merged, row)
		}
	}

	var tsvBuf, csvBuf strings.Builder
	tsvBuf.WriteString(strings.Join(cols, "\t"))
	tsvBuf.WriteByte('\n')
	csvBuf.WriteString(strings.Join(cols, ","))
	csvBuf.WriteByte('\n')
	for _, row := range merged {
		tv := make([]string, len(cols))
		cv := make([]string, len(cols))
		for i, c := range cols {
			tv[i] = row[c]
			cv[i] = strings.ReplaceAll(row[c], ",", ";")
		}
		tsvBuf.WriteString(strings.Join(tv, "\t"))
		tsvBuf.WriteByte('\n')
		csvBuf.WriteString(strings.Join(cv, ","))
		csvBuf.WriteByte('\n')
	}

	return TableMergeResponse{
		Engine:     EngineName,
		ElapsedMS:  roundTo(float64(time.Since(t0).Microseconds())/1000.0, 3),
		How:        how,
		Key:        key,
		Columns:    cols,
		MergedRows: len(merged),
		Rows:       merged,
		TSV:        strings.TrimRight(tsvBuf.String(), "\n"),
		PlotChart:  "heatmap",
		PlotCSV:    strings.TrimRight(csvBuf.String(), "\n"),
	}, nil
}

// ---------- 9. TBtools Venn / UpSet Multi-Set Intersection ----------

type VennSetsRequest struct {
	SetsText string `json:"sets_text"` // Format: >SetA\ngene1\ngene2\n>SetB\ngene2\ngene3  OR  SetA: g1,g2,g3
}

type VennSetStat struct {
	Name        string   `json:"name"`
	Size        int      `json:"size"`
	UniqueCount int      `json:"unique_count"`
	UniqueItems []string `json:"unique_items"`
}

type VennPairwise struct {
	SetA    string  `json:"set_a"`
	SetB    string  `json:"set_b"`
	Overlap int     `json:"overlap"`
	Union   int     `json:"union"`
	Jaccard float64 `json:"jaccard"`
}

type VennSetsResponse struct {
	Engine            string         `json:"engine"`
	ElapsedMS         float64        `json:"elapsed_ms"`
	SetCount          int            `json:"set_count"`
	UnionCount        int            `json:"union_count"`
	CoreIntersection  int            `json:"core_intersection_count"`
	CoreItems         []string       `json:"core_items"`
	Sets              []VennSetStat  `json:"sets"`
	PairwiseJaccard   []VennPairwise `json:"pairwise_jaccard"`
	PlotChart         string         `json:"plot_chart"`
	PlotCSV           string         `json:"plot_csv"`
}

func VennSets(req VennSetsRequest) (VennSetsResponse, error) {
	t0 := time.Now()
	raw := strings.TrimSpace(req.SetsText)
	if raw == "" {
		return VennSetsResponse{}, errors.New("请提供至少 2 组基因集合（支持 >SetA 换行格式或 SetA: g1,g2 格式）")
	}

	type namedSet struct {
		name  string
		items map[string]bool
	}
	var parsed []namedSet
	idxMap := make(map[string]int)

	ensureSet := func(name string) int {
		if idx, ok := idxMap[name]; ok {
			return idx
		}
		idx := len(parsed)
		idxMap[name] = idx
		parsed = append(parsed, namedSet{name: name, items: make(map[string]bool)})
		return idx
	}

	curIdx := -1
	for _, rawLine := range strings.Split(strings.ReplaceAll(raw, "\r\n", "\n"), "\n") {
		line := strings.TrimSpace(rawLine)
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		if strings.HasPrefix(line, ">") {
			name := strings.TrimSpace(line[1:])
			if name == "" {
				name = fmt.Sprintf("Set%d", len(parsed)+1)
			}
			curIdx = ensureSet(name)
			continue
		}
		if colon := strings.IndexByte(line, ':'); colon > 0 && !strings.Contains(line[:colon], ",") {
			name := strings.TrimSpace(line[:colon])
			rest := strings.TrimSpace(line[colon+1:])
			idx := ensureSet(name)
			for _, tok := range strings.FieldsFunc(rest, func(r rune) bool {
				return r == ',' || r == ';' || r == ' ' || r == '\t'
			}) {
				if tok != "" {
					parsed[idx].items[tok] = true
				}
			}
			curIdx = idx
			continue
		}
		if curIdx < 0 {
			curIdx = ensureSet("Set1")
		}
		for _, tok := range strings.FieldsFunc(line, func(r rune) bool {
			return r == ',' || r == ';' || r == ' ' || r == '\t'
		}) {
			if tok != "" {
				parsed[curIdx].items[tok] = true
			}
		}
	}

	if len(parsed) < 2 {
		return VennSetsResponse{}, errors.New("集合分析至少需要 2 组基因列表（请使用 >组名 或 组名: 分隔不同集合）")
	}

	membership := make(map[string]int)
	for _, s := range parsed {
		for item := range s.items {
			membership[item]++
		}
	}

	core := make([]string, 0)
	for item, cnt := range membership {
		if cnt == len(parsed) {
			core = append(core, item)
		}
	}
	sort.Strings(core)

	setStats := make([]VennSetStat, 0, len(parsed))
	var csvBuf strings.Builder
	csvBuf.WriteString("set_name,total_size,unique_count\n")
	for _, s := range parsed {
		uniq := make([]string, 0)
		for item := range s.items {
			if membership[item] == 1 {
				uniq = append(uniq, item)
			}
		}
		sort.Strings(uniq)
		setStats = append(setStats, VennSetStat{
			Name:        s.name,
			Size:        len(s.items),
			UniqueCount: len(uniq),
			UniqueItems: uniq,
		})
		fmt.Fprintf(&csvBuf, "%s,%d,%d\n", s.name, len(s.items), len(uniq))
	}

	pairwise := make([]VennPairwise, 0)
	for i := 0; i < len(parsed); i++ {
		for j := i + 1; j < len(parsed); j++ {
			ov := 0
			for item := range parsed[i].items {
				if parsed[j].items[item] {
					ov++
				}
			}
			un := len(parsed[i].items) + len(parsed[j].items) - ov
			jac := 0.0
			if un > 0 {
				jac = roundTo(float64(ov)/float64(un), 4)
			}
			pairwise = append(pairwise, VennPairwise{
				SetA:    parsed[i].name,
				SetB:    parsed[j].name,
				Overlap: ov,
				Union:   un,
				Jaccard: jac,
			})
		}
	}

	return VennSetsResponse{
		Engine:           EngineName,
		ElapsedMS:        roundTo(float64(time.Since(t0).Microseconds())/1000.0, 3),
		SetCount:         len(parsed),
		UnionCount:       len(membership),
		CoreIntersection: len(core),
		CoreItems:        core,
		Sets:             setStats,
		PairwiseJaccard:  pairwise,
		PlotChart:        "bar",
		PlotCSV:          strings.TrimRight(csvBuf.String(), "\n"),
	}, nil
}

// ---------- 10. TBtools GO / KEGG Over-Representation Enrichment (Exact Hypergeometric + BH-FDR) ----------

type EnrichmentORARequest struct {
	ForegroundGenes string  `json:"foreground_genes"`
	BackgroundTable string  `json:"background_table"` // lines: gene_id <tab/comma/space> term_id [term_name]
	PAdjustCutoff   float64 `json:"p_adjust_cutoff"`
}

type EnrichmentTermResult struct {
	TermID      string   `json:"term_id"`
	TermName    string   `json:"term_name"`
	HitCount    int      `json:"hit_count"`
	TermSize    int      `json:"term_size"`
	RichFactor  float64  `json:"rich_factor"`
	FoldEnrich  float64  `json:"fold_enrichment"`
	PValue      float64  `json:"p_value"`
	PAdjustBH   float64  `json:"p_adjust_bh"`
	NegLog10FDR float64  `json:"neg_log10_fdr"`
	Genes       []string `json:"genes"`
}

type EnrichmentORAResponse struct {
	Engine           string                 `json:"engine"`
	ElapsedMS        float64                `json:"elapsed_ms"`
	ForegroundInput  int                    `json:"foreground_input"`
	ForegroundMapped int                    `json:"foreground_mapped"`
	BackgroundGenes  int                    `json:"background_genes"`
	TestedTerms      int                    `json:"tested_terms"`
	SignificantTerms int                    `json:"significant_terms"`
	Results          []EnrichmentTermResult `json:"results"`
	PlotChart        string                 `json:"plot_chart"`
	PlotCSV          string                 `json:"plot_csv"`
}

func logChoose(n, k int) float64 {
	if k < 0 || k > n {
		return math.Inf(-1)
	}
	a, _ := math.Lgamma(float64(n + 1))
	b, _ := math.Lgamma(float64(k + 1))
	c, _ := math.Lgamma(float64(n - k + 1))
	return a - b - c
}

// hypergeomUpperTail computes P(X >= k) for X ~ Hypergeometric(N, K, n).
func hypergeomUpperTail(k, N, K, n int) float64 {
	maxK := minInt(K, n)
	if k <= 0 {
		return 1.0
	}
	if k > maxK {
		return 0.0
	}
	denom := logChoose(N, n)
	sum := 0.0
	for i := k; i <= maxK; i++ {
		lp := logChoose(K, i) + logChoose(N-K, n-i) - denom
		sum += math.Exp(lp)
	}
	if sum > 1.0 {
		return 1.0
	}
	return sum
}

func EnrichmentORA(req EnrichmentORARequest) (EnrichmentORAResponse, error) {
	t0 := time.Now()
	if strings.TrimSpace(req.ForegroundGenes) == "" {
		return EnrichmentORAResponse{}, errors.New("请提供前景差异基因列表")
	}
	if strings.TrimSpace(req.BackgroundTable) == "" {
		return EnrichmentORAResponse{}, errors.New("请提供背景基因-通路映射表（每行：gene_id term_id [term_name]）")
	}
	cutoff := req.PAdjustCutoff
	if cutoff <= 0 || cutoff > 1 {
		cutoff = 0.05
	}

	fgSet := make(map[string]bool)
	for _, tok := range strings.FieldsFunc(req.ForegroundGenes, func(r rune) bool {
		return r == '\n' || r == '\r' || r == ',' || r == ';' || r == ' ' || r == '\t'
	}) {
		if tok != "" {
			fgSet[tok] = true
		}
	}

	bgGenes := make(map[string]bool)
	termGenes := make(map[string]map[string]bool)
	termNames := make(map[string]string)

	for _, rawLine := range strings.Split(strings.ReplaceAll(req.BackgroundTable, "\r\n", "\n"), "\n") {
		line := strings.TrimSpace(rawLine)
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		var parts []string
		if strings.Contains(line, "\t") {
			parts = strings.Split(line, "\t")
		} else if strings.Contains(line, ",") {
			parts = strings.Split(line, ",")
		} else {
			parts = strings.Fields(line)
		}
		if len(parts) < 2 {
			continue
		}
		g := strings.TrimSpace(parts[0])
		tid := strings.TrimSpace(parts[1])
		if g == "" || tid == "" || strings.EqualFold(g, "gene") || strings.EqualFold(g, "gene_id") {
			continue
		}
		tname := tid
		if len(parts) >= 3 && strings.TrimSpace(parts[2]) != "" {
			tname = strings.TrimSpace(strings.Join(parts[2:], " "))
		}
		bgGenes[g] = true
		if termGenes[tid] == nil {
			termGenes[tid] = make(map[string]bool)
		}
		termGenes[tid][g] = true
		if termNames[tid] == "" || termNames[tid] == tid {
			termNames[tid] = tname
		}
	}

	N := len(bgGenes)
	if N == 0 || len(termGenes) == 0 {
		return EnrichmentORAResponse{}, errors.New("背景映射表未解析到有效的 基因-通路 关系")
	}

	fgMapped := make(map[string]bool)
	for g := range fgSet {
		if bgGenes[g] {
			fgMapped[g] = true
		}
	}
	n := len(fgMapped)
	if n == 0 {
		return EnrichmentORAResponse{}, errors.New("前景基因与背景注释表没有交集，请检查基因 ID 命名格式")
	}

	results := make([]EnrichmentTermResult, 0, len(termGenes))
	for tid, gmap := range termGenes {
		K := len(gmap)
		hits := make([]string, 0)
		for g := range fgMapped {
			if gmap[g] {
				hits = append(hits, g)
			}
		}
		if len(hits) == 0 {
			continue
		}
		sort.Strings(hits)
		k := len(hits)
		pval := hypergeomUpperTail(k, N, K, n)
		rich := float64(k) / float64(K)
		expected := float64(n) * float64(K) / float64(N)
		fold := 0.0
		if expected > 0 {
			fold = float64(k) / expected
		}
		results = append(results, EnrichmentTermResult{
			TermID:     tid,
			TermName:   termNames[tid],
			HitCount:   k,
			TermSize:   K,
			RichFactor: roundTo(rich, 4),
			FoldEnrich: roundTo(fold, 3),
			PValue:     pval,
			Genes:      hits,
		})
	}

	// Sort by raw p-value ascending, apply Benjamini-Hochberg FDR
	sort.Slice(results, func(i, j int) bool {
		if results[i].PValue != results[j].PValue {
			return results[i].PValue < results[j].PValue
		}
		return results[i].TermID < results[j].TermID
	})

	m := len(results)
	if m > 0 {
		bh := make([]float64, m)
		for i := 0; i < m; i++ {
			bh[i] = results[i].PValue * float64(m) / float64(i+1)
			if bh[i] > 1.0 {
				bh[i] = 1.0
			}
		}
		for i := m - 2; i >= 0; i-- {
			if bh[i] > bh[i+1] {
				bh[i] = bh[i+1]
			}
		}
		for i := 0; i < m; i++ {
			results[i].PAdjustBH = bh[i]
			pSafe := bh[i]
			if pSafe < 1e-300 {
				pSafe = 1e-300
			}
			results[i].NegLog10FDR = roundTo(-math.Log10(pSafe), 3)
		}
	}

	sigCount := 0
	var csvBuf strings.Builder
	csvBuf.WriteString("term,rich_factor,hit_count,neg_log10_fdr\n")
	for _, r := range results {
		if r.PAdjustBH <= cutoff {
			sigCount++
		}
		label := strings.ReplaceAll(r.TermName, ",", ";")
		fmt.Fprintf(&csvBuf, "%s,%.4f,%d,%.3f\n", label, r.RichFactor, r.HitCount, r.NegLog10FDR)
	}

	return EnrichmentORAResponse{
		Engine:           EngineName,
		ElapsedMS:        roundTo(float64(time.Since(t0).Microseconds())/1000.0, 3),
		ForegroundInput:  len(fgSet),
		ForegroundMapped: n,
		BackgroundGenes:  N,
		TestedTerms:      m,
		SignificantTerms: sigCount,
		Results:          results,
		PlotChart:        "scatter",
		PlotCSV:          strings.TrimRight(csvBuf.String(), "\n"),
	}, nil
}

// ---------- 11. TBtools Expression Matrix Normalization (CPM / TPM / Log2 / Z-score) ----------

type ExprNormalizeRequest struct {
	Matrix string `json:"matrix"` // CSV/TSV: gene, [length_bp], sample1, sample2, ...
	Method string `json:"method"` // cpm | tpm | log2p1 | zscore
}

type ExprNormalizeResponse struct {
	Engine    string           `json:"engine"`
	ElapsedMS float64          `json:"elapsed_ms"`
	Method    string           `json:"method"`
	Genes     int              `json:"genes"`
	Samples   []string         `json:"samples"`
	Rows      []map[string]any `json:"rows"`
	PlotChart string           `json:"plot_chart"`
	PlotCSV   string           `json:"plot_csv"`
}

func ExprNormalize(req ExprNormalizeRequest) (ExprNormalizeResponse, error) {
	t0 := time.Now()
	cols, rawRows, err := parseDelimitedTable(req.Matrix)
	if err != nil {
		return ExprNormalizeResponse{}, err
	}
	if len(cols) < 2 || len(rawRows) == 0 {
		return ExprNormalizeResponse{}, errors.New("表达矩阵至少需要 1 列基因名与 1 列样本数值")
	}
	method := strings.ToLower(strings.TrimSpace(req.Method))
	if method == "" {
		method = "zscore"
	}

	geneCol := cols[0]
	lenCol := ""
	sampleCols := make([]string, 0, len(cols)-1)
	for _, c := range cols[1:] {
		lc := strings.ToLower(c)
		if (lc == "length" || lc == "length_bp" || lc == "len" || lc == "length_kb") && lenCol == "" {
			lenCol = c
			continue
		}
		sampleCols = append(sampleCols, c)
	}
	if len(sampleCols) == 0 {
		return ExprNormalizeResponse{}, errors.New("未找到有效样本数值列")
	}

	nGenes := len(rawRows)
	nSamples := len(sampleCols)
	vals := make([][]float64, nGenes)
	lengthsKb := make([]float64, nGenes)
	geneNames := make([]string, nGenes)

	for i, r := range rawRows {
		geneNames[i] = r[geneCol]
		vals[i] = make([]float64, nSamples)
		lkb := 1.0
		if lenCol != "" {
			if lv, err := strconv.ParseFloat(r[lenCol], 64); err == nil && lv > 0 {
				if strings.ToLower(lenCol) == "length_kb" {
					lkb = lv
				} else {
					lkb = lv / 1000.0
				}
			}
		}
		lengthsKb[i] = lkb
		for j, sc := range sampleCols {
			v, _ := strconv.ParseFloat(r[sc], 64)
			vals[i][j] = v
		}
	}

	out := make([][]float64, nGenes)
	for i := range out {
		out[i] = make([]float64, nSamples)
	}

	switch method {
	case "cpm":
		for j := 0; j < nSamples; j++ {
			colSum := 0.0
			for i := 0; i < nGenes; i++ {
				colSum += vals[i][j]
			}
			if colSum <= 0 {
				continue
			}
			for i := 0; i < nGenes; i++ {
				out[i][j] = roundTo(vals[i][j]*1e6/colSum, 3)
			}
		}
	case "tpm":
		for j := 0; j < nSamples; j++ {
			rpkSum := 0.0
			rpk := make([]float64, nGenes)
			for i := 0; i < nGenes; i++ {
				rpk[i] = vals[i][j] / lengthsKb[i]
				rpkSum += rpk[i]
			}
			if rpkSum <= 0 {
				continue
			}
			for i := 0; i < nGenes; i++ {
				out[i][j] = roundTo(rpk[i]*1e6/rpkSum, 3)
			}
		}
	case "log2p1":
		for i := 0; i < nGenes; i++ {
			for j := 0; j < nSamples; j++ {
				v := vals[i][j]
				if v < 0 {
					v = 0
				}
				out[i][j] = roundTo(math.Log2(v+1.0), 4)
			}
		}
	case "zscore":
		for i := 0; i < nGenes; i++ {
			mean := 0.0
			for j := 0; j < nSamples; j++ {
				mean += vals[i][j]
			}
			mean /= float64(nSamples)
			variance := 0.0
			for j := 0; j < nSamples; j++ {
				d := vals[i][j] - mean
				variance += d * d
			}
			sd := math.Sqrt(variance / float64(nSamples))
			for j := 0; j < nSamples; j++ {
				if sd > 1e-12 {
					out[i][j] = roundTo((vals[i][j]-mean)/sd, 4)
				} else {
					out[i][j] = 0
				}
			}
		}
	default:
		return ExprNormalizeResponse{}, fmt.Errorf("不支持的标准化方式: %s（可选 cpm / tpm / log2p1 / zscore）", method)
	}

	rows := make([]map[string]any, 0, nGenes)
	var csvBuf strings.Builder
	csvBuf.WriteString(geneCol)
	for _, sc := range sampleCols {
		csvBuf.WriteByte(',')
		csvBuf.WriteString(sc)
	}
	csvBuf.WriteByte('\n')

	for i := 0; i < nGenes; i++ {
		m := map[string]any{geneCol: geneNames[i]}
		csvBuf.WriteString(strings.ReplaceAll(geneNames[i], ",", ";"))
		for j, sc := range sampleCols {
			m[sc] = out[i][j]
			fmt.Fprintf(&csvBuf, ",%g", out[i][j])
		}
		csvBuf.WriteByte('\n')
		rows = append(rows, m)
	}

	return ExprNormalizeResponse{
		Engine:    EngineName,
		ElapsedMS: roundTo(float64(time.Since(t0).Microseconds())/1000.0, 3),
		Method:    method,
		Genes:     nGenes,
		Samples:   sampleCols,
		Rows:      rows,
		PlotChart: "heatmap",
		PlotCSV:   strings.TrimRight(csvBuf.String(), "\n"),
	}, nil
}
