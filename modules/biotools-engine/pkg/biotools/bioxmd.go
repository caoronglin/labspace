package biotools

import (
	"errors"
	"fmt"
	"math"
	"runtime"
	"sort"
	"strconv"
	"strings"
	"time"
)

// ---------- 12. BioXMD PDB Structure Stats (Rg / B-factor / Disulfides / Chain FASTA) ----------

type PDBStatsRequest struct {
	PDB string `json:"pdb"`
}

type DisulfideCandidate struct {
	ChainA           string  `json:"chain_a"`
	ResSeqA          int     `json:"res_seq_a"`
	ChainB           string  `json:"chain_b"`
	ResSeqB          int     `json:"res_seq_b"`
	DistanceAngstrom float64 `json:"distance_angstrom"`
}

type PDBStatsResponse struct {
	Engine                   string               `json:"engine"`
	ElapsedMS                float64              `json:"elapsed_ms"`
	AtomCount                int                  `json:"atom_count"`
	ResidueCount             int                  `json:"residue_count"`
	ChainCount               int                  `json:"chain_count"`
	RadiusOfGyrationAngstrom float64              `json:"radius_of_gyration_angstrom"`
	BFactorMin               float64              `json:"bfactor_min"`
	BFactorMean              float64              `json:"bfactor_mean"`
	BFactorMax               float64              `json:"bfactor_max"`
	DisulfideCandidates      []DisulfideCandidate `json:"disulfide_candidates"`
	Fasta                    string               `json:"fasta"`
}

var res3To1 = map[string]byte{
	"ALA": 'A', "ARG": 'R', "ASN": 'N', "ASP": 'D', "CYS": 'C',
	"GLN": 'Q', "GLU": 'E', "GLY": 'G', "HIS": 'H', "ILE": 'I',
	"LEU": 'L', "LYS": 'K', "MET": 'M', "PHE": 'F', "PRO": 'P',
	"SER": 'S', "THR": 'T', "TRP": 'W', "TYR": 'Y', "VAL": 'V',
}

