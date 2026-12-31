package labfiles

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
)

func TestEditorsKeepOneWinnerAndExistingPermissions(t *testing.T) {
	root := writeTree(t)
	file := filepath.Join(root, "users", "student01", "draft.txt")
	if err := os.WriteFile(file, []byte("original"), 0600); err != nil {
		t.Fatal(err)
	}
	r := New(root, aclWritable())
	if err := r.Scan(); err != nil {
		t.Fatal(err)
	}
	entry, ok := r.lookup("users", "student01/draft.txt")
	if !ok {
		t.Fatal("missing draft")
	}
	_, version, err := r.ReadContent(entry)
	if err != nil {
		t.Fatal(err)
	}
	start := make(chan struct{})
	results := make(chan error, 2)
	var wg sync.WaitGroup
	for _, body := range []string{"left", "right"} {
		wg.Add(1)
		go func(body string) {
			defer wg.Done()
			<-start
			_, _, err := r.WriteContent(student(), entry, body, version)
			results <- err
		}(body)
	}
	close(start)
	wg.Wait()
	close(results)
	var wins, conflicts int
	for err := range results {
		switch {
		case err == nil:
			wins++
		case errors.Is(err, ErrConflict):
			conflicts++
		default:
			t.Fatal(err)
		}
	}
	if wins != 1 || conflicts != 1 {
		t.Fatalf("wins %d conflicts %d", wins, conflicts)
	}
	st, err := os.Stat(file)
	if err != nil || st.Mode().Perm() != 0600 {
		t.Fatalf("mode: %v, err %v", st, err)
	}
	if err := os.WriteFile(file, []byte(strings.Repeat("x", MaxEditBytes+1)), 0600); err != nil {
		t.Fatal(err)
	}
	if _, _, err := r.WriteContent(student(), entry, "small", ""); !errors.Is(err, ErrTooLarge) {
		t.Fatalf("large current file: %v", err)
	}
}

func TestInlineEditCapabilityFollowsIdentityAndFileType(t *testing.T) {
	root := writeTree(t)
	if err := os.WriteFile(filepath.Join(root, "users/student01", "notes.md"), []byte("notes"), 0600); err != nil {
		t.Fatal(err)
	}
	r := New(root, aclWritable())
	if err := r.Scan(); err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		source, path string
		want         bool
	}{
		{"users", "student01/notes.md", true}, {"public", "readme.md", false}, {"users", "student01/maize.fa", false},
	} {
		found := false
		for _, entry := range r.Visible(student(), tc.source) {
			if entry.Path == tc.path {
				found = true
				if entry.CanEditText != tc.want {
					t.Errorf("%s got %v want %v", entry.Path, entry.CanEditText, tc.want)
				}
			}
		}
		if !found {
			t.Errorf("fixture not visible: %s", tc.path)
		}
	}
}
