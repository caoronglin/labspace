package biotools

import (
	"bytes"
	"compress/gzip"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"encoding/xml"
	"errors"
	"fmt"
	"io"
	"math"
	"sort"
	"strconv"
	"strings"
	"time"
)

// ============================================================================
// 18. Unified GJSON Plasmid/Sequence Parser (GenBank / FASTA / SnapGene .dna / GJSON)
// ============================================================================

type GJSONFeature struct {
	ID     string            `json:"id"`
	Name   string            `json:"name"`
	Type   string            `json:"type"`   // CDS | promoter | terminator | origin | marker | primer | sgRNA | misc_feature
	Start  int               `json:"start"`  // 1-based inclusive
	End    int               `json:"end"`    // 1-based inclusive
	Strand int               `json:"strand"` // +1 or -1
	Color  string            `json:"color,omitempty"`
	Notes  map[string]string `json:"notes,omitempty"`
}

type EnzymeSiteHit struct {
	Name         string `json:"name"`
	Site         string `json:"site"`
	Positions    []int  `json:"positions"` // 1-based cut positions
	CutCount     int    `json:"cut_count"`
	SingleCutter bool   `json:"single_cutter"`
}

type GJSONRecord struct {
	Schema   string          `json:"schema"`
	Name     string          `json:"name"`
	Topology string          `json:"topology"` // circular | linear
	Length   int             `json:"length"`
	GCPct    float64         `json:"gc_pct"`
	Sequence string          `json:"sequence"`
	Features []GJSONFeature  `json:"features"`
	Enzymes  []EnzymeSiteHit `json:"enzymes"`
}

type ParseGJSONRequest struct {
	Content       string `json:"content"`        // GenBank, FASTA, or GJSON text
	SnapGeneB64   string `json:"snapgene_b64"`   // Optional base64-encoded SnapGene .dna binary
	Format        string `json:"format"`         // auto | genbank | fasta | snapgene | gjson
	Name          string `json:"name"`
	Topology      string `json:"topology"`       // circular | linear
}

type ParseGJSONResponse struct {
	Engine    string      `json:"engine"`
	ElapsedMS float64     `json:"elapsed_ms"`
	Format    string      `json:"format"`
	VizType   string      `json:"viz_type"`
	GJSON     GJSONRecord `json:"gjson"`
	PlotChart string      `json:"plot_chart"`
	PlotCSV   string      `json:"plot_csv"`
}

type restrictionEnzyme struct {
	name      string
	site      string
	cutOffset int // 5' top-strand cut offset
	overhang  int // >0 5' overhang, <0 3' overhang, 0 blunt
}

var commonRestrictionEnzymes = []restrictionEnzyme{
	{"EcoRI", "GAATTC", 1, 4},
	{"BamHI", "GGATCC", 1, 4},
	{"HindIII", "AAGCTT", 1, 4},
	{"XbaI", "TCTAGA", 1, 4},
	{"SalI", "GTCGAC", 1, 4},
	{"PstI", "CTGCAG", 5, -4},
	{"KpnI", "GGTACC", 5, -4},
	{"SacI", "GAGCTC", 5, -4},
	{"XhoI", "CTCGAG", 1, 4},
	{"NotI", "GCGGCCGC", 2, 4},
	{"NcoI", "CCATGG", 1, 4},
	{"NdeI", "CATATG", 2, 2},
	{"EcoRV", "GATATC", 3, 0},
	{"SmaI", "CCCGGG", 3, 0},
	{"BglII", "AGATCT", 1, 4},
	{"SpeI", "ACTAGT", 1, 4},
	{"NheI", "GCTAGC", 1, 4},
	{"BsaI", "GGTCTC", 7, 4},
	{"BsmBI", "CGTCTC", 7, 4},
	{"BbsI", "GAAGAC", 8, 4},
}

func featureDefaultColor(fType string) string {
	switch strings.ToLower(fType) {
	case "cds", "gene":
		return "#1677ff"
	case "promoter":
		return "#13c2c2"
	case "terminator":
		return "#722ed1"
	case "rep_origin", "origin":
		return "#fa8c16"
	case "marker", "resistance":
		return "#52c41a"
	case "sgrna", "crispr":
		return "#eb2f96"
	case "primer", "primer_bind":
		return "#faad14"
	default:
		return "#597ef7"
	}
}

func scanRestrictionSites(seq string, circular bool) []EnzymeSiteHit {
	upper := strings.ToUpper(seq)
	n := len(upper)
	if n == 0 {
		return nil
	}
	searchSeq := upper
	if circular && n > 12 {
		searchSeq = upper + upper[:12]
	}
	var hits []EnzymeSiteHit
	for _, enz := range commonRestrictionEnzymes {
		var positions []int
		seen := make(map[int]bool)
		siteLen := len(enz.site)
		for i := 0; i+siteLen <= len(searchSeq); i++ {
			if i >= n {
				break
			}
			if searchSeq[i:i+siteLen] == enz.site {
				cutPos := ((i + enz.cutOffset) % n) + 1
				if !seen[cutPos] {
					seen[cutPos] = true
					positions = append(positions, cutPos)
				}
			}
		}
		// Check reverse complement for asymmetric Type IIS enzymes (BsaI/BsmBI/BbsI)
		rc := ReverseComplement(enz.site)
		if rc != enz.site {
			for i := 0; i+siteLen <= len(searchSeq); i++ {
				if i >= n {
					break
				}
				if searchSeq[i:i+siteLen] == rc {
					cutPos := ((i + siteLen - enz.cutOffset + n) % n) + 1
					if !seen[cutPos] {
						seen[cutPos] = true
						positions = append(positions, cutPos)
					}
				}
			}
		}
		if len(positions) > 0 {
			sort.Ints(positions)
			hits = append(hits, EnzymeSiteHit{
				Name:         enz.name,
				Site:         enz.site,
				Positions:    positions,
				CutCount:     len(positions),
				SingleCutter: len(positions) == 1,
			})
		}
	}
	return hits
}

func parseGenBankToGJSON(raw string) (GJSONRecord, error) {
	lines := strings.Split(strings.ReplaceAll(raw, "\r\n", "\n"), "\n")
	rec := GJSONRecord{Schema: "labspace.gjson.v1", Name: "Vector", Topology: "circular"}
	inFeatures := false
	inOrigin := false
	var seqBuf strings.Builder
	var curFeat *GJSONFeature
	featIdx := 0

	flushFeat := func() {
		if curFeat != nil {
			if curFeat.Name == "" {
				curFeat.Name = fmt.Sprintf("%s_%d", curFeat.Type, featIdx)
			}
			curFeat.Color = featureDefaultColor(curFeat.Type)
			rec.Features = append(rec.Features, *curFeat)
			curFeat = nil
		}
	}

	for _, ln := range lines {
		if strings.HasPrefix(ln, "LOCUS") {
			fields := strings.Fields(ln)
			if len(fields) >= 2 {
				rec.Name = fields[1]
			}
			lower := strings.ToLower(ln)
			if strings.Contains(lower, "linear") {
				rec.Topology = "linear"
			} else if strings.Contains(lower, "circular") {
				rec.Topology = "circular"
			}
			continue
		}
		if strings.HasPrefix(ln, "FEATURES") {
			inFeatures = true
			inOrigin = false
			continue
		}
		if strings.HasPrefix(ln, "ORIGIN") {
			flushFeat()
			inFeatures = false
			inOrigin = true
			continue
		}
		if strings.HasPrefix(ln, "//") {
			flushFeat()
			break
		}
		if inOrigin {
			for i := 0; i < len(ln); i++ {
				c := ln[i]
				if (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') {
					seqBuf.WriteByte(c)
				}
			}
			continue
		}
		if inFeatures {
			if len(ln) > 21 && strings.TrimSpace(ln[:21]) != "" && !strings.HasPrefix(strings.TrimSpace(ln), "/") {
				flushFeat()
				fType := strings.TrimSpace(ln[:21])
				loc := strings.TrimSpace(ln[21:])
				strand := 1
				if strings.Contains(loc, "complement(") {
					strand = -1
				}
				// Extract first and last numbers from location string
				nums := extractInts(loc)
				if len(nums) >= 2 {
					featIdx++
					curFeat = &GJSONFeature{
						ID:     fmt.Sprintf("feat_%d", featIdx),
						Type:   fType,
						Start:  nums[0],
						End:    nums[len(nums)-1],
						Strand: strand,
						Notes:  make(map[string]string),
					}
				}
			} else if curFeat != nil {
				t := strings.TrimSpace(ln)
				if strings.HasPrefix(t, "/") {
					kv := strings.SplitN(t[1:], "=", 2)
					if len(kv) == 2 {
						k := strings.ToLower(strings.TrimSpace(kv[0]))
						v := strings.Trim(strings.TrimSpace(kv[1]), `"`)
						if k == "label" || k == "gene" || k == "product" {
							if curFeat.Name == "" || k == "label" {
								curFeat.Name = v
							}
						}
						curFeat.Notes[k] = v
					}
				}
			}
		}
	}

	seq := strings.ToUpper(seqBuf.String())
	if seq == "" {
		return GJSONRecord{}, errors.New("GenBank 记录中未解析到 ORIGIN 序列")
	}
	rec.Sequence = seq
	rec.Length = len(seq)
	rec.GCPct = GCPercent(seq)
	rec.Enzymes = scanRestrictionSites(seq, rec.Topology == "circular")
	return rec, nil
}