func PDBStats(req PDBStatsRequest) (PDBStatsResponse, error) {
	t0 := time.Now()
	if strings.TrimSpace(req.PDB) == "" {
		return PDBStatsResponse{}, errors.New("请提供 PDB 结构坐标文本")
	}

	type atomPt struct {
		x, y, z float64
	}
	type sgPt struct {
		chain  string
		resSeq int
		x, y, z float64
	}
	type resKey struct {
		chain  string
		resSeq int
	}

	var atoms []atomPt
	var sgs []sgPt
	var bfactors []float64
	seenRes := make(map[resKey]bool)
	chainSeq := make(map[string][]byte)
	var chainOrder []string
	chainSeen := make(map[string]bool)

	for _, line := range strings.Split(req.PDB, "\n") {
		if !strings.HasPrefix(line, "ATOM  ") && !strings.HasPrefix(line, "HETATM") {
			continue
		}
		if len(line) < 54 {
			continue
		}
		atomName := strings.TrimSpace(line[12:16])
		resName := strings.TrimSpace(line[17:20])
		chain := strings.TrimSpace(line[21:22])
		if chain == "" {
			chain = "A"
		}
		resSeq, err := strconv.Atoi(strings.TrimSpace(line[22:26]))
		if err != nil {
			continue
		}
		x, errX := strconv.ParseFloat(strings.TrimSpace(line[30:38]), 64)
		y, errY := strconv.ParseFloat(strings.TrimSpace(line[38:46]), 64)
		z, errZ := strconv.ParseFloat(strings.TrimSpace(line[46:54]), 64)
		if errX != nil || errY != nil || errZ != nil {
			continue
		}
		atoms = append(atoms, atomPt{x: x, y: y, z: z})
		if len(line) >= 66 {
			if bf, errB := strconv.ParseFloat(strings.TrimSpace(line[60:66]), 64); errB == nil {
				bfactors = append(bfactors, bf)
			}
		}

		if strings.HasPrefix(line, "ATOM  ") {
			rk := resKey{chain: chain, resSeq: resSeq}
			if !seenRes[rk] {
				seenRes[rk] = true
				if !chainSeen[chain] {
					chainSeen[chain] = true
					chainOrder = append(chainOrder, chain)
				}
				aa := byte('X')
				if mapped, ok := res3To1[strings.ToUpper(resName)]; ok {
					aa = mapped
				}
				chainSeq[chain] = append(chainSeq[chain], aa)
			}
			if strings.ToUpper(resName) == "CYS" && atomName == "SG" {
				sgs = append(sgs, sgPt{chain: chain, resSeq: resSeq, x: x, y: y, z: z})
			}
		}
	}

	if len(atoms) == 0 {
		return PDBStatsResponse{}, errors.New("未在输入文本中检测到合法 PDB ATOM 坐标记录")
	}

	var cx, cy, cz float64
	for _, a := range atoms {
		cx += a.x
		cy += a.y
		cz += a.z
	}
	nf := float64(len(atoms))
	cx /= nf
	cy /= nf
	cz /= nf

	sumSq := 0.0
	for _, a := range atoms {
		dx, dy, dz := a.x-cx, a.y-cy, a.z-cz
		sumSq += dx*dx + dy*dy + dz*dz
	}
	rg := math.Sqrt(sumSq / nf)

	bMin, bMax, bMean := 0.0, 0.0, 0.0
	if len(bfactors) > 0 {
		bMin, bMax = bfactors[0], bfactors[0]
		sum := 0.0
		for _, bf := range bfactors {
			if bf < bMin {
				bMin = bf
			}
			if bf > bMax {
				bMax = bf
			}
			sum += bf
		}
		bMean = sum / float64(len(bfactors))
	}

	disulfides := make([]DisulfideCandidate, 0)
	for i := 0; i < len(sgs); i++ {
		for j := i + 1; j < len(sgs); j++ {
			if sgs[i].chain == sgs[j].chain && sgs[i].resSeq == sgs[j].resSeq {
				continue
			}
			dx, dy, dz := sgs[i].x-sgs[j].x, sgs[i].y-sgs[j].y, sgs[i].z-sgs[j].z
			dist := math.Sqrt(dx*dx + dy*dy + dz*dz)
			if dist <= 2.5 {
				disulfides = append(disulfides, DisulfideCandidate{
					ChainA:           sgs[i].chain,
					ResSeqA:          sgs[i].resSeq,
					ChainB:           sgs[j].chain,
					ResSeqB:          sgs[j].resSeq,
					DistanceAngstrom: roundTo(dist, 3),
				})
			}
		}
	}

	sort.Strings(chainOrder)
	var fastaBuf strings.Builder
	for idx, ch := range chainOrder {
		if idx > 0 {
			fastaBuf.WriteByte('\n')
		}
		seq := string(chainSeq[ch])
		fmt.Fprintf(&fastaBuf, ">chain_%s (len=%d)\n%s", ch, len(seq), seq)
	}

	return PDBStatsResponse{
		Engine:                   EngineName,
		ElapsedMS:                roundTo(float64(time.Since(t0).Microseconds())/1000.0, 3),
		AtomCount:                len(atoms),
		ResidueCount:             len(seenRes),
		ChainCount:               len(chainOrder),
		RadiusOfGyrationAngstrom: roundTo(rg, 3),
		BFactorMin:               roundTo(bMin, 2),
		BFactorMean:              roundTo(bMean, 2),
		BFactorMax:               roundTo(bMax, 2),
		DisulfideCandidates:      disulfides,
		Fasta:                    fastaBuf.String(),
	}, nil
}

// ---------- 13. BioXMD GROMACS .xvg Trajectory Analyzer ----------

type XVGAnalyzeRequest struct {
	XVG string `json:"xvg"`
}

type XVGAnalyzeResponse struct {
	Engine              string  `json:"engine"`
	ElapsedMS           float64 `json:"elapsed_ms"`
	Title               string  `json:"title"`
	XAxis               string  `json:"xaxis"`
	YAxis               string  `json:"yaxis"`
	Points              int     `json:"points"`
	Mean                float64 `json:"mean"`
	SD                  float64 `json:"sd"`
	Min                 float64 `json:"min"`
	Max                 float64 `json:"max"`
	EquilibriumTailMean float64 `json:"equilibrium_tail_mean"`
	EquilibriumTailSD   float64 `json:"equilibrium_tail_sd"`
	PlotChart           string  `json:"plot_chart"`
	PlotCSV             string  `json:"plot_csv"`
}

func extractQuoted(s string) string {
	first := strings.IndexByte(s, '"')
	last := strings.LastIndexByte(s, '"')
	if first >= 0 && last > first {
		return s[first+1 : last]
	}
	return ""
}

