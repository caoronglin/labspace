package httpapi

import (
	"context"
	"errors"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	"labspace.local/go-core/internal/genome"
	"labspace.local/go-core/internal/labfiles"
)

type referenceCacheEntry struct {
	info  os.FileInfo
	index *genome.Index
	at    time.Time
}

var referenceCache = struct {
	sync.Mutex
	data map[string]referenceCacheEntry
}{data: map[string]referenceCacheEntry{}}
var referenceIndexSlots = make(chan struct{}, 2)

func sameReference(a, b os.FileInfo) bool {
	return os.SameFile(a, b) && a.Size() == b.Size() && a.ModTime().Equal(b.ModTime())
}
func referenceVersion(info os.FileInfo) string {
	return strconv.FormatInt(info.Size(), 10) + "-" + strconv.FormatInt(info.ModTime().UnixNano(), 10)
}
func referenceIndex(ctx context.Context, key string, file *os.File, info os.FileInfo) (*genome.Index, error) {
	referenceCache.Lock()
	cached, ok := referenceCache.data[key]
	referenceCache.Unlock()
	if ok && sameReference(cached.info, info) {
		return cached.index, nil
	}
	select {
	case referenceIndexSlots <- struct{}{}:
		defer func() { <-referenceIndexSlots }()
	case <-ctx.Done():
		return nil, ctx.Err()
	}
	// Another request may have built this index while we waited.
	referenceCache.Lock()
	cached, ok = referenceCache.data[key]
	referenceCache.Unlock()
	if ok && sameReference(cached.info, info) {
		return cached.index, nil
	}
	idx, err := genome.Build(ctx, file)
	if err != nil {
		return nil, err
	}
	after, err := file.Stat()
	if err != nil {
		return nil, err
	}
	if !sameReference(info, after) {
		return nil, os.ErrInvalid
	}
	referenceCache.Lock()
	defer referenceCache.Unlock()
	referenceCache.data[key] = referenceCacheEntry{info: info, index: idx, at: time.Now()}
	if len(referenceCache.data) > 8 {
		var oldest string
		for k, v := range referenceCache.data {
			if oldest == "" || v.at.Before(referenceCache.data[oldest].at) {
				oldest = k
			}
		}
		delete(referenceCache.data, oldest)
	}
	return idx, nil
}

// Same file ACL as download, since arbitrary windows can reconstruct a
// complete sequence. No private path or sequence is emitted before ACL check.
func (s *Server) serveGenomeReference(w http.ResponseWriter, r *http.Request, a actor, identity labfiles.Identity, entry labfiles.Entry) {
	if entry.Dir || !s.Files.Can(identity, entry, "download") {
		deny(w, 404, "resource not found")
		return
	}
	switch strings.ToLower(filepath.Ext(entry.Name)) {
	case ".fa", ".fasta", ".fna", ".fas", ".ffn", ".frn", ".faa":
	default:
		deny(w, 415, "select an uncompressed FASTA reference")
		return
	}
	f, err := s.Files.Open(entry)
	if err != nil {
		deny(w, 404, "resource not found")
		return
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil || !info.Mode().IsRegular() {
		deny(w, 404, "resource not found")
		return
	}
	if info.Size() > genome.MaxReferenceBytes {
		deny(w, 413, "reference exceeds 8 GiB index limit")
		return
	}
	v := referenceVersion(info)
	w.Header().Set("Cache-Control", "private, no-store")
	ctx, cancel := context.WithTimeout(r.Context(), 90*time.Second)
	defer cancel()
	key := s.Files.Root() + "/" + entry.Source + "/" + entry.Path
	idx, err := referenceIndex(ctx, key, f, info)
	if err != nil {
		var pathErr *os.PathError
		if errors.As(err, &pathErr) {
			deny(w, 422, "reference could not be indexed")
			return
		}
		deny(w, 422, err.Error())
		return
	}
	q := r.URL.Query()
	if q.Get("contig") == "" {
		jsonResponse(w, 200, map[string]any{"name": entry.Name, "version": v, "contigs": idx.Contigs, "totalBases": idx.TotalBases, "maxWindow": genome.MaxWindow})
		return
	}
	if q.Get("version") != v {
		deny(w, 409, "reference changed; reopen it")
		return
	}
	start, e1 := strconv.ParseInt(q.Get("start"), 10, 64)
	end, e2 := strconv.ParseInt(q.Get("end"), 10, 64)
	if e1 != nil || e2 != nil {
		deny(w, 400, "valid start and end are required")
		return
	}
	seq, err := idx.Window(f, q.Get("contig"), start, end)
	if err != nil {
		var pathErr *os.PathError
		if errors.As(err, &pathErr) {
			deny(w, 400, "reference could not be read")
			return
		}
		deny(w, 400, err.Error())
		return
	}
	after, err := f.Stat()
	if err != nil || !sameReference(info, after) {
		deny(w, 409, "reference changed; reopen it")
		return
	}
	s.recordFileEvent(r.Context(), a, entry, "download", int64(len(seq)))
	jsonResponse(w, 200, map[string]any{"contig": q.Get("contig"), "start": start, "end": end, "sequence": seq, "version": v})
}