func extractInts(s string) []int {
	var out []int
	cur := 0
	inNum := false
	for i := 0; i < len(s); i++ {
		if s[i] >= '0' && s[i] <= '9' {
			cur = cur*10 + int(s[i]-'0')
			inNum = true
		} else if inNum {
			out = append(out, cur)
			cur = 0
			inNum = false
		}
	}
	if inNum {
		out = append(out, cur)
	}
	return out
}

// Pure-Go SnapGene .dna binary TLV parser (compatible with snapgene-reader format).
type snapGeneFeaturesXML struct {
	Features []struct {
		Name          string `xml:"name,attr"`
		Type          string `xml:"type,attr"`
		Directionality string `xml:"directionality,attr"`
		Segments      []struct {
			Range string `xml:"range,attr"`
			Color string `xml:"color,attr"`
		} `xml:"Segment"`
	} `xml:"Feature"`
}

func parseSnapGeneBinary(data []byte, fallbackName string) (GJSONRecord, error) {
	if len(data) < 19 || data[0] != 0x09 {
		return GJSONRecord{}, errors.New("无效的 SnapGene .dna 二进制文件头")
	}
	headerLen := int(binary.BigEndian.Uint32(data[1:5]))
	if 5+headerLen > len(data) || !bytes.Contains(data[5:5+headerLen], []byte("SnapGene")) {
		return GJSONRecord{}, errors.New("未识别到 SnapGene 魔数签名")
	}
	rec := GJSONRecord{
		Schema:   "labspace.gjson.v1",
		Name:     fallbackName,
		Topology: "circular",
	}
	if rec.Name == "" {
		rec.Name = "SnapGene_Vector"
	}

	pos := 5 + headerLen
	featIdx := 0
	for pos+5 <= len(data) {
		blockType := data[pos]
		blockLen := int(binary.BigEndian.Uint32(data[pos+1 : pos+5]))
		pos += 5
		if blockLen < 0 || pos+blockLen > len(data) {
			break
		}
		payload := data[pos : pos+blockLen]
		pos += blockLen

		switch blockType {
		case 0x00: // DNA sequence block: byte 0 flags (bit 0 = circular), rest = ASCII sequence
			if len(payload) > 1 {
				if (payload[0] & 0x01) == 0 {
					rec.Topology = "linear"
				} else {
					rec.Topology = "circular"
				}
				rec.Sequence = strings.ToUpper(strings.TrimSpace(string(payload[1:])))
			}
		case 0x0A: // XML Features block
			var fx snapGeneFeaturesXML
			if xml.Unmarshal(payload, &fx) == nil {
				for _, f := range fx.Features {
					if len(f.Segments) == 0 {
						continue
					}
					nums := extractInts(f.Segments[0].Range)
					if len(nums) < 2 {
						continue
					}
					strand := 1
					if f.Directionality == "2" {
						strand = -1
					}
					color := f.Segments[0].Color
					if color == "" {
						color = featureDefaultColor(f.Type)
					}
					featIdx++
					rec.Features = append(rec.Features, GJSONFeature{
						ID:     fmt.Sprintf("sg_%d", featIdx),
						Name:   f.Name,
						Type:   f.Type,
						Start:  nums[0],
						End:    nums[len(nums)-1],
						Strand: strand,
						Color:  color,
					})
				}
			}
		}
	}

	if rec.Sequence == "" {
		return GJSONRecord{}, errors.New("SnapGene .dna 文件中未提取到 DNA 序列块")
	}
	rec.Length = len(rec.Sequence)
	rec.GCPct = GCPercent(rec.Sequence)
	rec.Enzymes = scanRestrictionSites(rec.Sequence, rec.Topology == "circular")
	return rec, nil
}

func ParseGJSON(req ParseGJSONRequest) (ParseGJSONResponse, error) {
	t0 := time.Now()
	format := strings.ToLower(strings.TrimSpace(req.Format))
	if format == "" {
		format = "auto"
	}

	var rec GJSONRecord
	var err error
	detected := format

	if strings.TrimSpace(req.SnapGeneB64) != "" || format == "snapgene" {
		rawBytes, decErr := base64.StdEncoding.DecodeString(strings.TrimSpace(req.SnapGeneB64))
		if decErr != nil {
			return ParseGJSONResponse{}, errors.New("SnapGene Base64 编码解析失败")
		}
		rec, err = parseSnapGeneBinary(rawBytes, req.Name)
		detected = "snapgene"
	} else {
		content := strings.TrimSpace(req.Content)
		if content == "" {
			return ParseGJSONResponse{}, errors.New("请提供 GenBank (.gb)、FASTA、GJSON 文本或 SnapGene .dna 文件")
		}
		if format == "auto" {
			if strings.HasPrefix(content, "LOCUS ") || strings.Contains(content, "\nORIGIN") {
				detected = "genbank"
			} else if strings.HasPrefix(content, "{") {
				detected = "gjson"
			} else {
				detected = "fasta"
			}
		}
		switch detected {
		case "genbank":
			rec, err = parseGenBankToGJSON(content)
		case "gjson":
			var direct GJSONRecord
			if uerr := json.Unmarshal([]byte(content), &direct); uerr != nil {
				return ParseGJSONResponse{}, fmt.Errorf("GJSON 解析失败：%w", uerr)
			}
			if strings.TrimSpace(direct.Sequence) == "" {
				var wrapped struct {
					GJSON GJSONRecord `json:"gjson"`
				}
				if uerr := json.Unmarshal([]byte(content), &wrapped); uerr == nil && strings.TrimSpace(wrapped.GJSON.Sequence) != "" {
					direct = wrapped.GJSON
				}
			}
			direct.Sequence = cleanDNA(direct.Sequence)
			if len(direct.Sequence) == 0 {
				return ParseGJSONResponse{}, errors.New("GJSON 中缺少有效 sequence 碱基序列")
			}
			if direct.Schema == "" {
				direct.Schema = "labspace.gjson.v1"
			}
			if direct.Name == "" {
				direct.Name = "Untitled_Plasmid"
			}
			if direct.Topology != "linear" && direct.Topology != "circular" {
				direct.Topology = "circular"
			}
			direct.Length = len(direct.Sequence)
			direct.GCPct = GCPercent(direct.Sequence)
			if direct.Features == nil {
				direct.Features = []GJSONFeature{}
			}
			for i := range direct.Features {
				if direct.Features[i].ID == "" {
					direct.Features[i].ID = fmt.Sprintf("feat_%d", i+1)
				}
				if direct.Features[i].Strand != -1 {
					direct.Features[i].Strand = 1
				}
			}
			if len(direct.Enzymes) == 0 {
				direct.Enzymes = scanRestrictionSites(direct.Sequence, direct.Topology == "circular")
			}
			rec = direct
		case "fasta":
			recs := ParseFASTA(content)
			if len(recs) == 0 {
				return ParseGJSONResponse{}, errors.New("未解析到有效 FASTA 序列")
			}
			topo := strings.ToLower(strings.TrimSpace(req.Topology))
			if topo != "linear" {
				topo = "circular"
			}
			name := recs[0].ID
			if req.Name != "" {
				name = req.Name
			}
			seq := strings.ToUpper(recs[0].Seq)
			rec = GJSONRecord{
				Schema:   "labspace.gjson.v1",
				Name:     name,
				Topology: topo,
				Length:   len(seq),
				GCPct:    GCPercent(seq),
				Sequence: seq,
				Features: []GJSONFeature{},
				Enzymes:  scanRestrictionSites(seq, topo == "circular"),
			}
		default:
			return ParseGJSONResponse{}, fmt.Errorf("暂不支持的格式：%s", detected)
		}
	}

	if err != nil {
		return ParseGJSONResponse{}, err
	}
	if req.Name != "" {
		rec.Name = req.Name
	}
	if req.Topology == "linear" || req.Topology == "circular" {
		rec.Topology = req.Topology
		rec.Enzymes = scanRestrictionSites(rec.Sequence, rec.Topology == "circular")
	}

	var csvBuf strings.Builder
	csvBuf.WriteString("feature,type,start,end,length_bp,strand\n")
	for _, f := range rec.Features {
		fmt.Fprintf(&csvBuf, "%s,%s,%d,%d,%d,%d\n",
			strings.ReplaceAll(f.Name, ",", ";"), f.Type, f.Start, f.End, f.End-f.Start+1, f.Strand)
	}

	return ParseGJSONResponse{
		Engine:    EngineName,
		ElapsedMS: roundTo(float64(time.Since(t0).Microseconds())/1000.0, 3),
		Format:    detected,
		VizType:   "vector_map",
		GJSON:     rec,
		PlotChart: "bar",
		PlotCSV:   strings.TrimRight(csvBuf.String(), "\n"),
	}, nil
}

// ============================================================================
// 19. OpenCloning Molecular Cloning Simulator (Digest / PCR / Gibson / Golden Gate)
// ============================================================================

type CloningSimRequest struct {
	Operation   string `json:"operation"` // digest | pcr | gibson | golden_gate
	Template    string `json:"template"`  // FASTA or GenBank (for digest / pcr)
	Topology    string `json:"topology"`  // circular | linear
	Enzymes     string `json:"enzymes"`   // comma/space separated enzyme names (digest / golden_gate)
	ForwardPrim string `json:"forward_primer"`
	ReversePrim string `json:"reverse_primer"`
	Fragments   string `json:"fragments"` // multi-FASTA fragments (gibson / golden_gate)
	AgarosePct  float64 `json:"agarose_pct"`
}

