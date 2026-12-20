package biotools

import (
	"encoding/base64"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"os"
	"strings"
)

// Dispatch invokes any of the 23 native Go BioTools modules by capability path
// and raw JSON payload. Shared by both the HTTP API and the offline CLI.
func Dispatch(module string, rawJSON []byte) (any, error) {
	mod := strings.TrimPrefix(strings.TrimSpace(module), "/")
	switch mod {
	case "tbtools/fasta-extract", "fasta-extract":
		var req FastaExtractRequest
		if err := json.Unmarshal(rawJSON, &req); err != nil {
			return nil, fmt.Errorf("invalid JSON: %w", err)
		}
		return FastaExtract(req)
	case "tbtools/fasta-stats", "fasta-stats":
		var req FastaStatsRequest
		if err := json.Unmarshal(rawJSON, &req); err != nil {
			return nil, fmt.Errorf("invalid JSON: %w", err)
		}
		return FastaStats(req)
	case "tbtools/fasta-manipulate", "fasta-manipulate":
		var req FastaManipulateRequest
		if err := json.Unmarshal(rawJSON, &req); err != nil {
			return nil, fmt.Errorf("invalid JSON: %w", err)
		}
		return FastaManipulate(req)
	case "tbtools/promoter-extract", "promoter-extract":
		var req PromoterExtractRequest
		if err := json.Unmarshal(rawJSON, &req); err != nil {
			return nil, fmt.Errorf("invalid JSON: %w", err)
		}
		return PromoterExtract(req)
	case "tbtools/gff3-extract", "gff3-extract":
		var req GFF3ExtractRequest
		if err := json.Unmarshal(rawJSON, &req); err != nil {
			return nil, fmt.Errorf("invalid JSON: %w", err)
		}
		return GFF3Extract(req)
	case "tbtools/motif-scan", "motif-scan":
		var req MotifScanRequest
		if err := json.Unmarshal(rawJSON, &req); err != nil {
			return nil, fmt.Errorf("invalid JSON: %w", err)
		}
		return MotifScan(req)
	case "tbtools/protein-batch", "protein-batch":
		var req ProteinBatchRequest
		if err := json.Unmarshal(rawJSON, &req); err != nil {
			return nil, fmt.Errorf("invalid JSON: %w", err)
		}
		return ProteinBatch(req)
	case "tbtools/table-merge", "table-merge":
		var req TableMergeRequest
		if err := json.Unmarshal(rawJSON, &req); err != nil {
			return nil, fmt.Errorf("invalid JSON: %w", err)
		}
		return TableMerge(req)
	case "tbtools/venn-sets", "venn-sets":
		var req VennSetsRequest
		if err := json.Unmarshal(rawJSON, &req); err != nil {
			return nil, fmt.Errorf("invalid JSON: %w", err)
		}
		return VennSets(req)
	case "tbtools/enrichment-ora", "enrichment-ora":
		var req EnrichmentORARequest
		if err := json.Unmarshal(rawJSON, &req); err != nil {
			return nil, fmt.Errorf("invalid JSON: %w", err)
		}
		return EnrichmentORA(req)
	case "tbtools/expr-normalize", "expr-normalize":
		var req ExprNormalizeRequest
		if err := json.Unmarshal(rawJSON, &req); err != nil {
			return nil, fmt.Errorf("invalid JSON: %w", err)
		}
		return ExprNormalize(req)
	case "tbtools/mcscanx-collinearity", "mcscanx", "mcscanx-collinearity":
		var req MCScanXRequest
		if err := json.Unmarshal(rawJSON, &req); err != nil {
			return nil, fmt.Errorf("invalid JSON: %w", err)
		}
		return MCScanXCollinearity(req)
	case "tbtools/kaks-calc", "kaks", "kaks-calc":
		var req KaKsRequest
		if err := json.Unmarshal(rawJSON, &req); err != nil {
			return nil, fmt.Errorf("invalid JSON: %w", err)
		}
		return KaKsCalc(req)
	case "tbtools/gene-structure-viz", "gene-structure-viz":
		var req GeneStructureVizRequest
		if err := json.Unmarshal(rawJSON, &req); err != nil {
			return nil, fmt.Errorf("invalid JSON: %w", err)
		}
		return GeneStructureViz(req)
	case "tbtools/phylo-tree", "phylo-tree":
		var req PhyloTreeRequest
		if err := json.Unmarshal(rawJSON, &req); err != nil {
			return nil, fmt.Errorf("invalid JSON: %w", err)
		}
		return PhyloTree(req)
	case "bioxmd/pdb-stats", "pdb-stats":
		var req PDBStatsRequest
		if err := json.Unmarshal(rawJSON, &req); err != nil {
			return nil, fmt.Errorf("invalid JSON: %w", err)
		}
		return PDBStats(req)
	case "bioxmd/xvg-analyze", "xvg-analyze":
		var req XVGAnalyzeRequest
		if err := json.Unmarshal(rawJSON, &req); err != nil {
			return nil, fmt.Errorf("invalid JSON: %w", err)
		}
		return XVGAnalyze(req)
	case "cloning/parse-gjson", "parse-gjson":
		var req ParseGJSONRequest
		if err := json.Unmarshal(rawJSON, &req); err != nil {
			return nil, fmt.Errorf("invalid JSON: %w", err)
		}
		return ParseGJSON(req)
	case "cloning/simulate", "cloning-simulate":
		var req CloningSimRequest
		if err := json.Unmarshal(rawJSON, &req); err != nil {
			return nil, fmt.Errorf("invalid JSON: %w", err)
		}
		return SimulateCloning(req)
	case "cloning/virtual-gel", "virtual-gel":
		var req VirtualGelRequest
		if err := json.Unmarshal(rawJSON, &req); err != nil {
			return nil, fmt.Errorf("invalid JSON: %w", err)
		}
		return VirtualGel(req)
	case "ngs/fastq-stream", "fastq-stream":
		var req FastqStreamRequest
		if err := json.Unmarshal(rawJSON, &req); err != nil {
			return nil, fmt.Errorf("invalid JSON: %w", err)
		}
		return FastqStream(req)
	case "sanger/align-trace", "sanger-align":
		var req SangerAlignRequest
		if err := json.Unmarshal(rawJSON, &req); err != nil {
			return nil, fmt.Errorf("invalid JSON: %w", err)
		}
		return SangerAlignTrace(req)
	case "cloning/ai-design", "ai-design":
		var req AIDesignRequest
		if err := json.Unmarshal(rawJSON, &req); err != nil {
			return nil, fmt.Errorf("invalid JSON: %w", err)
		}
		return AIDesignTools(req)
	default:
		return nil, fmt.Errorf("unknown biotools module: %s", module)
	}
}

