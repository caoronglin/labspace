package labfiles

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestVisibleDirectoryTotalsDoNotIncludeDeniedChildren(t *testing.T) {
	root := writeTree(t)
	dir := filepath.Join(root, "public", "restricted-totals")
	if err := os.Mkdir(dir, 0755); err != nil {
		t.Fatal(err)
	}
	for name, data := range map[string]string{"open.txt": "abc", "hidden.txt": strings.Repeat("a", 4096)} {
		if err := os.WriteFile(filepath.Join(dir, name), []byte(data), 0644); err != nil {
			t.Fatal(err)
		}
	}
	a := acl()
	a.Identities["student01@local"] = append(a.Identities["student01@local"], Scope{Source: "public", Path: "restricted-totals/hidden.txt", Deny: true})
	r := New(root, a)
	if err := r.Scan(); err != nil {
		t.Fatal(err)
	}
	check := func(identity Identity, want int64) {
		t.Helper()
		var found bool
		for _, e := range r.Visible(identity, "public") {
			if identity.Email == "student01@local" && e.Path == "restricted-totals/hidden.txt" {
				t.Fatal("denied child visible")
			}
			if e.Path == "restricted-totals" {
				found = true
				if e.DirSize != want {
					t.Fatalf("visible directory size %d, want %d", e.DirSize, want)
				}
			}
		}
		if !found {
			t.Fatal("directory not visible")
		}
	}
	check(student(), 3)
	other := Identity{UserID: "student02@local", Email: "student02@local", Roles: []string{"lab-student"}}
	check(other, 4099)
}

func TestFailedScanPreservesLastCompleteIndex(t *testing.T) {
	root := writeTree(t)
	dir := filepath.Join(root, "public", "scan-error")
	if err := os.Mkdir(dir, 0755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "record.txt"), []byte("fixture"), 0644); err != nil {
		t.Fatal(err)
	}
	r := New(root, acl())
	if err := r.Scan(); err != nil {
		t.Fatal(err)
	}
	before := r.Count()
	if err := os.Chmod(dir, 0000); err != nil {
		t.Fatal(err)
	}
	defer os.Chmod(dir, 0755)
	if _, err := os.ReadDir(dir); err == nil {
		t.Skip("test process can bypass directory permissions")
	}
	if err := r.Scan(); err == nil {
		t.Fatal("failed traversal was treated as complete")
	}
	if r.Count() != before {
		t.Fatal("partial index replaced the previous snapshot")
	}
	if _, ok := r.lookup("public", "scan-error/record.txt"); !ok {
		t.Fatal("previous record was lost")
	}
}

// This measures the actual Registry.Visible API with the same ACL and synthetic
// entries on the old and new revisions; no research files or filesystem I/O.
func BenchmarkVisibleManyDirectories(b *testing.B) {
	r := New("", acl())
	for i := 0; i < 4000; i++ {
		d := fmt.Sprintf("folder-%05d", i)
		r.entries["d:"+d] = Entry{ID: "d:" + d, Source: "public", Path: d, Name: d, Dir: true}
		r.entries["f:"+d] = Entry{ID: "f:" + d, Source: "public", Path: d + "/sample.txt", Name: "sample.txt", Size: 1024}
	}
	b.ReportAllocs()
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		if len(r.Visible(student(), "public")) != 8000 {
			b.Fatal("missing fixture entries")
		}
	}
}