type CloningFragment struct {
	Name     string  `json:"name"`
	LengthBP int     `json:"length_bp"`
	GCPct    float64 `json:"gc_pct"`
	LeftEnd  string  `json:"left_end"`
	RightEnd string  `json:"right_end"`
	Sequence string  `json:"sequence"`
}

type GelBand struct {
	SizeBP    int     `json:"size_bp"`
	YNorm     float64 `json:"y_norm"`    // 0.08 (top well) .. 0.92 (bottom front)
	Intensity float64 `json:"intensity"` // 0.3 .. 1.0 relative mass intensity
	Label     string  `json:"label,omitempty"`
}

type GelLane struct {
	Name     string    `json:"name"`
	IsLadder bool      `json:"is_ladder"`
	Bands    []GelBand `json:"bands"`
}

type VirtualGelData struct {
	AgarosePct float64   `json:"agarose_pct"`
	LadderName string    `json:"ladder_name"`
	Lanes      []GelLane `json:"lanes"`
}

type CloningSimResponse struct {
	Engine       string            `json:"engine"`
	ElapsedMS    float64           `json:"elapsed_ms"`
	Operation    string            `json:"operation"`
	Summary      string            `json:"summary"`
	HistorySteps []string          `json:"history_steps"`
	Fragments    []CloningFragment `json:"fragments"`
	ProductGJSON *GJSONRecord      `json:"product_gjson,omitempty"`
	VizType      string            `json:"viz_type"`
	Gel          VirtualGelData    `json:"gel"`
	Fasta        string            `json:"fasta"`
	PlotChart    string            `json:"plot_chart"`
	PlotCSV      string            `json:"plot_csv"`
}

func migrationY(bp int, agarosePct float64) float64 {
	if bp <= 0 {
		return 0.92
	}
	if agarosePct <= 0 {
		agarosePct = 1.0
	}
	// Ferguson / semi-log empirical agarose mobility curve spanning 100 bp .. 15,000 bp
	logMin := math.Log10(100.0)
	logMax := math.Log10(15000.0)
	lv := math.Log10(float64(bp))
	norm := (logMax - lv) / (logMax - logMin)
	// Higher agarose compresses large fragments slightly near top
	gamma := 0.85 + 0.15*agarosePct
	y := 0.10 + 0.80*math.Pow(math.Max(0.0, math.Min(1.0, norm)), gamma)
	return roundTo(y, 4)
}

func buildGelData(agarosePct float64, ladderName string, sampleLanes []struct {
	name  string
	sizes []int
}) VirtualGelData {
	if agarosePct <= 0 {
		agarosePct = 1.0
	}
	ladderSizes := map[string][]int{
		"1kb_plus": {10000, 8000, 6000, 5000, 4000, 3000, 2000, 1500, 1000, 750, 500, 250},
		"dl2000":   {2000, 1000, 750, 500, 250, 100},
		"dl5000":   {5000, 3000, 2000, 1500, 1000, 750, 500, 250, 100},
	}
	if ladderName == "" {
		ladderName = "1kb_plus"
	}
	lSizes, ok := ladderSizes[strings.ToLower(ladderName)]
	if !ok {
		lSizes = ladderSizes["1kb_plus"]
		ladderName = "1kb_plus"
	}
	lBands := make([]GelBand, 0, len(lSizes))
	for _, s := range lSizes {
		intens := 0.65
		if s == 3000 || s == 1000 || s == 750 {
			intens = 1.0 // bright reference bands
		}
		lBands = append(lBands, GelBand{
			SizeBP:    s,
			YNorm:     migrationY(s, agarosePct),
			Intensity: intens,
			Label:     fmt.Sprintf("%d bp", s),
		})
	}
	lanes := []GelLane{{Name: "Marker (" + ladderName + ")", IsLadder: true, Bands: lBands}}
	for _, sl := range sampleLanes {
		sorted := append([]int{}, sl.sizes...)
		sort.Sort(sort.Reverse(sort.IntSlice(sorted)))
		maxBP := 1
		for _, s := range sorted {
			if s > maxBP {
				maxBP = s
			}
		}
		bands := make([]GelBand, 0, len(sorted))
		for _, s := range sorted {
			intens := 0.45 + 0.55*math.Sqrt(float64(s)/float64(maxBP))
			bands = append(bands, GelBand{
				SizeBP:    s,
				YNorm:     migrationY(s, agarosePct),
				Intensity: roundTo(math.Min(1.0, intens), 3),
			})
		}
		lanes = append(lanes, GelLane{Name: sl.name, IsLadder: false, Bands: bands})
	}
	return VirtualGelData{AgarosePct: agarosePct, LadderName: ladderName, Lanes: lanes}
}

func extractFirstDNA(raw string) (string, string) {
	t := strings.TrimSpace(raw)
	if strings.HasPrefix(t, "LOCUS ") || strings.Contains(t, "\nORIGIN") {
		if g, err := parseGenBankToGJSON(t); err == nil {
			return g.Name, g.Sequence
		}
	}
	recs := ParseFASTA(t)
	if len(recs) > 0 {
		return recs[0].ID, strings.ToUpper(recs[0].Seq)
	}
	clean := strings.ToUpper(strings.Map(func(r rune) rune {
		if r == 'A' || r == 'C' || r == 'G' || r == 'T' || r == 'N' || r == 'a' || r == 'c' || r == 'g' || r == 't' || r == 'n' {
			return r
		}
		return -1
	}, t))
	return "Template", clean
}

func primerTmNN(seq string) float64 {
	s := strings.ToUpper(seq)
	if len(s) == 0 {
		return 0
	}
	if len(s) < 14 {
		at, gc := 0, 0
		for i := 0; i < len(s); i++ {
			if s[i] == 'A' || s[i] == 'T' {
				at++
			} else if s[i] == 'G' || s[i] == 'C' {
				gc++
			}
		}
		return roundTo(float64(2*at+4*gc), 2)
	}
	// SantaLucia 1998 salt-adjusted nearest-neighbor Tm (50mM Na+, 0.25uM primer)
	type nn struct{ dH, dS float64 }
	table := map[string]nn{
		"AA": {-7.9, -22.2}, "TT": {-7.9, -22.2}, "AT": {-7.2, -20.4}, "TA": {-7.2, -21.3},
		"CA": {-8.5, -22.7}, "TG": {-8.5, -22.7}, "GT": {-8.4, -22.4}, "AC": {-8.4, -22.4},
		"CT": {-7.8, -21.0}, "AG": {-7.8, -21.0}, "GA": {-8.2, -22.2}, "TC": {-8.2, -22.2},
		"CG": {-10.6, -27.2}, "GC": {-9.8, -24.4}, "GG": {-8.0, -19.9}, "CC": {-8.0, -19.9},
	}
	dH, dS := 0.2, -5.7
	for i := 0; i+1 < len(s); i++ {
		if v, ok := table[s[i:i+2]]; ok {
			dH += v.dH
			dS += v.dS
		}
	}
	dS += 0.368 * float64(len(s)-1) * math.Log(0.05) // 50mM Na+
	R := 1.987
	tm := (dH*1000.0)/(dS+R*math.Log(0.25e-6/4.0)) - 273.15
	return roundTo(tm, 2)
}

