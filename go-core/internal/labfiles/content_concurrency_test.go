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
	other := New(root, aclWritable())
	if err := other.Scan(); err != nil {
		t.Fatal(err)
	}
	for i, body := range []string{"left", "right"} {
		editor := []*Registry{r, other}[i]
		wg.Add(1)
		go func(body string) {
			defer wg.Done()
			<-start
			_, _, err := editor.WriteContent(student(), entry, body, version)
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

// Ensure no-overwrite creation is atomic even across separate registry instances.
func TestConcurrentUploadCreatesExactlyOneFile(t *testing.T) {
	root := writeTree(t)
	a, b := New(root, aclWritable()), New(root, aclWritable())
	ready := make(chan struct{}, 2)
	start := make(chan struct{})
	results := make(chan error, 2)
	for i, reg := range []*Registry{a, b} {
		go func(reg *Registry, body string) {
			reader := &barrierUploadReader{reader: strings.NewReader(body), ready: ready, start: start}
			_, err := reg.WriteFile(student(), "users", "student01", "new.txt", reader, false)
			results <- err
		}(reg, []string{"first", "second"}[i])
	}
	<-ready
	<-ready
	close(start)
	var wins, conflicts int
	for range 2 {
		err := <-results
		if err == nil {
			wins++
		} else if errors.Is(err, ErrExists) {
			conflicts++
		} else {
			t.Fatal(err)
		}
	}
	if wins != 1 || conflicts != 1 {
		t.Fatalf("wins=%d conflicts=%d", wins, conflicts)
	}
	got, err := os.ReadFile(filepath.Join(root, "users/student01/new.txt"))
	if err != nil || (string(got) != "first" && string(got) != "second") {
		t.Fatalf("file=%q err=%v", got, err)
	}
}

type barrierUploadReader struct {
	reader *strings.Reader
	ready  chan<- struct{}
	start  <-chan struct{}
	waited bool
}

func (b *barrierUploadReader) Read(p []byte) (int, error) {
	if !b.waited {
		b.waited = true
		b.ready <- struct{}{}
		<-b.start
	}
	return b.reader.Read(p)
}
