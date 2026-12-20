package biotools

import (
	"bytes"
	"compress/gzip"
	"encoding/base64"
	"strings"
	"testing"
)

func TestFastqStreamRejectsGzipDecompressionBomb(t *testing.T) {
	// Generate a ~65 MiB stream of repetitive FASTQ-like bytes that compresses to < 100 KB
	var gzBuf bytes.Buffer
	gw := gzip.NewWriter(&gzBuf)
	chunk := bytes.Repeat([]byte("A"), 1<<20) // 1 MiB
	for i := 0; i < 65; i++ {
		if _, err := gw.Write(chunk); err != nil {
			t.Fatalf("gzip write failed: %v", err)
		}
	}
	if err := gw.Close(); err != nil {
		t.Fatalf("gzip close failed: %v", err)
	}

	_, err := FastqStream(FastqStreamRequest{
		FastqGzB64: base64.StdEncoding.EncodeToString(gzBuf.Bytes()),
		Limit:      10,
	})
	if err == nil {
		t.Fatalf("expected decompression bomb error for 65 MiB gzip payload, got nil")
	}
	if !strings.Contains(err.Error(), "64MB") {
		t.Fatalf("unexpected error message: %v", err)
	}
}