func SimulateCloning(req CloningSimRequest) (CloningSimResponse, error) {
	t0 := time.Now()
	op := strings.ToLower(strings.TrimSpace(req.Operation))
	if op == "" {
		op = "digest"
	}
	agarose := req.AgarosePct
	if agarose <= 0 {
		agarose = 1.0
	}

	var fragments []CloningFragment
	var history []string
	var prod *GJSONRecord
	var summary string
	var gelLanes []struct {
		name  string
		sizes []int
	}

	switch op {
	case "digest":
		name, seq := extractFirstDNA(req.Template)
		if len(seq) < 10 {
			return CloningSimResponse{}, errors.New("请提供有效的模板 DNA 序列（FASTA 或 GenBank）")
		}
		circular := strings.ToLower(strings.TrimSpace(req.Topology)) != "linear"
		wantEnz := make(map[string]bool)
		for _, tok := range strings.FieldsFunc(req.Enzymes, func(r rune) bool {
			return r == ',' || r == ' ' || r == ';' || r == '\t' || r == '\n'
		}) {
			if tok != "" {
				wantEnz[strings.ToLower(tok)] = true
			}
		}
		allHits := scanRestrictionSites(seq, circular)
		type cutPt struct {
			pos  int
			name string
		}
		var cuts []cutPt
		var usedEnz []string
		for _, h := range allHits {
			if len(wantEnz) > 0 && !wantEnz[strings.ToLower(h.Name)] {
				continue
			}
			usedEnz = append(usedEnz, h.Name)
			for _, p := range h.Positions {
				cuts = append(cuts, cutPt{pos: p - 1, name: h.Name})
			}
		}
		sort.Slice(cuts, func(i, j int) bool { return cuts[i].pos < cuts[j].pos })
		if len(cuts) == 0 {
			fragments = append(fragments, CloningFragment{
				Name: name + "_uncut", LengthBP: len(seq), GCPct: GCPercent(seq),
				LeftEnd: "intact", RightEnd: "intact", Sequence: seq,
			})
			summary = fmt.Sprintf("未检测到指定酶切位点，模板 %s（%d bp）保持完整", name, len(seq))
		} else if circular {
			for i := range cuts {
				start := cuts[i].pos
				end := cuts[(i+1)%len(cuts)].pos
				var fSeq string
				if end > start {
					fSeq = seq[start:end]
				} else {
					fSeq = seq[start:] + seq[:end]
				}
				fragments = append(fragments, CloningFragment{
					Name:     fmt.Sprintf("%s_frag%d", name, i+1),
					LengthBP: len(fSeq),
					GCPct:    GCPercent(fSeq),
					LeftEnd:  cuts[i].name,
					RightEnd: cuts[(i+1)%len(cuts)].name,
					Sequence: fSeq,
				})
			}
			summary = fmt.Sprintf("环状模板 %s 经 %s 酶切产生 %d 条线性片段", name, strings.Join(usedEnz, " + "), len(fragments))
		} else {
			prev := 0
			prevEnd := "5'-end"
			for i, c := range cuts {
				if c.pos > prev {
					fSeq := seq[prev:c.pos]
					fragments = append(fragments, CloningFragment{
						Name: fmt.Sprintf("%s_frag%d", name, i+1), LengthBP: len(fSeq), GCPct: GCPercent(fSeq),
						LeftEnd: prevEnd, RightEnd: c.name, Sequence: fSeq,
					})
				}
				prev = c.pos
				prevEnd = c.name
			}
			if prev < len(seq) {
				fSeq := seq[prev:]
				fragments = append(fragments, CloningFragment{
					Name: fmt.Sprintf("%s_frag%d", name, len(fragments)+1), LengthBP: len(fSeq), GCPct: GCPercent(fSeq),
					LeftEnd: prevEnd, RightEnd: "3'-end", Sequence: fSeq,
				})
			}
			summary = fmt.Sprintf("线性模板 %s 经 %s 酶切产生 %d 条片段", name, strings.Join(usedEnz, " + "), len(fragments))
		}
		sizes := make([]int, 0, len(fragments))
		for _, f := range fragments {
			sizes = append(sizes, f.LengthBP)
		}
		gelLanes = append(gelLanes,
			struct {
				name  string
				sizes []int
			}{name: "Uncut", sizes: []int{len(seq)}},
			struct {
				name  string
				sizes []int
			}{name: "Digest", sizes: sizes},
		)
		history = []string{
			fmt.Sprintf("1. 载入模板 %s（%d bp，%s）", name, len(seq), map[bool]string{true: "环状", false: "线性"}[circular]),
			fmt.Sprintf("2. 限制性内切酶消化（%s）→ 切出 %d 条电泳条带", strings.Join(usedEnz, " + "), len(fragments)),
		}

	case "pcr":
		name, seq := extractFirstDNA(req.Template)
		fwd := strings.ToUpper(strings.TrimSpace(req.ForwardPrim))
		rev := strings.ToUpper(strings.TrimSpace(req.ReversePrim))
		if len(seq) < 20 || len(fwd) < 10 || len(rev) < 10 {
			return CloningSimResponse{}, errors.New("PCR 模拟需要提供模板序列以及长度 ≥10 bp 的正/反向引物")
		}
		// Match 3' annealing core (last 12-18 bp) to support 5' cloning overhang tails!
		findBind := func(template, primer string) (bindPos int, overhang string) {
			coreLen := 15
			if len(primer) < coreLen {
				coreLen = len(primer)
			}
			for cl := len(primer); cl >= 10; cl-- {
				core := primer[len(primer)-cl:]
				if idx := strings.Index(template, core); idx >= 0 {
					return idx, primer[:len(primer)-cl]
				}
			}
			return -1, ""
		}
		fPos, fTail := findBind(seq, fwd)
		rcRev := ReverseComplement(rev)
		rPos, rTailRC := -1, ""
		// Find reverse primer core binding on top strand
		for cl := len(rev); cl >= 10; cl-- {
			coreRC := ReverseComplement(rev[len(rev)-cl:])
			if idx := strings.Index(seq, coreRC); idx >= 0 {
				rPos = idx + cl
				rTailRC = ReverseComplement(rev[:len(rev)-cl])
				break
			}
		}
		_ = rcRev
		if fPos < 0 || rPos < 0 || rPos <= fPos {
			return CloningSimResponse{}, errors.New("未在模板上同时找到合法的正反向引物结合位点（请确认反向引物为 5'→3' 序列）")
		}
		amplicon := fTail + seq[fPos:rPos] + rTailRC
		fTm, rTm := primerTmNN(fwd), primerTmNN(rev)
		fragments = append(fragments, CloningFragment{
			Name:     name + "_PCR_amplicon",
			LengthBP: len(amplicon),
			GCPct:    GCPercent(amplicon),
			LeftEnd:  fmt.Sprintf("Fwd (Tm=%.1f°C)", fTm),
			RightEnd: fmt.Sprintf("Rev (Tm=%.1f°C)", rTm),
			Sequence: amplicon,
		})
		gRec := GJSONRecord{
			Schema:   "labspace.gjson.v1",
			Name:     name + "_PCR",
			Topology: "linear",
			Length:   len(amplicon),
			GCPct:    GCPercent(amplicon),
			Sequence: amplicon,
			Features: []GJSONFeature{
				{ID: "p_fwd", Name: "Forward_Primer", Type: "primer", Start: 1, End: len(fwd), Strand: 1, Color: "#faad14"},
				{ID: "p_amp", Name: "Amplicon_Core", Type: "CDS", Start: len(fTail) + 1, End: len(amplicon) - len(rTailRC), Strand: 1, Color: "#1677ff"},
				{ID: "p_rev", Name: "Reverse_Primer", Type: "primer", Start: len(amplicon) - len(rev) + 1, End: len(amplicon), Strand: -1, Color: "#faad14"},
			},
			Enzymes: scanRestrictionSites(amplicon, false),
		}
		prod = &gRec
		gelLanes = append(gelLanes, struct {
			name  string
			sizes []int
		}{name: "PCR Product", sizes: []int{len(amplicon)}})
		summary = fmt.Sprintf("PCR 成功扩增 %d bp 产物（Fwd Tm=%.1f°C, Rev Tm=%.1f°C）", len(amplicon), fTm, rTm)
		history = []string{
			fmt.Sprintf("1. 模板 %s（%d bp）退火结合：Fwd @%d bp，Rev @%d bp", name, len(seq), fPos+1, rPos),
			fmt.Sprintf("2. 扩增产物 %d bp（含 5' 同源臂/酶切保护碱基 %d + %d bp）", len(amplicon), len(fTail), len(rTailRC)),
		}

	case "gibson", "golden_gate":
		recs := ParseFASTA(req.Fragments)
		if len(recs) < 2 {
			return CloningSimResponse{}, errors.New("无缝拼接（Gibson / Golden Gate）至少需要提供 2 条 FASTA 片段")
		}
		var assembled strings.Builder
		var feats []GJSONFeature
		var sizes []int
		cursor := 1
		circular := false

		if op == "gibson" {
			findOverlap := func(a, b string) int {
				maxO := 60
				if len(a) < maxO {
					maxO = len(a)
				}
				if len(b) < maxO {
					maxO = len(b)
				}
				for ol := maxO; ol >= 12; ol-- {
					if strings.HasSuffix(a, b[:ol]) {
						return ol
					}
				}
				return 0
			}
			for i, r := range recs {
				s := strings.ToUpper(r.Seq)
				sizes = append(sizes, len(s))
				overlap := 0
				if i > 0 {
					overlap = findOverlap(assembled.String(), s)
				}
				added := s[overlap:]
				startPos := cursor
				assembled.WriteString(added)
				endPos := startPos + len(added) - 1
				cursor = endPos + 1
				feats = append(feats, GJSONFeature{
					ID: fmt.Sprintf("frag_%d", i+1), Name: r.ID, Type: "CDS",
					Start: startPos, End: endPos, Strand: 1, Color: featureDefaultColor("cds"),
				})
				fragments = append(fragments, CloningFragment{
					Name: r.ID, LengthBP: len(s), GCPct: GCPercent(s),
					LeftEnd: fmt.Sprintf("overlap=%d bp", overlap), RightEnd: "Gibson", Sequence: s,
				})
			}
			// Check circularization overlap between last and first fragment
			full := assembled.String()
			closeOl := findOverlap(full, full[:minInt(60, len(full)/2)])
			if closeOl >= 12 {
				full = full[:len(full)-closeOl]
				circular = true
			}
			gRec := GJSONRecord{
				Schema: "labspace.gjson.v1", Name: "Gibson_Recombinant",
				Topology: map[bool]string{true: "circular", false: "linear"}[circular],
				Length: len(full), GCPct: GCPercent(full), Sequence: full,
				Features: feats, Enzymes: scanRestrictionSites(full, circular),
			}
			prod = &gRec
			gelLanes = append(gelLanes,
				struct {
					name  string
					sizes []int
				}{name: "Input Frags", sizes: sizes},
				struct {
					name  string
					sizes []int
				}{name: "Assembled", sizes: []int{len(full)}},
			)
			summary = fmt.Sprintf("Gibson 无缝组装完成：%d 条片段拼接为 %d bp %s重组质粒", len(recs), len(full), map[bool]string{true: "环状", false: "线性"}[circular])
			history = []string{
				fmt.Sprintf("1. 输入 %d 条待组装片段，自动识别 ≥12 bp 末端同源臂", len(recs)),
				fmt.Sprintf("2. 完成同源重组无缝连接 → 产物 %d bp（%s）", len(full), gRec.Topology),
			}
		} else {
			// Golden Gate Type IIS BsaI (GGTCTC N1/N5) scarless 4bp overhang assembly
			enzName := strings.TrimSpace(req.Enzymes)
			if enzName == "" {
				enzName = "BsaI"
			}
			site := "GGTCTC"
			if strings.EqualFold(enzName, "BsmBI") {
				site = "CGTCTC"
			} else if strings.EqualFold(enzName, "BbsI") {
				site = "GAAGAC"
			}
			siteRC := ReverseComplement(site)
			type ggPart struct {
				id     string
				body   string
				left4  string
				right4 string
			}
			var parts []ggPart
			for _, r := range recs {
				s := strings.ToUpper(r.Seq)
				sizes = append(sizes, len(s))
				// Digest out flanking Type IIS sites leaving 4bp sticky overhangs
				lIdx := strings.Index(s, site)
				rIdx := strings.LastIndex(s, siteRC)
				body := s
				l4, r4 := "", ""
				if lIdx >= 0 && lIdx+len(site)+5 < len(s) {
					body = s[lIdx+len(site)+1:]
					if len(body) >= 4 {
						l4 = body[:4]
					}
				}
				if rIdx >= 0 && rIdx >= 5 {
					cutR := rIdx - 1
					if lIdx >= 0 && cutR > lIdx+len(site)+5 {
						body = s[lIdx+len(site)+1 : cutR]
					} else if cutR > 4 {
						body = body[:minInt(len(body), cutR)]
					}
					if len(body) >= 4 {
						r4 = body[len(body)-4:]
					}
				}
				parts = append(parts, ggPart{id: r.ID, body: body, left4: l4, right4: r4})
				fragments = append(fragments, CloningFragment{
					Name: r.ID, LengthBP: len(body), GCPct: GCPercent(body),
					LeftEnd: "5'-" + l4, RightEnd: r4 + "-3'", Sequence: body,
				})
			}
			for i, pt := range parts {
				startPos := cursor
				add := pt.body
				if i > 0 && pt.left4 != "" && strings.HasSuffix(assembled.String(), pt.left4) {
					add = pt.body[4:]
				}
				assembled.WriteString(add)
				endPos := startPos + len(add) - 1
				cursor = endPos + 1
				feats = append(feats, GJSONFeature{
					ID: fmt.Sprintf("gg_%d", i+1), Name: pt.id, Type: "CDS",
					Start: startPos, End: endPos, Strand: 1, Color: featureDefaultColor("cds"),
				})
			}
			full := assembled.String()
			if len(parts) >= 2 && parts[0].left4 != "" && strings.HasSuffix(full, parts[0].left4) {
				full = full[:len(full)-4]
				circular = true
			}
			gRec := GJSONRecord{
				Schema: "labspace.gjson.v1", Name: "GoldenGate_Recombinant",
				Topology: map[bool]string{true: "circular", false: "linear"}[circular],
				Length: len(full), GCPct: GCPercent(full), Sequence: full,
				Features: feats, Enzymes: scanRestrictionSites(full, circular),
			}
			prod = &gRec
			gelLanes = append(gelLanes,
				struct {
					name  string
					sizes []int
				}{name: "Parts", sizes: sizes},
				struct {
					name  string
					sizes []int
				}{name: "GoldenGate", sizes: []int{len(full)}},
			)
			summary = fmt.Sprintf("Golden Gate (%s) 一锅法无痕组装完成：%d 个元件连接为 %d bp %s产物", enzName, len(parts), len(full), map[bool]string{true: "环状", false: "线性"}[circular])
			history = []string{
				fmt.Sprintf("1. Type IIS 酶 %s（%s）切去外部识别位点并暴露 4 bp 粘性末端", enzName, site),
				fmt.Sprintf("2. 粘性末端定向连接 → 生成 %d bp 重组质粒（%s）", len(full), gRec.Topology),
			}
		}
	default:
		return CloningSimResponse{}, fmt.Errorf("不支持的克隆操作：%s（可选 digest / pcr / gibson / golden_gate）", op)
	}

	var fastaRecs []Record
	var csvBuf strings.Builder
	csvBuf.WriteString("fragment,length_bp,gc_pct\n")
	for _, f := range fragments {
		fastaRecs = append(fastaRecs, Record{ID: f.Name, Seq: f.Sequence})
		fmt.Fprintf(&csvBuf, "%s,%d,%.2f\n", f.Name, f.LengthBP, f.GCPct)
	}
	if prod != nil {
		fastaRecs = append([]Record{{ID: prod.Name, Seq: prod.Sequence}}, fastaRecs...)
	}

	return CloningSimResponse{
		Engine:       EngineName,
		ElapsedMS:    roundTo(float64(time.Since(t0).Microseconds())/1000.0, 3),
		Operation:    op,
		Summary:      summary,
		HistorySteps: history,
		Fragments:    fragments,
		ProductGJSON: prod,
		VizType:      "virtual_gel",
		Gel:          buildGelData(agarose, "1kb_plus", gelLanes),
		Fasta:        FormatFASTA(fastaRecs, 60),
		PlotChart:    "bar",
		PlotCSV:      strings.TrimRight(csvBuf.String(), "\n"),
	}, nil
}


