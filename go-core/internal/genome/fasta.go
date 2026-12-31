// Package genome provides a bounded, native indexed FASTA reader. Coordinates
// are 1-based inclusive. It never copies the complete reference into memory.
package genome

import (
	"bufio"
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"strings"
	"unicode/utf8"
)

const (
	MaxContigs              = 100000
	MaxWindow               = 20000
	MaxReferenceBytes int64 = 8 << 30
)

type Contig struct {
	Name      string `json:"name"`
	Length    int64  `json:"length"`
	offset    int64
	lineBases int64
	lineWidth int64
}

type Index struct {
	Contigs    []Contig `json:"contigs"`
	TotalBases int64    `json:"totalBases"`
	byName     map[string]int
}

// Build validates the fixed-width sequence layout used by FASTA indices.
// A last shorter line is fine; irregular intermediate wrapping is rejected
// instead of returning a plausible but incorrect genomic interval.
func Build(ctx context.Context, source io.Reader) (*Index, error) {
	r := bufio.NewReaderSize(source, 4<<20)
	idx := &Index{Contigs: []Contig{}, byName: map[string]int{}}
	var current *Contig
	var pos, previousBases, previousWidth int64
	flush := func() error {
		if current == nil {
			return nil
		}
		if current.Length == 0 {
			return errors.New("empty FASTA contig")
		}
		if _, ok := idx.byName[current.Name]; ok {
			return errors.New("duplicate FASTA contig name")
		}
		if len(idx.Contigs) >= MaxContigs {
			return errors.New("too many FASTA contigs")
		}
		idx.byName[current.Name] = len(idx.Contigs)
		idx.TotalBases += current.Length
		idx.Contigs = append(idx.Contigs, *current)
		return nil
	}
	for {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		line, err := r.ReadSlice('\n')
		if err == bufio.ErrBufferFull {
			return nil, errors.New("FASTA lines must be wrapped below 4 MiB")
		}
		if err != nil && err != io.EOF {
			return nil, err
		}
		width := int64(len(line))
		if width == 0 {
			break
		}
		text := bytes.TrimRight(line, "\r\n")
		switch {
		case bytes.HasPrefix(text, []byte(">")):
			if err := flush(); err != nil {
				return nil, err
			}
			fields := bytes.Fields(text[1:])
			if len(fields) == 0 || len(fields[0]) > 256 || !utf8.Valid(fields[0]) {
				return nil, errors.New("invalid FASTA header")
			}
			current = &Contig{Name: string(fields[0])}
			previousBases, previousWidth = 0, 0
		case len(text) == 0 && current == nil:
			// Leading whitespace is harmless; gaps inside a sequence are not.
		default:
			if current == nil || len(text) == 0 {
				return nil, errors.New("invalid empty or missing FASTA record")
			}
			for _, c := range text {
				if !(c >= 'A' && c <= 'Z' || c >= 'a' && c <= 'z' || c == '-' || c == '.' || c == '*') {
					return nil, errors.New("invalid FASTA sequence character")
				}
			}
			n := int64(len(text))
			if current.Length == 0 {
				current.offset, current.lineBases, current.lineWidth = pos, n, width
			} else if previousBases != current.lineBases || previousWidth != current.lineWidth || n > current.lineBases {
				return nil, errors.New("irregular FASTA line wrapping; normalize the reference first")
			}
			current.Length += n
			previousBases, previousWidth = n, width
		}
		pos += width
		if pos > MaxReferenceBytes {
			return nil, errors.New("reference exceeds 8 GiB index limit")
		}
		if err == io.EOF {
			break
		}
	}
	if err := flush(); err != nil {
		return nil, err
	}
	if len(idx.Contigs) == 0 {
		return nil, errors.New("no FASTA contigs found")
	}
	return idx, nil
}

func (i *Index) Window(source io.ReaderAt, name string, start, end int64) (string, error) {
	n, ok := i.byName[name]
	if !ok {
		return "", errors.New("contig not found")
	}
	c := i.Contigs[n]
	if start < 1 || end < start || end > c.Length || end-start+1 > MaxWindow {
		return "", fmt.Errorf("use a 1-based interval within the contig, up to %d bases", MaxWindow)
	}
	offset := func(bp int64) int64 {
		bp--
		return c.offset + bp/c.lineBases*c.lineWidth + bp%c.lineBases
	}
	first, last := offset(start), offset(end)
	raw := make([]byte, last-first+1)
	if _, err := source.ReadAt(raw, first); err != nil {
		return "", err
	}
	buf := make([]byte, 0, end-start+1)
	for _, b := range raw {
		if b != '\r' && b != '\n' {
			buf = append(buf, b)
		}
	}
	if int64(len(buf)) != end-start+1 {
		return "", errors.New("reference changed or index no longer matches")
	}
	return strings.ToUpper(string(buf)), nil
}
