package labfiles

import (
	"sort"
	"strings"
)

type searchKey struct{ id, foldedPath string }

// Store only immutable lookup keys, never a user's access decision or results.
// Scan publishes this and the file snapshot atomically; the old snapshot is
// still usable while a rescan is in progress or when a filesystem walk fails.
func buildSearchIndex(entries map[string]Entry) map[string][]searchKey {
	out := make(map[string][]searchKey)
	for id, e := range entries {
		if e.Path != "" {
			out[e.Source] = append(out[e.Source], searchKey{id: id, foldedPath: strings.ToLower(e.Path)})
		}
	}
	for source := range out {
		rows := out[source]
		sort.Slice(rows, func(i, j int) bool { return entries[rows[i].id].Path < entries[rows[j].id].Path })
	}
	return out
}

func canEntryWithRules(identity Identity, rules []rule, e Entry, action string) bool {
	if e.Source == "users" && !personalAccessRules(identity, e.Path, action, rules) {
		return false
	}
	ok, _ := decide(rules, e.Source, e.Path, action, identity.Admin)
	return ok
}

// SearchVisible returns only read-authorized matches in existing source/path
// order. Unlike a full directory listing it needs no subtree sizes, action
// menus or secondary sorts. Opening any hit authorizes the user again.
func (r *Registry) SearchVisible(identity Identity, query string, limit int) []Entry {
	query = strings.ToLower(strings.TrimSpace(query))
	if query == "" || limit <= 0 {
		return nil
	}
	r.mu.RLock()
	defer r.mu.RUnlock()
	rules := r.rulesFor(identity)
	var hits []Entry
	for _, source := range Sources() {
		for _, key := range r.searchIndex[source.ID] {
			if !strings.Contains(key.foldedPath, query) {
				continue
			}
			e := r.entries[key.id]
			if !canEntryWithRules(identity, rules, e, "read") {
				continue
			}
			hits = append(hits, e)
			if len(hits) == limit {
				return hits
			}
		}
	}
	return hits
}