// ============================================================================
// 20. Virtual Agarose Gel Electrophoresis Simulator (Backend Coords -> Native SVG)
// ============================================================================

type VirtualGelRequest struct {
	AgarosePct float64 `json:"agarose_pct"`
	Ladder     string  `json:"ladder"` // 1kb_plus | dl2000 | dl5000
	LanesText  string  `json:"lanes_text"` // Format: "Lane1: 4500, 1200, 650\nLane2: 2800, 850"
}

type VirtualGelResponse struct {
	Engine    string         `json:"engine"`
	ElapsedMS float64        `json:"elapsed_ms"`
	LaneCount int            `json:"lane_count"`
	VizType   string         `json:"viz_type"`
	Gel       VirtualGelData `json:"gel"`
	PlotChart string         `json:"plot_chart"`
	PlotCSV   string         `json:"plot_csv"`
}

func VirtualGel(req VirtualGelRequest) (VirtualGelResponse, error) {
	t0 := time.Now()
	if strings.TrimSpace(req.LanesText) == "" {
		return VirtualGelResponse{}, errors.New("请提供各泳道 DNA 条带长度（如：Lane1: 4200, 1350, 520）")
	}
	var sampleLanes []struct {
		name  string
		sizes []int
	}
	var csvBuf strings.Builder
	csvBuf.WriteString("lane,band_bp,y_norm\n")
	agarose := req.AgarosePct
	if agarose <= 0 {
		agarose = 1.0
	}

	idx := 0
	for _, rawLn := range strings.Split(strings.ReplaceAll(req.LanesText, "\r\n", "\n"), "\n") {
		ln := strings.TrimSpace(rawLn)
		if ln == "" || strings.HasPrefix(ln, "#") {
			continue
		}
		idx++
		name := fmt.Sprintf("Lane_%d", idx)
		rest := ln
		if colon := strings.IndexByte(ln, ':'); colon > 0 {
			name = strings.TrimSpace(ln[:colon])
			rest = strings.TrimSpace(ln[colon+1:])
		}
		var sizes []int
		for _, tok := range strings.FieldsFunc(rest, func(r rune) bool {
			return r == ',' || r == ' ' || r == ';' || r == '\t'
		}) {
			if v, err := strconv.Atoi(strings.TrimSpace(tok)); err == nil && v > 0 {
				sizes = append(sizes, v)
				fmt.Fprintf(&csvBuf, "%s,%d,%.4f\n", strings.ReplaceAll(name, ",", ";"), v, migrationY(v, agarose))
			}
		}
		if len(sizes) > 0 {
			sampleLanes = append(sampleLanes, struct {
				name  string
				sizes []int
			}{name: name, sizes: sizes})
		}
	}
	if len(sampleLanes) == 0 {
		return VirtualGelResponse{}, errors.New("未解析到任何有效条带长度（bp）")
	}
	gel := buildGelData(agarose, req.Ladder, sampleLanes)
	return VirtualGelResponse{
		Engine:    EngineName,
		ElapsedMS: roundTo(float64(time.Since(t0).Microseconds())/1000.0, 3),
		LaneCount: len(gel.Lanes),
		VizType:   "virtual_gel",
		Gel:       gel,
		PlotChart: "bar",
		PlotCSV:   strings.TrimRight(csvBuf.String(), "\n"),
	}, nil
}

// ============================================================================
// 21. High-Concurrency Streaming NGS FASTQ / .fastq.gz Cursor & QC Engine
// ============================================================================

type FastqStreamRequest struct {
	FastqText  string `json:"fastq_text"`
	FastqGzB64 string `json:"fastq_gz_b64"` // Optional base64-encoded .fastq.gz binary
	Offset     int    `json:"offset"`       // Cursor start read index (0-based)
	Limit      int    `json:"limit"`        // Reads returned per page (default 50, max 200)
}

type FastqReadPreview struct {
	Index  int     `json:"index"`
	ID     string  `json:"id"`
	Length int     `json:"length"`
	GCPct  float64 `json:"gc_pct"`
	MeanQ  float64 `json:"mean_q"`
	Seq    string  `json:"seq"`
	Qual   string  `json:"qual"`
}

