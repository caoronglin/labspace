package httpapi

import (
	"encoding/json"
	"errors"
	"labspace.local/go-core/internal/labfiles"
	"labspace.local/go-core/internal/lifedb"
	"net/http"
	"net/url"
	"sync/atomic"
	"testing"
)

type searchProviderTransport struct{ count atomic.Int32 }

func (t *searchProviderTransport) RoundTrip(*http.Request) (*http.Response, error) {
	t.count.Add(1)
	return nil, errors.New("fixture upstream unavailable")
}
func TestSearchLocalKeepsQueryOffPublicProviders(t *testing.T) {
	s := fileServer(t)
	transport := &searchProviderTransport{}
	s.LifeDB = lifedb.New()
	s.LifeDB.Client = &http.Client{Transport: transport}
	token := fileToken(t, "student01@local", []string{"lab-student"})
	for _, scope := range []string{"local", "all"} {
		w := fileCall(t, s, "GET", "/v1/portal/search?q=notes&scope="+scope, token)
		if w.Code != 200 {
			t.Fatalf("scope %s: %d", scope, w.Code)
		}
		if scope == "local" && transport.count.Load() != 0 {
			t.Fatalf("local contacted public upstreams: %d", transport.count.Load())
		}
	}
	if transport.count.Load() != 4 {
		t.Fatalf("all scope: got %d provider requests", transport.count.Load())
	}
}
func TestFileSearchLinksIdentifyExactDocuments(t *testing.T) {
	who := labfiles.Identity{Email: "student01@local"}
	for _, tc := range []struct {
		source, path, dir, focus, scope string
		folder                          bool
	}{
		{"users", "student01/组 A/#note+.txt", "student01/组 A", "student01/组 A/#note+.txt", "", false},
		{"users", "student02/组 A/#note+.txt", "student02/组 A", "student02/组 A/#note+.txt", "shared", false},
		{"users", "student02/组 A", "student02/组 A", "", "shared", true},
		{"public", "index.csv", "", "index.csv", "", false},
	} {
		u, err := url.Parse(searchFileLink(labfiles.Entry{Source: tc.source, Path: tc.path, Dir: tc.folder}, who))
		if err != nil {
			t.Fatal(err)
		}
		q := u.Query()
		if u.Path != "/files" || q.Get("source") != tc.source || q.Get("dir") != tc.dir || q.Get("focus") != tc.focus || q.Get("scope") != tc.scope {
			t.Errorf("%s: %s", tc.path, u)
		}
	}
}

func TestFileSearchOnlyLinksVisibleEntries(t *testing.T) {
	s := fileServer(t)
	for _, who := range []string{"student01", "student02"} {
		w := fileCall(t, s, "GET", "/v1/portal/search?q=maize.fa&scope=local", fileToken(t, who+"@local", []string{"lab-student"}))
		if w.Code != 200 {
			t.Fatalf("%s: status %d", who, w.Code)
		}
		var result searchPayload
		if err := json.Unmarshal(w.Body.Bytes(), &result); err != nil {
			t.Fatal(err)
		}
		var paths []string
		for _, r := range result.Results {
			if r.Category == "file" {
				u, err := url.Parse(r.URL)
				if err != nil {
					t.Fatal(err)
				}
				paths = append(paths, u.Query().Get("focus"))
			}
		}
		if who == "student01" && (len(paths) != 1 || paths[0] != "student01/maize.fa") {
			t.Errorf("owner paths: %v", paths)
		}
		if who == "student02" && len(paths) != 0 {
			t.Errorf("unexpected visible entries: %v", paths)
		}
	}
}
