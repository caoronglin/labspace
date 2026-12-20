package casstore

import (
	"bytes"
	"errors"
	"os"
	"path/filepath"
	"testing"
)

func TestDeduplicationEncryptedUploadDownloadAndGC(t *testing.T) {
	dir := t.TempDir()
	store, err := New(dir, "test-master-secret-2026-32bytes!", 1024*1024)
	if err != nil {
		t.Fatalf("New failed: %v", err)
	}

	payload := []byte(">ZmRA3_CDS\nATGGCCCGCTTCGACGAGCTGATCTGA\n")

	// 1. First encrypted upload
	rec1, err := store.Upload("alice", "zmra3.fasta", "text/plain", payload, true, "", nil)
	if err != nil {
		t.Fatalf("Upload 1 failed: %v", err)
	}
	if rec1.Deduplicated {
		t.Fatalf("first upload should not be deduplicated")
	}
	if !rec1.Encrypted {
		t.Fatalf("expected encrypted record")
	}

	// Verify on-disk ciphertext does NOT contain plaintext
	rawOnDisk, err := os.ReadFile(store.blobPath(rec1.BlobKey))
	if err != nil {
		t.Fatalf("read blob failed: %v", err)
	}
	if bytes.Contains(rawOnDisk, []byte("ATGGCCCGCTTCGACGAGCTGATCTGA")) {
		t.Fatalf("encrypted blob leaked plaintext on disk")
	}

	// 2. CheckHash preflight hit
	exists, meta := store.CheckHash(rec1.SHA256, true)
	if !exists || meta == nil || meta.RefCount != 1 {
		t.Fatalf("expected CheckHash hit with RefCount=1, got exists=%v meta=%+v", exists, meta)
	}

	// 3. Second identical upload by bob -> deduplicated!
	rec2, err := store.Upload("bob", "copy.fasta", "text/plain", payload, true, "", []string{"carol"})
	if err != nil {
		t.Fatalf("Upload 2 failed: %v", err)
	}
	if !rec2.Deduplicated {
		t.Fatalf("second identical upload should be deduplicated")
	}
	if rec2.BlobKey != rec1.BlobKey {
		t.Fatalf("expected shared blob key")
	}

	// 4. ACL enforcement (anti-IDOR)
	if _, _, err := store.Download(rec1.ID, "bob", false, ""); !errors.Is(err, ErrForbidden) {
		t.Fatalf("expected ErrForbidden for bob accessing alice's private file, got %v", err)
	}
	// Shared user carol can access rec2
	_, got, err := store.Download(rec2.ID, "carol", false, "")
	if err != nil || !bytes.Equal(got, payload) {
		t.Fatalf("shared download failed: err=%v len=%d", err, len(got))
	}

	// 5. User-passphrase encrypted upload & wrong passphrase rejection
	rec3, err := store.Upload("alice", "secret.vcf", "text/plain", payload, true, "my-lab-passphrase", nil)
	if err != nil {
		t.Fatalf("passphrase upload failed: %v", err)
	}
	if _, _, err := store.Download(rec3.ID, "alice", false, "wrong-pass"); !errors.Is(err, ErrBadPassphrase) {
		t.Fatalf("expected ErrBadPassphrase, got %v", err)
	}
	_, plain3, err := store.Download(rec3.ID, "alice", false, "my-lab-passphrase")
	if err != nil || !bytes.Equal(plain3, payload) {
		t.Fatalf("passphrase download failed: %v", err)
	}

	// 6. Delete both references + create orphan .tmp -> RunGC reclaims physical blob
	if err := store.Delete(rec1.ID, "alice", false); err != nil {
		t.Fatalf("delete rec1 failed: %v", err)
	}
	// Bob's copy still works because refCount == 1
	if _, _, err := store.Download(rec2.ID, "bob", false, ""); err != nil {
		t.Fatalf("rec2 should survive after rec1 deleted: %v", err)
	}
	if err := store.Delete(rec2.ID, "bob", false); err != nil {
		t.Fatalf("delete rec2 failed: %v", err)
	}
	// Drop a stale .tmp file
	_ = os.WriteFile(filepath.Join(store.blobDir, "orphan.tmp"), []byte("junk"), 0o600)

	rep, err := store.RunGC()
	if err != nil {
		t.Fatalf("RunGC failed: %v", err)
	}
	if rep.SweptBlobs != 1 || rep.SweptTempFiles != 1 || rep.ReclaimedBytes <= 0 {
		t.Fatalf("unexpected GC report: %+v", rep)
	}
}

func TestQuotaExceeded(t *testing.T) {
	store, err := New(t.TempDir(), "secret-key-2026-32bytes-strong!!", 64)
	if err != nil {
		t.Fatalf("New failed: %v", err)
	}
	_, err = store.Upload("alice", "big.bin", "application/octet-stream", bytes.Repeat([]byte("A"), 65), false, "", nil)
	if !errors.Is(err, ErrQuotaExceeded) {
		t.Fatalf("expected ErrQuotaExceeded, got %v", err)
	}
}
