package labfiles

import (
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

// Former portal walk, retained only as an equivalence/benchmark oracle.
func baselineVisibleSearch(r *Registry, identity Identity, query string, limit int) []Entry {
	q := strings.ToLower(strings.TrimSpace(query))
	var out []Entry
	if q == "" || limit <= 0 {
		return out
	}
	for _, src := range Sources() {
		for _, e := range r.Visible(identity, src.ID) {
			if e.Path != "" && (strings.Contains(strings.ToLower(e.Name), q) || strings.Contains(strings.ToLower(e.Path), q)) {
				out = append(out, e)
				if len(out) == limit {
					return out
				}
			}
		}
	}
	return out
}
func searchIDs(entries []Entry) []string {
	var ids []string
	for _, e := range entries {
		ids = append(ids, e.ID)
	}
	return ids
}
func TestSearchVisibleMatchesFullListingAcrossIdentityChange(t *testing.T) {
	root := writeTree(t)
	r := New(root, acl())
	if err := r.Scan(); err != nil {
		t.Fatal(err)
	}
	verify := func() {
		for _, who := range []Identity{student(), {Email: "student02@local", UserID: "student02@local"}, {Email: "teacher@local", Teacher: true}, {Email: "admin@local", Admin: true}} {
			for _, q := range []string{"", " ", ".", " A ", "grp", "missing", "readME", "fa", "新的"} {
				for _, n := range []int{0, 1, 3, 60} {
					found := searchIDs(r.SearchVisible(who, q, n))
					want := searchIDs(baselineVisibleSearch(r, who, q, n))
					if !slices.Equal(found, want) {
						t.Fatalf("%s %q %d: %v, want %v", who.Email, q, n, found, want)
					}
				}
			}
		}
	}
	verify()
	if len(r.SearchVisible(student(), "readme", 60)) != 1 {
		t.Fatal("fixture must start readable")
	}
	// Verify that changing permissions immediately changes results even without a file scan.
	r.mu.Lock()
	r.acl.Identities["student01@local"] = append(r.acl.Identities["student01@local"], Scope{Source: "public", Path: "readme.md", Deny: true})
	r.mu.Unlock()
	verify()
	if len(r.SearchVisible(student(), "readme", 60)) != 0 {
		t.Fatal("revoked record still visible")
	}
	if err := os.WriteFile(filepath.Join(root, "public", "新的报告.txt"), []byte("fixture"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := r.Scan(); err != nil {
		t.Fatal(err)
	}
	verify()
	if len(r.SearchVisible(student(), "新的", 60)) != 1 {
		t.Fatal("snapshot and search index were not published together")
	}
}

func BenchmarkSearchVisible12000(b *testing.B) {
	r := New("", acl())
	who := student()
	for i := 0; i < 12000; i++ {
		name := fmt.Sprintf("sample-%05d.csv", i)
		path := fmt.Sprintf("dataset-%03d/%s", i%120, name)
		r.entries[path] = Entry{ID: path, Source: "public", Name: name, Path: path, Size: 12}
	}
	r.searchIndex = buildSearchIndex(r.entries)
	b.Run("build-index", func(b *testing.B) {
		b.ReportAllocs()
		for b.Loop() {
			_ = buildSearchIndex(r.entries)
		}
	})
	for _, q := range []string{"sample-11999", "no-matching-record", "sample-"} {
		for _, method := range []struct {
			name string
			f    func(*Registry, Identity, string, int) []Entry
		}{{"full-directory", baselineVisibleSearch}, {"indexed", (*Registry).SearchVisible}} {
			b.Run(q+"/"+method.name, func(b *testing.B) {
				b.ReportAllocs()
				for b.Loop() {
					_ = method.f(r, who, q, 60)
				}
			})
		}
	}
}