type BaseQualPoint struct {
	Position int     `json:"position"`
	MeanQ    float64 `json:"mean_q"`
	GCPct    float64 `json:"gc_pct"`
}

type FastqStreamResponse struct {
	Engine       string             `json:"engine"`
	ElapsedMS    float64            `json:"elapsed_ms"`
	Compressed   bool               `json:"compressed"`
	TotalReads   int                `json:"total_reads"`
	TotalBases   int                `json:"total_bases"`
	MeanLen      float64            `json:"mean_len"`
	MeanGC       float64            `json:"mean_gc"`
	Q20Pct       float64            `json:"q20_pct"`
	Q30Pct       float64            `json:"q30_pct"`
	Offset       int                `json:"offset"`
	Limit        int                `json:"limit"`
	NextOffset   int                `json:"next_offset"`
	HasMore      bool               `json:"has_more"`
	Reads        []FastqReadPreview `json:"reads"`
	PerBaseQual  []BaseQualPoint    `json:"per_base_qual"`
	PlotChart    string             `json:"plot_chart"`
	PlotCSV      string             `json:"plot_csv"`
}

func FastqStream(req FastqStreamRequest) (FastqStreamResponse, error) {
	t0 := time.Now()
	limit := req.Limit
	if limit <= 0 {
		limit = 50
	}
	if limit > 200 {
		limit = 200
	}
	offset := req.Offset
	if offset < 0 {
		offset = 0
	}

	var reader io.Reader
	compressed := false
	if strings.TrimSpace(req.FastqGzB64) != "" {
		raw, err := base64.StdEncoding.DecodeString(strings.TrimSpace(req.FastqGzB64))
		if err != nil {
			return FastqStreamResponse{}, errors.New("FASTQ.gz Base64 解码失败")
		}
		gz, err := gzip.NewReader(bytes.NewReader(raw))
		if err != nil {
			return FastqStreamResponse{}, errors.New("无效的 gzip 压缩流")
		}
		defer gz.Close()
		reader = gz
		compressed = true
	} else {
		if strings.TrimSpace(req.FastqText) == "" {
			return FastqStreamResponse{}, errors.New("请提供 FASTQ 文本或上传 .fastq.gz 文件")
		}
		reader = strings.NewReader(req.FastqText)
	}

	const maxFastqDecompressedBytes = 64 * 1024 * 1024
	rawAll, err := io.ReadAll(io.LimitReader(reader, maxFastqDecompressedBytes+1))
	if err != nil {
		return FastqStreamResponse{}, fmt.Errorf("流式读取 FASTQ 失败：%v", err)
	}
	if len(rawAll) > maxFastqDecompressedBytes {
		return FastqStreamResponse{}, errors.New("FASTQ 解压后体积超过 64MB 安全上限（防解压炸弹保护）")
	}

	lines := strings.Split(strings.ReplaceAll(string(rawAll), "\r\n", "\n"), "\n")
	var previews []FastqReadPreview
	totalReads, totalBases, totalGC, q20Cnt, q30Cnt := 0, 0, 0, 0, 0

	const maxPosTrack = 300
	posQSum := make([]float64, maxPosTrack)
	posGC := make([]int, maxPosTrack)
	posCnt := make([]int, maxPosTrack)

	for i := 0; i+3 < len(lines); {
		hdr := strings.TrimSpace(lines[i])
		if hdr == "" {
			i++
			continue
		}
		if !strings.HasPrefix(hdr, "@") {
			i++
			continue
		}
		seq := strings.TrimSpace(lines[i+1])
		qual := strings.TrimSpace(lines[i+3])
		i += 4
		if seq == "" {
			continue
		}

		readIdx := totalReads
		totalReads++
		rLen := len(seq)
		totalBases += rLen

		rGC := 0
		rQSum := 0.0
		for p := 0; p < rLen; p++ {
			b := seq[p]
			isGC := b == 'G' || b == 'C' || b == 'g' || b == 'c'
			if isGC {
				rGC++
				totalGC++
			}
			q := 30
			if p < len(qual) {
				q = int(qual[p]) - 33
				if q < 0 {
					q = 0
				}
			}
			rQSum += float64(q)
			if q >= 20 {
				q20Cnt++
			}
			if q >= 30 {
				q30Cnt++
			}
			if p < maxPosTrack {
				posQSum[p] += float64(q)
				if isGC {
					posGC[p]++
				}
				posCnt[p]++
			}
		}

		if readIdx >= offset && len(previews) < limit {
			id := strings.Fields(strings.TrimPrefix(hdr, "@"))[0]
			previews = append(previews, FastqReadPreview{
				Index:  readIdx,
				ID:     id,
				Length: rLen,
				GCPct:  roundTo(float64(rGC)*100.0/float64(rLen), 2),
				MeanQ:  roundTo(rQSum/float64(rLen), 2),
				Seq:    seq,
				Qual:   qual,
			})
		}
	}

	if totalReads == 0 {
		return FastqStreamResponse{}, errors.New("未在输入流中解析到标准 4 行 FASTQ Reads")
	}

	var perBase []BaseQualPoint
	var csvBuf strings.Builder
	csvBuf.WriteString("position,mean_q,gc_pct\n")
	for p := 0; p < maxPosTrack; p++ {
		if posCnt[p] == 0 {
			continue
		}
		mq := roundTo(posQSum[p]/float64(posCnt[p]), 2)
		gc := roundTo(float64(posGC[p])*100.0/float64(posCnt[p]), 2)
		perBase = append(perBase, BaseQualPoint{Position: p + 1, MeanQ: mq, GCPct: gc})
		fmt.Fprintf(&csvBuf, "%d,%.2f,%.2f\n", p+1, mq, gc)
	}

	nextOffset := offset + len(previews)
	hasMore := nextOffset < totalReads

	return FastqStreamResponse{
		Engine:      EngineName,
		ElapsedMS:   roundTo(float64(time.Since(t0).Microseconds())/1000.0, 3),
		Compressed:  compressed,
		TotalReads:  totalReads,
		TotalBases:  totalBases,
		MeanLen:     roundTo(float64(totalBases)/float64(totalReads), 1),
		MeanGC:      roundTo(float64(totalGC)*100.0/float64(totalBases), 2),
		Q20Pct:      roundTo(float64(q20Cnt)*100.0/float64(totalBases), 2),
		Q30Pct:      roundTo(float64(q30Cnt)*100.0/float64(totalBases), 2),
		Offset:      offset,
		Limit:       limit,
		NextOffset:  nextOffset,
		HasMore:     hasMore,
		Reads:       previews,
		PerBaseQual: perBase,
		PlotChart:   "line",
		PlotCSV:     strings.TrimRight(csvBuf.String(), "\n"),
	}, nil
}

// ============================================================================
// 22. Sanger 4-Channel Chromatogram Trace (.ab1 / Simulated) & Reference Alignment
// ============================================================================

type SangerAlignRequest struct {
	AB1B64    string `json:"ab1_b64"`
	ReadSeq   string `json:"read_seq"`
	Reference string `json:"reference"`
	Qualities string `json:"qualities"` // Optional Phred+33 string
}

type SangerMismatch struct {
	Position int    `json:"position"` // 1-based
	RefBase  string `json:"ref_base"`
	ReadBase string `json:"read_base"`
	Quality  int    `json:"quality"`
}

type SangerTraceData struct {
	Bases  string `json:"bases"`
	RefAln string `json:"ref_aligned"`
	Quals  []int  `json:"quals"`
	TraceA []int  `json:"trace_a"`
	TraceC []int  `json:"trace_c"`
	TraceG []int  `json:"trace_g"`
	TraceT []int  `json:"trace_t"`
	Peaks  []int  `json:"peaks"`
}

type SangerAlignResponse struct {
	Engine     string           `json:"engine"`
	ElapsedMS  float64          `json:"elapsed_ms"`
	Source     string           `json:"source"` // ab1_binary | sequence_trace
	ReadLength int              `json:"read_length"`
	MeanQual   float64          `json:"mean_qual"`
	Identity   float64          `json:"identity"`
	Mismatches []SangerMismatch `json:"mismatches"`
	VizType    string           `json:"viz_type"`
	Trace      SangerTraceData  `json:"trace"`
	PlotChart  string           `json:"plot_chart"`
	PlotCSV    string           `json:"plot_csv"`
}

