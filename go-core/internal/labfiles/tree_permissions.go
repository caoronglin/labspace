package labfiles

import (
	"io/fs"
	"path"
	"path/filepath"
	"strings"
	"time"
)

func deleteWindowAllows(rules []rule, source, rel, modified string) bool {
	window := deleteWindowRules(rules, source, rel)
	if window <= 0 {
		return true
	}
	t, err := time.Parse(time.RFC3339, modified)
	return err == nil && time.Since(t) <= window
}

// Whole-directory actions must not use a granted parent to bypass explicit
// denied descendants or move/copy them to a broader ACL. Inspect the live tree
// before mutation; never trust only the cached file index.
func (r *Registry) checkTreeGrant(identity Identity, source, src, full, dest, action string) error {
	r.mu.RLock()
	rules := r.rulesFor(identity)
	r.mu.RUnlock()
	allowed := func(rel, op string) bool {
		if source == "users" && !personalAccessRules(identity, rel, op, rules) {
			return false
		}
		ok, _ := decide(rules, source, rel, op, identity.Admin)
		return ok
	}
	return filepath.WalkDir(full, func(name string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		sub, err := filepath.Rel(full, name)
		if err != nil {
			return ErrInvalidPath
		}
		if action == "copy" && sub != "." && strings.HasPrefix(d.Name(), ".") {
			if d.IsDir() {
				return filepath.SkipDir
			}
			return nil
		}
		info, err := d.Info()
		if err != nil {
			return err
		}
		if !info.IsDir() && !info.Mode().IsRegular() {
			return ErrInvalidPath
		}
		rel, target := src, dest
		if sub != "." {
			rel = path.Join(src, filepath.ToSlash(sub))
			target = path.Join(dest, filepath.ToSlash(sub))
		}
		if action != "restore" && !allowed(rel, "read") {
			return ErrForbidden
		}
		switch action {
		case "copy":
			if !info.IsDir() && !allowed(rel, "download") {
				return ErrForbidden
			}
		case "modify":
			if !allowed(rel, "modify") {
				return ErrForbidden
			}
		case "delete":
			if !allowed(rel, "delete") || !deleteWindowAllows(rules, source, rel, info.ModTime().UTC().Format(time.RFC3339)) {
				return ErrForbidden
			}
		case "restore":
			if !allowed(rel, "delete") {
				return ErrForbidden
			}
		default:
			return ErrInvalidPath
		}
		if action != "delete" {
			op := "create"
			if info.IsDir() {
				op = "mkdir"
			}
			if !allowed(target, op) {
				return ErrForbidden
			}
		}
		return nil
	})
}
