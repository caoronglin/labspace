package genome

import (
	"context"
	"strings"
	"testing"
)

func TestIndexAndWindow(t *testing.T) {
	raw := ">chr1 description\r\nACGT\r\nNNAA\r\nTT\r\n>chr2\r\nccgg"
	idx, err := Build(context.Background(), strings.NewReader(raw))
	if err != nil {
		t.Fatal(err)
	}
	if idx.TotalBases != 14 || len(idx.Contigs) != 2 || idx.Contigs[0].Length != 10 {
		t.Fatalf("%+v", idx)
	}
	for _, tc := range []struct {
		name       string
		start, end int64
		want       string
	}{
		{"chr1", 3, 9, "GTNNAAT"}, {"chr1", 10, 10, "T"}, {"chr2", 1, 4, "CCGG"},
	} {
		got, err := idx.Window(strings.NewReader(raw), tc.name, tc.start, tc.end)
		if err != nil || got != tc.want {
			t.Fatalf("%+v -> %q %v", tc, got, err)
		}
	}
	if _, err := idx.Window(strings.NewReader(raw), "chr1", 1, 11); err == nil {
		t.Fatal("out of range accepted")
	}
}
func TestRejectInvalidFastaInsteadOfWrongCoordinates(t *testing.T) {
	for _, raw := range []string{">chr\nACGT\nAC\nACGT\n", ">chr\nAC\n>chr\nAA\n", ">chr\nA C\n", ">chr\n", ">chr\nAC\n\nAA\n", "ACGT"} {
		if _, err := Build(context.Background(), strings.NewReader(raw)); err == nil {
			t.Fatalf("accepted %q", raw)
		}
	}
}