func parseAB1Binary(data []byte) (bases string, quals []int, chA, chC, chG, chT, peaks []int, err error) {
	if len(data) < 128 || string(data[:4]) != "ABIF" {
		return "", nil, nil, nil, nil, nil, nil, errors.New("无效的 ABIF (.ab1) 文件头")
	}
	numEntries := int(binary.BigEndian.Uint32(data[18:22]))
	dirOffset := int(binary.BigEndian.Uint32(data[26:30]))
	if dirOffset <= 0 || dirOffset+numEntries*28 > len(data) {
		return "", nil, nil, nil, nil, nil, nil, errors.New("ABIF 目录偏移越界")
	}

	readTagBytes := func(entryOff int) []byte {
		dataSize := int(binary.BigEndian.Uint32(data[entryOff+16 : entryOff+20]))
		if dataSize <= 4 {
			return data[entryOff+20 : entryOff+20+dataSize]
		}
		offset := int(binary.BigEndian.Uint32(data[entryOff+20 : entryOff+24]))
		if offset < 0 || offset+dataSize > len(data) {
			return nil
		}
		return data[offset : offset+dataSize]
	}

	toInt16Slice := func(b []byte) []int {
		out := make([]int, len(b)/2)
		for i := 0; i+1 < len(b); i += 2 {
			out[i/2] = int(int16(binary.BigEndian.Uint16(b[i : i+2])))
		}
		return out
	}

	order := "GATC"
	rawChannels := make([][]int, 4)
	for i := 0; i < numEntries; i++ {
		off := dirOffset + i*28
		tag := string(data[off : off+4])
		num := int(binary.BigEndian.Uint32(data[off+4 : off+8]))
		payload := readTagBytes(off)
		switch {
		case tag == "FWO_" && num == 1 && len(payload) >= 4:
			order = string(payload[:4])
		case tag == "PBAS" && (num == 1 || num == 2) && bases == "":
			bases = strings.ToUpper(string(payload))
		case tag == "PCON" && (num == 1 || num == 2) && len(quals) == 0:
			quals = make([]int, len(payload))
			for j, b := range payload {
				quals[j] = int(b)
			}
		case tag == "PLOC" && (num == 1 || num == 2) && len(peaks) == 0:
			peaks = toInt16Slice(payload)
		case tag == "DATA" && num >= 9 && num <= 12:
			rawChannels[num-9] = toInt16Slice(payload)
		}
	}
	for idx := 0; idx < 4 && idx < len(order); idx++ {
		switch order[idx] {
		case 'A':
			chA = rawChannels[idx]
		case 'C':
			chC = rawChannels[idx]
		case 'G':
			chG = rawChannels[idx]
		case 'T':
			chT = rawChannels[idx]
		}
	}
	if bases == "" {
		return "", nil, nil, nil, nil, nil, nil, errors.New("ABIF 文件中未解析到 PBAS 碱基序列")
	}
	return bases, quals, chA, chC, chG, chT, peaks, nil
}

func SangerAlignTrace(req SangerAlignRequest) (SangerAlignResponse, error) {
	t0 := time.Now()
	var bases string
	var quals, chA, chC, chG, chT, peaks []int
	source := "sequence_trace"

	if strings.TrimSpace(req.AB1B64) != "" {
		raw, err := base64.StdEncoding.DecodeString(strings.TrimSpace(req.AB1B64))
		if err != nil {
			return SangerAlignResponse{}, errors.New(".ab1 Base64 解码失败")
		}
		b, q, a, c, g, tt, pk, err := parseAB1Binary(raw)
		if err != nil {
			return SangerAlignResponse{}, err
		}
		bases, quals, chA, chC, chG, chT, peaks = b, q, a, c, g, tt, pk
		source = "ab1_binary"
	} else {
		_, seq := extractFirstDNA(req.ReadSeq)
		if len(seq) < 8 {
			return SangerAlignResponse{}, errors.New("请提供 Sanger 测序序列或上传 .ab1 文件")
		}
		bases = seq
		quals = make([]int, len(bases))
		for i := range bases {
			if i < len(req.Qualities) {
				quals[i] = int(req.Qualities[i]) - 33
			} else {
				// Realistic Sanger Phred profile (lower at 5'/3' ends, Q45-Q55 in core)
				edge := math.Min(float64(i), float64(len(bases)-1-i))
				quals[i] = int(math.Min(54, 24+edge*2.5))
			}
		}
		// Synthesize smooth Gaussian 4-channel trace points (8 samples/base) for SVG visualization
		const spb = 8
		nPts := len(bases) * spb
		chA, chC, chG, chT = make([]int, nPts), make([]int, nPts), make([]int, nPts), make([]int, nPts)
		peaks = make([]int, len(bases))
		for i, b := range bases {
			center := i*spb + spb/2
			peaks[i] = center
			amp := float64(450 + quals[i]*12)
			for d := -spb; d <= spb; d++ {
				p := center + d
				if p < 0 || p >= nPts {
					continue
				}
				val := int(amp * math.Exp(-float64(d*d)/5.5))
				noise := int(amp * 0.04)
				switch b {
				case 'A':
					chA[p] += val
					chC[p] += noise
				case 'C':
					chC[p] += val
					chG[p] += noise
				case 'G':
					chG[p] += val
					chT[p] += noise
				case 'T':
					chT[p] += val
					chA[p] += noise
				default:
					chA[p] += val / 3
					chC[p] += val / 3
				}
			}
		}
	}

	_, ref := extractFirstDNA(req.Reference)
	if ref == "" {
		ref = bases
	}
	// Find best ungapped shift offset aligning read against reference
	bestShift := 0
	bestMatches := -1
	for shift := -minInt(20, len(bases)/2); shift <= len(ref)-minInt(8, len(bases)); shift++ {
		m := 0
		for i := 0; i < len(bases); i++ {
			rp := shift + i
			if rp >= 0 && rp < len(ref) && ref[rp] == bases[i] {
				m++
			}
		}
		if m > bestMatches {
			bestMatches = m
			bestShift = shift
		}
	}

	var refAln strings.Builder
	var mismatches []SangerMismatch
	matched, compared := 0, 0
	qSum := 0
	var csvBuf strings.Builder
	csvBuf.WriteString("position,read_base,ref_base,quality\n")

	for i := 0; i < len(bases); i++ {
		q := 40
		if i < len(quals) {
			q = quals[i]
		}
		qSum += q
		rp := bestShift + i
		rb := byte('-')
		if rp >= 0 && rp < len(ref) {
			rb = ref[rp]
			compared++
			if rb == bases[i] {
				matched++
			} else {
				mismatches = append(mismatches, SangerMismatch{
					Position: i + 1,
					RefBase:  string(rb),
					ReadBase: string(bases[i]),
					Quality:  q,
				})
			}
		}
		refAln.WriteByte(rb)
		fmt.Fprintf(&csvBuf, "%d,%c,%c,%d\n", i+1, bases[i], rb, q)
	}
	ident := 100.0
	if compared > 0 {
		ident = roundTo(float64(matched)*100.0/float64(compared), 2)
	}

	// Cap SVG trace window to first 120 bases for snappy rendering
	capBases := minInt(len(bases), 120)
	capPts := minInt(len(chA), capBases*8)
	if len(peaks) > capBases && peaks[capBases-1]+8 < len(chA) {
		capPts = peaks[capBases-1] + 8
	}

	return SangerAlignResponse{
		Engine:     EngineName,
		ElapsedMS:  roundTo(float64(time.Since(t0).Microseconds())/1000.0, 3),
		Source:     source,
		ReadLength: len(bases),
		MeanQual:   roundTo(float64(qSum)/float64(len(bases)), 1),
		Identity:   ident,
		Mismatches: mismatches,
		VizType:    "sanger_trace",
		Trace: SangerTraceData{
			Bases:  bases[:capBases],
			RefAln: refAln.String()[:capBases],
			Quals:  quals[:minInt(len(quals), capBases)],
			TraceA: chA[:minInt(len(chA), capPts)],
			TraceC: chC[:minInt(len(chC), capPts)],
			TraceG: chG[:minInt(len(chG), capPts)],
			TraceT: chT[:minInt(len(chT), capPts)],
			Peaks:  peaks[:minInt(len(peaks), capBases)],
		},
		PlotChart: "line",
		PlotCSV:   strings.TrimRight(csvBuf.String(), "\n"),
	}, nil
}

// ============================================================================
// 23. AI Read-Write Vector Map Closed-Loop Tool Calling (sgRNA / ORF / Primers)
// ============================================================================

type AIDesignRequest struct {
	Sequence string `json:"sequence"`
	Start    int    `json:"start"`  // 1-based selected region start (0 = full)
	End      int    `json:"end"`    // 1-based selected region end (0 = full)
	Task     string `json:"task"`   // design_sgrna | predict_orf | design_primers
	PAM      string `json:"pam"`    // NGG (SpCas9) | TTTV (Cas12a)
	MinAA    int    `json:"min_aa"` // For predict_orf
}

type AIDesignCandidate struct {
	Rank           int          `json:"rank"`
	Label          string       `json:"label"`
	Sequence       string       `json:"sequence"`
	Score          float64      `json:"score"`
	Detail         string       `json:"detail"`
	FeatureToApply GJSONFeature `json:"feature_to_apply"`
}

type AIDesignResponse struct {
	Engine     string              `json:"engine"`
	ElapsedMS  float64             `json:"elapsed_ms"`
	Task       string              `json:"task"`
	Region     string              `json:"region"`
	Summary    string              `json:"summary"`
	Candidates []AIDesignCandidate `json:"candidates"`
}

