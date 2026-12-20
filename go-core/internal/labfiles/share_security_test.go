package labfiles

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"testing"
)

func TestSetPersonalShareRejectsSymlinkEscape(t *testing.T) {
	root := t.TempDir()
	outside := t.TempDir()
	secretFile := filepath.Join(outside, "secret.txt")
	if err := os.WriteFile(secretFile, []byte("top-secret"), 0o600); err != nil {
		t.Fatal(err)
	}

	aliceDir := filepath.Join(root, "users", "alice")
	bobDir := filepath.Join(root, "users", "bob")
	if err := os.MkdirAll(aliceDir, 0o750); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(bobDir, 0o750); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(aliceDir, "notes.txt"), []byte("ok"), 0o600); err != nil {
		t.Fatal(err)
	}
	linkPath := filepath.Join(aliceDir, "leak.txt")
	if err := os.Symlink(secretFile, linkPath); err != nil {
		t.Fatal(err)
	}

	aclPath := filepath.Join(t.TempDir(), "acl.json")
	reg := NewWithACL(root, ACL{Identities: map[string][]Scope{}}, aclPath)
	if err := reg.Scan(); err != nil {
		t.Fatal(err)
	}
	alice := Identity{UserID: "alice@local", Email: "alice@local", Roles: []string{"lab-student"}}

	// Symlink escaping owner home must be rejected.
	_, err := reg.SetPersonalShare(alice, "leak.txt", []string{"bob"}, false)
	if !errors.Is(err, ErrInvalidPath) {
		t.Fatalf("expected ErrInvalidPath for escaping symlink, got %v", err)
	}

	// Regular file inside owner home must succeed.
	share, err := reg.SetPersonalShare(alice, "notes.txt", []string{"bob"}, false)
	if err != nil {
		t.Fatalf("expected valid personal share to succeed, got %v", err)
	}
	if len(share.Recipients) != 1 || share.Recipients[0] != "bob" {
		t.Fatalf("unexpected share recipients: %+v", share.Recipients)
	}
}

func TestSetPersonalShareEnforcesRecipientCap(t *testing.T) {
	root := t.TempDir()
	aliceDir := filepath.Join(root, "users", "alice")
	if err := os.MkdirAll(aliceDir, 0o750); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(aliceDir, "data.csv"), []byte("a,b\n1,2\n"), 0o600); err != nil {
		t.Fatal(err)
	}

	recipients := make([]string, 0, 101)
	for i := 1; i <= 101; i++ {
		u := fmt.Sprintf("user%03d", i)
		if err := os.MkdirAll(filepath.Join(root, "users", u), 0o750); err != nil {
			t.Fatal(err)
		}
		recipients = append(recipients, u)
	}

	aclPath := filepath.Join(t.TempDir(), "acl.json")
	reg := NewWithACL(root, ACL{Identities: map[string][]Scope{}}, aclPath)
	if err := reg.Scan(); err != nil {
		t.Fatal(err)
	}
	alice := Identity{UserID: "alice@local", Email: "alice@local", Roles: []string{"lab-student"}}

	_, err := reg.SetPersonalShare(alice, "data.csv", recipients, false)
	if !errors.Is(err, ErrInvalidPath) {
		t.Fatalf("expected ErrInvalidPath for >100 recipients, got %v", err)
	}

	// Exactly 100 recipients should succeed.
	share, err := reg.SetPersonalShare(alice, "data.csv", recipients[:100], false)
	if err != nil {
		t.Fatalf("expected 100 recipients to succeed, got %v", err)
	}
	if len(share.Recipients) != 100 {
		t.Fatalf("expected 100 recipients, got %d", len(share.Recipients))
	}
}