func XVGAnalyze(req XVGAnalyzeRequest) (XVGAnalyzeResponse, error) {
	t0 := time.Now()
	if strings.TrimSpace(req.XVG) == "" {
		return XVGAnalyzeResponse{}, errors.New("请提供 GROMACS .xvg 数据文本")
	}

	title, xaxis, yaxis := "GROMACS Trajectory", "Time", "Value"
	var xs, ys []float64

	for _, rawLine := range strings.Split(req.XVG, "\n") {
		line := strings.TrimSpace(rawLine)
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		if strings.HasPrefix(line, "@") {
			lower := strings.ToLower(line)
			if strings.Contains(lower, " title ") {
				if q := extractQuoted(line); q != "" {
					title = q
				}
			} else if strings.Contains(lower, "xaxis") && strings.Contains(lower, "label") {
				if q := extractQuoted(line); q != "" {
					xaxis = q
				}
			} else if strings.Contains(lower, "yaxis") && strings.Contains(lower, "label") {
				if q := extractQuoted(line); q != "" {
					yaxis = q
				}
			}
			continue
		}
		fields := strings.Fields(line)
		if len(fields) < 2 {
			continue
		}
		x, err1 := strconv.ParseFloat(fields[0], 64)
		y, err2 := strconv.ParseFloat(fields[1], 64)
		if err1 == nil && err2 == nil {
			xs = append(xs, x)
			ys = append(ys, y)
		}
	}

	if len(ys) == 0 {
		return XVGAnalyzeResponse{}, errors.New("未解析到有效数值轨迹点")
	}

	calcStats := func(vals []float64) (mean, sd, minV, maxV float64) {
		minV, maxV = vals[0], vals[0]
		sum := 0.0
		for _, v := range vals {
			if v < minV {
				minV = v
			}
			if v > maxV {
				maxV = v
			}
			sum += v
		}
		mean = sum / float64(len(vals))
		vsum := 0.0
		for _, v := range vals {
			d := v - mean
			vsum += d * d
		}
		sd = math.Sqrt(vsum / float64(len(vals)))
		return
	}

	mean, sd, minV, maxV := calcStats(ys)
	tailStart := len(ys) / 2
	tMean, tSD, _, _ := calcStats(ys[tailStart:])

	var csvBuf strings.Builder
	csvBuf.WriteString("x,y\n")
	step := 1
	if len(xs) > 500 {
		step = len(xs) / 500
	}
	for i := 0; i < len(xs); i += step {
		fmt.Fprintf(&csvBuf, "%s,%s\n", strconv.FormatFloat(xs[i], 'f', -1, 64), strconv.FormatFloat(ys[i], 'f', -1, 64))
	}

	return XVGAnalyzeResponse{
		Engine:              EngineName,
		ElapsedMS:           roundTo(float64(time.Since(t0).Microseconds())/1000.0, 3),
		Title:               title,
		XAxis:               xaxis,
		YAxis:               yaxis,
		Points:              len(ys),
		Mean:                roundTo(mean, 4),
		SD:                  roundTo(sd, 4),
		Min:                 roundTo(minV, 4),
		Max:                 roundTo(maxV, 4),
		EquilibriumTailMean: roundTo(tMean, 4),
		EquilibriumTailSD:   roundTo(tSD, 4),
		PlotChart:           "line",
		PlotCSV:             strings.TrimRight(csvBuf.String(), "\n"),
	}, nil
}

// EngineInfo returns runtime metadata for the native Go BioTools engine.
type EngineInfo struct {
	Engine       string   `json:"engine"`
	GoVersion    string   `json:"go_version"`
	CPUs         int      `json:"cpus"`
	MaxWorkers   int      `json:"max_workers"`
	ZeroJVM      bool     `json:"zero_jvm"`
	Capabilities []string `json:"capabilities"`
}

func Info() EngineInfo {
	return EngineInfo{
		Engine:     EngineName,
		GoVersion:  runtime.Version(),
		CPUs:       runtime.NumCPU(),
		MaxWorkers: workerCount(64),
		ZeroJVM:    true,
		Capabilities: []string{
			"tbtools/fasta-extract",
			"tbtools/fasta-stats",
			"tbtools/fasta-manipulate",
			"tbtools/promoter-extract",
			"tbtools/gff3-extract",
			"tbtools/motif-scan",
			"tbtools/protein-batch",
			"tbtools/table-merge",
			"tbtools/venn-sets",
			"tbtools/enrichment-ora",
			"tbtools/expr-normalize",
			"tbtools/mcscanx-collinearity",
			"tbtools/kaks-calc",
			"tbtools/gene-structure-viz",
			"tbtools/phylo-tree",
			"bioxmd/pdb-stats",
			"bioxmd/xvg-analyze",
			"cloning/parse-gjson",
			"cloning/simulate",
			"cloning/virtual-gel",
			"ngs/fastq-stream",
			"sanger/align-trace",
			"cloning/ai-design",
		},
	}
}

// HasCapability reports whether the given capability path is supported by the native Go engine.
func HasCapability(path string) bool {
	norm := strings.TrimPrefix(strings.TrimSpace(path), "/")
	for _, c := range Info().Capabilities {
		if c == norm {
			return true
		}
	}
	return false
}