func AIDesignTools(req AIDesignRequest) (AIDesignResponse, error) {
	t0 := time.Now()
	_, seq := extractFirstDNA(req.Sequence)
	if len(seq) < 25 {
		return AIDesignResponse{}, errors.New("请提供有效的质粒或目标 DNA 序列（≥25 bp）")
	}
	start := req.Start
	end := req.End
	if start < 1 {
		start = 1
	}
	if end <= 0 || end > len(seq) {
		end = len(seq)
	}
	if start > end {
		start, end = end, start
	}
	sub := seq[start-1 : end]
	task := strings.ToLower(strings.TrimSpace(req.Task))
	if task == "" {
		task = "design_sgrna"
	}

	var cands []AIDesignCandidate
	var summary string

	switch task {
	case "design_sgrna":
		pam := strings.ToUpper(strings.TrimSpace(req.PAM))
		if pam == "" {
			pam = "NGG"
		}
		// Scan + and - strands for SpCas9 (20nt + NGG)
		scoreSpacer := func(sp string) float64 {
			gc := GCPercent(sp)
			score := 100.0 - math.Abs(gc-52.0)*1.4
			if strings.HasSuffix(sp, "G") {
				score += 6.0 // favorable G at position 20
			}
			if strings.Contains(sp, "TTTT") {
				score -= 25.0 // Pol III terminator penalty
			}
			// Seed uniqueness check across full plasmid
			seed := sp[8:]
			if strings.Count(seq, seed)+strings.Count(ReverseComplement(seq), seed) > 1 {
				score -= 18.0
			}
			return roundTo(math.Max(10.0, math.Min(99.0, score)), 1)
		}
		// Plus strand: 20bp spacer followed by xGG
		for i := 0; i+23 <= len(sub); i++ {
			if sub[i+21] == 'G' && sub[i+22] == 'G' {
				sp := sub[i : i+20]
				sc := scoreSpacer(sp)
				absStart := start + i
				absEnd := absStart + 22
				cands = append(cands, AIDesignCandidate{
					Label:    fmt.Sprintf("sgRNA_+%d", absStart),
					Sequence: sp + " (" + sub[i+20:i+23] + ")",
					Score:    sc,
					Detail:   fmt.Sprintf("GC=%.1f%% · PAM=%s · 正链 %d..%d", GCPercent(sp), sub[i+20:i+23], absStart, absEnd),
					FeatureToApply: GJSONFeature{
						ID:     fmt.Sprintf("sgrna_p_%d", absStart),
						Name:   fmt.Sprintf("sgRNA_%d (+)", absStart),
						Type:   "sgRNA",
						Start:  absStart,
						End:    absEnd,
						Strand: 1,
						Color:  "#eb2f96",
						Notes:  map[string]string{"spacer": sp, "pam": sub[i+20 : i+23], "score": fmt.Sprintf("%.1f", sc)},
					},
				})
			}
		}
		// Minus strand: CCx followed by 20bp revcomp spacer
		for i := 0; i+23 <= len(sub); i++ {
			if sub[i] == 'C' && sub[i+1] == 'C' {
				sp := ReverseComplement(sub[i+3 : i+23])
				pamSeq := ReverseComplement(sub[i : i+3])
				sc := scoreSpacer(sp)
				absStart := start + i
				absEnd := absStart + 22
				cands = append(cands, AIDesignCandidate{
					Label:    fmt.Sprintf("sgRNA_-%d", absStart),
					Sequence: sp + " (" + pamSeq + ")",
					Score:    sc,
					Detail:   fmt.Sprintf("GC=%.1f%% · PAM=%s · 负链 %d..%d", GCPercent(sp), pamSeq, absStart, absEnd),
					FeatureToApply: GJSONFeature{
						ID:     fmt.Sprintf("sgrna_m_%d", absStart),
						Name:   fmt.Sprintf("sgRNA_%d (-)", absStart),
						Type:   "sgRNA",
						Start:  absStart,
						End:    absEnd,
						Strand: -1,
						Color:  "#eb2f96",
						Notes:  map[string]string{"spacer": sp, "pam": pamSeq, "score": fmt.Sprintf("%.1f", sc)},
					},
				})
			}
		}
		sort.Slice(cands, func(i, j int) bool { return cands[i].Score > cands[j].Score })
		if len(cands) > 10 {
			cands = cands[:10]
		}
		for i := range cands {
			cands[i].Rank = i + 1
		}
		summary = fmt.Sprintf("在选区 [%d..%d] 内设计并评分出 %d 条高特异性 SpCas9 (%s) sgRNA 候选，点击即可写入图谱", start, end, len(cands), pam)

	case "predict_orf":
		minAA := req.MinAA
		if minAA <= 0 {
			minAA = 30
		}
		scanStrand := func(s string, strand int) {
			for frame := 0; frame < 3; frame++ {
				for i := frame; i+3 <= len(s); i += 3 {
					if s[i:i+3] == "ATG" {
						for j := i + 3; j+3 <= len(s); j += 3 {
							cod := s[j : j+3]
							if cod == "TAA" || cod == "TAG" || cod == "TGA" {
								aaLen := (j - i) / 3
								if aaLen >= minAA {
									absS, absE := start+i, start+j+2
									if strand == -1 {
										absS = end - (j + 2)
										absE = end - i
									}
									cands = append(cands, AIDesignCandidate{
										Label:    fmt.Sprintf("ORF_%daa_%s", aaLen, map[int]string{1: "+", -1: "-"}[strand]),
										Sequence: TranslateDNA(s[i:j], 0, true),
										Score:    float64(aaLen),
										Detail:   fmt.Sprintf("%d aa (%d bp) · %s链 %d..%d", aaLen, j-i+3, map[int]string{1: "正", -1: "负"}[strand], absS, absE),
										FeatureToApply: GJSONFeature{
											ID:     fmt.Sprintf("orf_%d_%d", absS, absE),
											Name:   fmt.Sprintf("ORF_%daa", aaLen),
											Type:   "CDS",
											Start:  absS,
											End:    absE,
											Strand: strand,
											Color:  "#1677ff",
										},
									})
								}
								i = j
								break
							}
						}
					}
				}
			}
		}
		scanStrand(sub, 1)
		scanStrand(ReverseComplement(sub), -1)
		sort.Slice(cands, func(i, j int) bool { return cands[i].Score > cands[j].Score })
		if len(cands) > 10 {
			cands = cands[:10]
		}
		for i := range cands {
			cands[i].Rank = i + 1
		}
		summary = fmt.Sprintf("在选区 [%d..%d] 预测到 %d 个开放阅读框（≥%d aa），可一键标注至质粒图谱", start, end, len(cands), minAA)

	case "design_primers":
		if len(sub) < 40 {
			return AIDesignResponse{}, errors.New("设计扩增引物需要选区长度 ≥40 bp")
		}
		pickLen := func(s string) string {
			best := s[:minInt(20, len(s))]
			bestDiff := 999.0
			for l := 18; l <= 25 && l <= len(s); l++ {
				cand := s[:l]
				diff := math.Abs(primerTmNN(cand) - 60.0)
				if cand[l-1] == 'G' || cand[l-1] == 'C' {
					diff -= 0.8 // 3' GC clamp bonus
				}
				if diff < bestDiff {
					bestDiff = diff
					best = cand
				}
			}
			return best
		}
		fwd := pickLen(sub)
		rev := pickLen(ReverseComplement(sub))
		fTm, rTm := primerTmNN(fwd), primerTmNN(rev)
		cands = []AIDesignCandidate{
			{
				Rank:     1,
				Label:    fmt.Sprintf("Fwd_Primer (%d nt)", len(fwd)),
				Sequence: fwd,
				Score:    fTm,
				Detail:   fmt.Sprintf("Tm=%.1f°C · GC=%.1f%% · 结合 %d..%d (+)", fTm, GCPercent(fwd), start, start+len(fwd)-1),
				FeatureToApply: GJSONFeature{
					ID:     fmt.Sprintf("primer_f_%d", start),
					Name:   fmt.Sprintf("Fwd_%.0fC", fTm),
					Type:   "primer",
					Start:  start,
					End:    start + len(fwd) - 1,
					Strand: 1,
					Color:  "#faad14",
					Notes:  map[string]string{"seq": fwd, "tm": fmt.Sprintf("%.1f", fTm)},
				},
			},
			{
				Rank:     2,
				Label:    fmt.Sprintf("Rev_Primer (%d nt)", len(rev)),
				Sequence: rev,
				Score:    rTm,
				Detail:   fmt.Sprintf("Tm=%.1f°C · GC=%.1f%% · 结合 %d..%d (-)", rTm, GCPercent(rev), end-len(rev)+1, end),
				FeatureToApply: GJSONFeature{
					ID:     fmt.Sprintf("primer_r_%d", end),
					Name:   fmt.Sprintf("Rev_%.0fC", rTm),
					Type:   "primer",
					Start:  end - len(rev) + 1,
					End:    end,
					Strand: -1,
					Color:  "#faad14",
					Notes:  map[string]string{"seq": rev, "tm": fmt.Sprintf("%.1f", rTm)},
				},
			},
		}
		summary = fmt.Sprintf("为目标选区 [%d..%d]（%d bp）设计出一对退火平衡引物（ΔTm=%.1f°C）", start, end, len(sub), math.Abs(fTm-rTm))

	default:
		return AIDesignResponse{}, fmt.Errorf("不支持的 AI 图谱设计任务：%s", task)
	}

	return AIDesignResponse{
		Engine:     EngineName,
		ElapsedMS:  roundTo(float64(time.Since(t0).Microseconds())/1000.0, 3),
		Task:       task,
		Region:     fmt.Sprintf("%d..%d (%d bp)", start, end, len(sub)),
		Summary:    summary,
		Candidates: cands,
	}, nil
}

func cleanDNA(s string) string {
	var b strings.Builder
	b.Grow(len(s))
	for i := 0; i < len(s); i++ {
		c := s[i]
		if c >= 'a' && c <= 'z' {
			c -= 'a' - 'A'
		}
		if c >= 'A' && c <= 'Z' {
			b.WriteByte(c)
		}
	}
	return b.String()
}