func readFileOrStdin(path string, stdin io.Reader) (string, error) {
	if path == "" || path == "-" {
		b, err := io.ReadAll(stdin)
		return string(b), err
	}
	b, err := os.ReadFile(path)
	return string(b), err
}

func writeJSONOut(outPath string, stdout io.Writer, val any) error {
	b, err := json.MarshalIndent(val, "", "  ")
	if err != nil {
		return err
	}
	b = append(b, '\n')
	if outPath != "" && outPath != "-" {
		return os.WriteFile(outPath, b, 0o644)
	}
	_, err = stdout.Write(b)
	return err
}

// RunCLI executes the offline standalone `labgo biotools` CLI without needing
// a web server, database, or JVM.
func RunCLI(args []string, stdin io.Reader, stdout, stderr io.Writer) int {
	if len(args) == 0 || args[0] == "-h" || args[0] == "--help" || args[0] == "help" {
		fmt.Fprintln(stdout, "LabSpace Native Golang BioTools CLI (Zero-JVM, 23 Parallel Modules)")
		fmt.Fprintln(stdout, "")
		fmt.Fprintln(stdout, "Usage:")
		fmt.Fprintln(stdout, "  labgo biotools list                                  # 列出全部 23 个 Go 原生模块与运行时信息")
		fmt.Fprintln(stdout, "  labgo biotools run <module> [-i in.json] [-o out]    # 直接通过 JSON 运行任意模块")
		fmt.Fprintln(stdout, "  labgo biotools fasta-stats -f genome.fa [-o out]     # 离线 FASTA N50/L50 统计")
		fmt.Fprintln(stdout, "  labgo biotools protein-batch -f prot.fa [-o out]     # 离线蛋白理化性质批算")
		fmt.Fprintln(stdout, "  labgo biotools kaks -f cds_pairs.fa [-r 6.5e-9]      # 离线 Nei-Gojobori Ka/Ks 估算")
		fmt.Fprintln(stdout, "  labgo biotools mcscanx -c a.collinearity [-g a.gff]  # 离线 MCScanX 共线性区块解析")
		fmt.Fprintln(stdout, "  labgo biotools gff3-extract -g ref.fa -a gene.gff3   # 离线 GFF3 剪接 CDS/蛋白/启动子提取")
		fmt.Fprintln(stdout, "  labgo biotools phylo-tree -f aln.fa [-m nj|upgma]    # 离线快速 NJ/UPGMA 建树")
		fmt.Fprintln(stdout, "  labgo biotools parse-gjson -f vec.gb|.dna|.fa|.json  # 离线质粒统一 GJSON 解析")
		fmt.Fprintln(stdout, "  labgo biotools fastq-stream -f reads.fastq[.gz]      # 离线流式 FASTQ(.gz) 分页与 Q20/Q30 QC")
		fmt.Fprintln(stdout, "  labgo biotools sanger-align -f trace.ab1 [-r ref]    # 离线 Sanger .ab1 四通道峰图解析与比对")
		return 0
	}

	sub := args[0]
	rest := args[1:]

	switch sub {
	case "list", "info":
		if err := writeJSONOut("", stdout, Info()); err != nil {
			fmt.Fprintln(stderr, "error:", err)
			return 1
		}
		return 0

	case "run":
		if len(rest) == 0 {
			fmt.Fprintln(stderr, "usage: labgo biotools run <module> [-i input.json] [-o output.json]")
			return 2
		}
		mod := rest[0]
		fs := flag.NewFlagSet("run", flag.ContinueOnError)
		fs.SetOutput(stderr)
		inPath := fs.String("i", "-", "input JSON file path (or - for stdin)")
		outPath := fs.String("o", "", "output JSON file path (default stdout)")
		if err := fs.Parse(rest[1:]); err != nil {
			return 2
		}
		raw, err := readFileOrStdin(*inPath, stdin)
		if err != nil {
			fmt.Fprintln(stderr, "read input:", err)
			return 1
		}
		res, err := Dispatch(mod, []byte(raw))
		if err != nil {
			fmt.Fprintln(stderr, "error:", err)
			return 1
		}
		if err := writeJSONOut(*outPath, stdout, res); err != nil {
			fmt.Fprintln(stderr, "write output:", err)
			return 1
		}
		return 0

	case "fasta-stats":
		fs := flag.NewFlagSet("fasta-stats", flag.ContinueOnError)
		fs.SetOutput(stderr)
		fa := fs.String("f", "-", "FASTA file path")
		out := fs.String("o", "", "output JSON path")
		if err := fs.Parse(rest); err != nil {
			return 2
		}
		txt, err := readFileOrStdin(*fa, stdin)
		if err != nil {
			fmt.Fprintln(stderr, "error:", err)
			return 1
		}
		res, err := FastaStats(FastaStatsRequest{Fasta: txt})
		if err != nil {
			fmt.Fprintln(stderr, "error:", err)
			return 1
		}
		_ = writeJSONOut(*out, stdout, res)
		return 0

	case "protein-batch":
		fs := flag.NewFlagSet("protein-batch", flag.ContinueOnError)
		fs.SetOutput(stderr)
		fa := fs.String("f", "-", "protein FASTA file path")
		out := fs.String("o", "", "output JSON path")
		if err := fs.Parse(rest); err != nil {
			return 2
		}
		txt, err := readFileOrStdin(*fa, stdin)
		if err != nil {
			fmt.Fprintln(stderr, "error:", err)
			return 1
		}
		res, err := ProteinBatch(ProteinBatchRequest{Fasta: txt})
		if err != nil {
			fmt.Fprintln(stderr, "error:", err)
			return 1
		}
		_ = writeJSONOut(*out, stdout, res)
		return 0

	case "kaks":
		fs := flag.NewFlagSet("kaks", flag.ContinueOnError)
		fs.SetOutput(stderr)
		fa := fs.String("f", "-", "aligned CDS FASTA file path")
		pairsFile := fs.String("p", "", "optional pairs file")
		rate := fs.Float64("r", 6.5e-9, "synonymous mutation rate per site per year")
		out := fs.String("o", "", "output JSON path")
		if err := fs.Parse(rest); err != nil {
			return 2
		}
		txt, err := readFileOrStdin(*fa, stdin)
		if err != nil {
			fmt.Fprintln(stderr, "error:", err)
			return 1
		}
		var pairTxt string
		if *pairsFile != "" {
			pairTxt, err = readFileOrStdin(*pairsFile, stdin)
			if err != nil {
				fmt.Fprintln(stderr, "error:", err)
				return 1
			}
		}
		res, err := KaKsCalc(KaKsRequest{CDSFasta: txt, Pairs: pairTxt, MutationRate: *rate})
		if err != nil {
			fmt.Fprintln(stderr, "error:", err)
			return 1
		}
		_ = writeJSONOut(*out, stdout, res)
		return 0

	case "mcscanx":
		fs := flag.NewFlagSet("mcscanx", flag.ContinueOnError)
		fs.SetOutput(stderr)
		col := fs.String("c", "-", "MCScanX .collinearity or link table path")
		gff := fs.String("g", "", "optional .gff coordinate file")
		minPairs := fs.Int("min-pairs", 1, "minimum gene pairs per block")
		out := fs.String("o", "", "output JSON path")
		if err := fs.Parse(rest); err != nil {
			return 2
		}
		colTxt, err := readFileOrStdin(*col, stdin)
		if err != nil {
			fmt.Fprintln(stderr, "error:", err)
			return 1
		}
		var gffTxt string
		if *gff != "" {
			gffTxt, err = readFileOrStdin(*gff, stdin)
			if err != nil {
				fmt.Fprintln(stderr, "error:", err)
				return 1
			}
		}
		res, err := MCScanXCollinearity(MCScanXRequest{Collinearity: colTxt, GFF: gffTxt, MinPairs: *minPairs})
		if err != nil {
			fmt.Fprintln(stderr, "error:", err)
			return 1
		}
		_ = writeJSONOut(*out, stdout, res)
		return 0

	case "gff3-extract":
		fs := flag.NewFlagSet("gff3-extract", flag.ContinueOnError)
		fs.SetOutput(stderr)
		genome := fs.String("g", "", "reference genome FASTA file")
		gff := fs.String("a", "-", "GFF3/GTF annotation file")
		mode := fs.String("m", "cds", "mode: cds|protein|promoter|gene_structure")
		up := fs.Int("u", 2000, "promoter upstream bp")
		out := fs.String("o", "", "output JSON path")
		if err := fs.Parse(rest); err != nil {
			return 2
		}
		gffTxt, err := readFileOrStdin(*gff, stdin)
		if err != nil {
			fmt.Fprintln(stderr, "error:", err)
			return 1
		}
		var genTxt string
		if *genome != "" {
			genTxt, err = readFileOrStdin(*genome, stdin)
			if err != nil {
				fmt.Fprintln(stderr, "error:", err)
				return 1
			}
		}
		res, err := GFF3Extract(GFF3ExtractRequest{GenomeFasta: genTxt, GFF3: gffTxt, Mode: *mode, Upstream: *up})
		if err != nil {
			fmt.Fprintln(stderr, "error:", err)
			return 1
		}
		_ = writeJSONOut(*out, stdout, res)
		return 0

	case "phylo-tree":
		fs := flag.NewFlagSet("phylo-tree", flag.ContinueOnError)
		fs.SetOutput(stderr)
		fa := fs.String("f", "-", "aligned FASTA file")
		method := fs.String("m", "nj", "method: nj|upgma")
		model := fs.String("model", "jc69", "distance model: jc69|p_dist|poisson")
		out := fs.String("o", "", "output JSON path")
		if err := fs.Parse(rest); err != nil {
			return 2
		}
		txt, err := readFileOrStdin(*fa, stdin)
		if err != nil {
			fmt.Fprintln(stderr, "error:", err)
			return 1
		}
		res, err := PhyloTree(PhyloTreeRequest{Fasta: txt, Method: *method, Model: *model})
		if err != nil {
			fmt.Fprintln(stderr, "error:", err)
			return 1
		}
		_ = writeJSONOut(*out, stdout, res)
		return 0


	case "parse-gjson":
		fs := flag.NewFlagSet("parse-gjson", flag.ContinueOnError)
		fs.SetOutput(stderr)
		fp := fs.String("f", "-", "GenBank/FASTA/GJSON/SnapGene .dna file path")
		topo := fs.String("t", "", "topology override: circular|linear")
		out := fs.String("o", "", "output JSON path")
		if err := fs.Parse(rest); err != nil {
			return 2
		}
		var raw []byte
		var err error
		if *fp == "" || *fp == "-" {
			raw, err = io.ReadAll(stdin)
		} else {
			raw, err = os.ReadFile(*fp)
		}
		if err != nil {
			fmt.Fprintln(stderr, "error:", err)
			return 1
		}
		req := ParseGJSONRequest{Format: "auto", Topology: *topo}
		if strings.HasSuffix(strings.ToLower(*fp), ".dna") || (len(raw) >= 14 && raw[0] == 0x09 && strings.Contains(string(raw[:14]), "SnapGene")) {
			req.Format = "snapgene"
			req.SnapGeneB64 = base64.StdEncoding.EncodeToString(raw)
		} else {
			req.Content = string(raw)
		}
		res, err := ParseGJSON(req)
		if err != nil {
			fmt.Fprintln(stderr, "error:", err)
			return 1
		}
		_ = writeJSONOut(*out, stdout, res)
		return 0

	case "fastq-stream":
		fs := flag.NewFlagSet("fastq-stream", flag.ContinueOnError)
		fs.SetOutput(stderr)
		fp := fs.String("f", "-", "FASTQ or FASTQ.gz file path")
		offset := fs.Int("offset", 0, "cursor read offset")
		limit := fs.Int("limit", 50, "reads per page")
		out := fs.String("o", "", "output JSON path")
		if err := fs.Parse(rest); err != nil {
			return 2
		}
		var raw []byte
		var err error
		if *fp == "" || *fp == "-" {
			raw, err = io.ReadAll(stdin)
		} else {
			raw, err = os.ReadFile(*fp)
		}
		if err != nil {
			fmt.Fprintln(stderr, "error:", err)
			return 1
		}
		req := FastqStreamRequest{Offset: *offset, Limit: *limit}
		if (len(raw) >= 2 && raw[0] == 0x1f && raw[1] == 0x8b) || strings.HasSuffix(strings.ToLower(*fp), ".gz") {
			req.FastqGzB64 = base64.StdEncoding.EncodeToString(raw)
		} else {
			req.FastqText = string(raw)
		}
		res, err := FastqStream(req)
		if err != nil {
			fmt.Fprintln(stderr, "error:", err)
			return 1
		}
		_ = writeJSONOut(*out, stdout, res)
		return 0

	case "sanger-align":
		fs := flag.NewFlagSet("sanger-align", flag.ContinueOnError)
		fs.SetOutput(stderr)
		fp := fs.String("f", "", "Sanger .ab1 binary file path")
		ref := fs.String("r", "", "optional reference sequence")
		out := fs.String("o", "", "output JSON path")
		if err := fs.Parse(rest); err != nil {
			return 2
		}
		raw, err := os.ReadFile(*fp)
		if err != nil {
			fmt.Fprintln(stderr, "error:", err)
			return 1
		}
		res, err := SangerAlignTrace(SangerAlignRequest{
			AB1B64:    base64.StdEncoding.EncodeToString(raw),
			Reference: *ref,
		})
		if err != nil {
			fmt.Fprintln(stderr, "error:", err)
			return 1
		}
		_ = writeJSONOut(*out, stdout, res)
		return 0

	default:
		fmt.Fprintf(stderr, "unknown subcommand %q (try: labgo biotools --help)\n", sub)
		return 2
	}
}
