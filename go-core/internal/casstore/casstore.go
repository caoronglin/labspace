// Package casstore implements a zero-dependency content-addressed storage engine
// with SHA-256 deduplication, AES-256-GCM authenticated encrypted upload/download,
// per-owner storage quotas, ACL checks, and reference-counted garbage collection.
package casstore

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"
)

var (
	ErrNotFound      = errors.New("stored object not found")
	ErrForbidden     = errors.New("forbidden: access denied by resource ACL")
	ErrQuotaExceeded = errors.New("storage quota exceeded")
	ErrBadPassphrase = errors.New("decryption failed: invalid key or tampered ciphertext")
	ErrInvalidInput  = errors.New("invalid filename or empty payload")
)

const (
	magicHeader       = "LSCAS1\x00\x01"
	defaultQuotaBytes = 2 << 30 // 2 GiB per user
	defaultMaxUpload  = 64 << 20
)

// FileRecord represents a logical user file pointing to a content-addressed blob.
type FileRecord struct {
	ID            string   `json:"id"`
	Owner         string   `json:"owner"`
	Filename      string   `json:"filename"`
	ContentType   string   `json:"content_type"`
	SHA256        string   `json:"sha256"`
	BlobKey       string   `json:"blob_key"`
	SizeBytes     int64    `json:"size_bytes"`
	StoredBytes   int64    `json:"stored_bytes"`
	Encrypted     bool     `json:"encrypted"`
	Deduplicated  bool     `json:"deduplicated"`
	SharedWith    []string `json:"shared_with,omitempty"`
	CreatedAt     string   `json:"created_at"`
}

// BlobMeta tracks physical content-addressed blobs and their reference count.
type BlobMeta struct {
	BlobKey     string `json:"blob_key"`
	SHA256      string `json:"sha256"`
	Encrypted   bool   `json:"encrypted"`
	StoredBytes int64  `json:"stored_bytes"`
	RefCount    int    `json:"ref_count"`
	LastUsedAt  int64  `json:"last_used_at"`
}

// GCReport summarizes a reference-counted garbage collection sweep.
type GCReport struct {
	SweptBlobs     int     `json:"swept_blobs"`
	SweptTempFiles int     `json:"swept_temp_files"`
	ReclaimedBytes int64   `json:"reclaimed_bytes"`
	LiveBlobs      int     `json:"live_blobs"`
	LiveFiles      int     `json:"live_files"`
	LogicalBytes   int64   `json:"logical_bytes"`
	PhysicalBytes  int64   `json:"physical_bytes"`
	SavedBytes     int64   `json:"saved_bytes"`
	DedupRatio     float64 `json:"dedup_ratio"`
}

// Store is a thread-safe, content-addressed, encrypted file store.
type Store struct {
	mu           sync.RWMutex
	rootDir      string
	blobDir      string
	masterSecret []byte
	quotaBytes   int64
	maxUpload    int64
	files        map[string]*FileRecord
	blobs        map[string]*BlobMeta
}

// New creates or opens a Store rooted at rootDir.
func New(rootDir string, masterSecret string, quotaBytes int64) (*Store, error) {
	if strings.TrimSpace(rootDir) == "" {
		return nil, errors.New("rootDir is required")
	}
	if strings.TrimSpace(masterSecret) == "" {
		return nil, errors.New("masterSecret is required for AEAD encryption")
	}
	if quotaBytes <= 0 {
		quotaBytes = defaultQuotaBytes
	}
	blobDir := filepath.Join(rootDir, "blobs")
	if err := os.MkdirAll(blobDir, 0o700); err != nil {
		return nil, err
	}
	s := &Store{
		rootDir:      rootDir,
		blobDir:      blobDir,
		masterSecret: []byte(masterSecret),
		quotaBytes:   quotaBytes,
		maxUpload:    defaultMaxUpload,
		files:        make(map[string]*FileRecord),
		blobs:        make(map[string]*BlobMeta),
	}
	_ = s.loadIndex()
	return s, nil
}

func (s *Store) indexPath() string {
	return filepath.Join(s.rootDir, "index.json")
}

type persistedIndex struct {
	Files map[string]*FileRecord `json:"files"`
	Blobs map[string]*BlobMeta   `json:"blobs"`
}

func (s *Store) loadIndex() error {
	raw, err := os.ReadFile(s.indexPath())
	if err != nil {
		return err
	}
	var idx persistedIndex
	if err := json.Unmarshal(raw, &idx); err != nil {
		return err
	}
	if idx.Files != nil {
		s.files = idx.Files
	}
	if idx.Blobs != nil {
		s.blobs = idx.Blobs
	}
	return nil
}

func (s *Store) saveIndexLocked() error {
	raw, err := json.MarshalIndent(persistedIndex{Files: s.files, Blobs: s.blobs}, "", "  ")
	if err != nil {
		return err
	}
	tmp := s.indexPath() + ".tmp"
	if err := os.WriteFile(tmp, raw, 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, s.indexPath())
}

// deriveKey derives a 32-byte AES-256 key via HMAC-SHA256 KDF (HKDF-style extract+expand).
func (s *Store) deriveKey(passphrase string, salt []byte) []byte {
	prk := hmac.New(sha256.New, salt)
	prk.Write(s.masterSecret)
	if passphrase != "" {
		prk.Write([]byte("|user:"))
		prk.Write([]byte(passphrase))
	}
	extracted := prk.Sum(nil)

	exp := hmac.New(sha256.New, extracted)
	exp.Write([]byte("labspace-cas-aes256gcm-v1\x01"))
	return exp.Sum(nil)
}

func makeBlobKey(hashHex string, encrypted bool, passphrase string) string {
	if !encrypted {
		return "plain_" + hashHex
	}
	if passphrase == "" {
		return "enc_" + hashHex
	}
	// Separate dedup domain for user-passphrase-wrapped blobs to prevent cross-key collision.
	h := sha256.Sum256([]byte(hashHex + "|" + passphrase))
	return "encu_" + hex.EncodeToString(h[:16]) + "_" + hashHex[:16]
}

func sanitizeFilename(name string) string {
	base := filepath.Base(strings.TrimSpace(name))
	base = strings.ReplaceAll(base, "..", "")
	if base == "" || base == "." || base == "/" {
		return "unnamed.bin"
	}
	return base
}

func (s *Store) blobPath(blobKey string) string {
	prefix := blobKey
	if len(prefix) > 2 {
		prefix = blobKey[:2]
	}
	return filepath.Join(s.blobDir, prefix, blobKey+".blob")
}

func (s *Store) ownerUsedBytesLocked(owner string) int64 {
	var total int64
	for _, f := range s.files {
		if f.Owner == owner {
			total += f.SizeBytes
		}
	}
	return total
}

// CheckHash checks whether an unencrypted or server-key encrypted blob with the given SHA-256 already exists.
func (s *Store) CheckHash(sha256Hex string, encrypted bool) (bool, *BlobMeta) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	key := makeBlobKey(strings.ToLower(strings.TrimSpace(sha256Hex)), encrypted, "")
	b, ok := s.blobs[key]
	if !ok || b.RefCount <= 0 {
		return false, nil
	}
	cp := *b
	return true, &cp
}

// Upload stores data with SHA-256 content-addressed deduplication and optional AES-256-GCM encryption.
func (s *Store) Upload(owner, filename, contentType string, data []byte, encrypted bool, passphrase string, sharedWith []string) (*FileRecord, error) {
	if strings.TrimSpace(owner) == "" || len(data) == 0 {
		return nil, ErrInvalidInput
	}
	if int64(len(data)) > s.maxUpload {
		return nil, fmt.Errorf("%w: single file exceeds %d bytes", ErrQuotaExceeded, s.maxUpload)
	}
	cleanName := sanitizeFilename(filename)
	if contentType == "" {
		contentType = "application/octet-stream"
	}

	sum := sha256.Sum256(data)
	hashHex := hex.EncodeToString(sum[:])
	blobKey := makeBlobKey(hashHex, encrypted, passphrase)

	s.mu.Lock()
	defer s.mu.Unlock()

	if s.ownerUsedBytesLocked(owner)+int64(len(data)) > s.quotaBytes {
		return nil, ErrQuotaExceeded
	}

	dedup := false
	var storedBytes int64
	if existing, ok := s.blobs[blobKey]; ok && existing.RefCount > 0 {
		if _, err := os.Stat(s.blobPath(blobKey)); err == nil {
			existing.RefCount++
			existing.LastUsedAt = time.Now().Unix()
			dedup = true
			storedBytes = existing.StoredBytes
		}
	}

	if !dedup {
		var payload []byte
		if encrypted {
			salt := make([]byte, 16)
			if _, err := io.ReadFull(rand.Reader, salt); err != nil {
				return nil, err
			}
			key := s.deriveKey(passphrase, salt)
			block, err := aes.NewCipher(key)
			if err != nil {
				return nil, err
			}
			gcm, err := cipher.NewGCM(block)
			if err != nil {
				return nil, err
			}
			nonce := make([]byte, gcm.NonceSize())
			if _, err := io.ReadFull(rand.Reader, nonce); err != nil {
				return nil, err
			}
			aad := []byte("cas:" + hashHex)
			ct := gcm.Seal(nil, nonce, data, aad)
			payload = make([]byte, 0, len(magicHeader)+len(salt)+len(nonce)+len(ct))
			payload = append(payload, []byte(magicHeader)...)
			payload = append(payload, salt...)
			payload = append(payload, nonce...)
			payload = append(payload, ct...)
		} else {
			payload = data
		}

		bp := s.blobPath(blobKey)
		if err := os.MkdirAll(filepath.Dir(bp), 0o700); err != nil {
			return nil, err
		}
		tmp := bp + ".tmp"
		if err := os.WriteFile(tmp, payload, 0o600); err != nil {
			return nil, err
		}
		if err := os.Rename(tmp, bp); err != nil {
			_ = os.Remove(tmp)
			return nil, err
		}
		storedBytes = int64(len(payload))
		s.blobs[blobKey] = &BlobMeta{
			BlobKey:     blobKey,
			SHA256:      hashHex,
			Encrypted:   encrypted,
			StoredBytes: storedBytes,
			RefCount:    1,
			LastUsedAt:  time.Now().Unix(),
		}
	}

	idBytes := make([]byte, 12)
	_, _ = io.ReadFull(rand.Reader, idBytes)
	rec := &FileRecord{
		ID:           "f_" + hex.EncodeToString(idBytes),
		Owner:        owner,
		Filename:     cleanName,
		ContentType:  contentType,
		SHA256:       hashHex,
		BlobKey:      blobKey,
		SizeBytes:    int64(len(data)),
		StoredBytes:  storedBytes,
		Encrypted:    encrypted,
		Deduplicated: dedup,
		SharedWith:   sharedWith,
		CreatedAt:    time.Now().UTC().Format(time.RFC3339),
	}
	s.files[rec.ID] = rec
	if err := s.saveIndexLocked(); err != nil {
		return nil, err
	}
	cp := *rec
	return &cp, nil
}

func canAccess(rec *FileRecord, actor string, isAdmin bool) bool {
	if isAdmin || rec.Owner == actor {
		return true
	}
	for _, u := range rec.SharedWith {
		if u == actor || u == "*" {
			return true
		}
	}
	return false
}

// Download retrieves and decrypts (if encrypted) a file after enforcing owner/ACL isolation.
func (s *Store) Download(id, actor string, isAdmin bool, passphrase string) (*FileRecord, []byte, error) {
	s.mu.RLock()
	rec, ok := s.files[id]
	if !ok {
		s.mu.RUnlock()
		return nil, nil, ErrNotFound
	}
	if !canAccess(rec, actor, isAdmin) {
		s.mu.RUnlock()
		return nil, nil, ErrForbidden
	}
	cp := *rec
	bp := s.blobPath(rec.BlobKey)
	s.mu.RUnlock()

	raw, err := os.ReadFile(bp)
	if err != nil {
		return nil, nil, ErrNotFound
	}
	if !cp.Encrypted {
		return &cp, raw, nil
	}

	hdrLen := len(magicHeader)
	if len(raw) < hdrLen+16+12+16 || string(raw[:hdrLen]) != magicHeader {
		return nil, nil, ErrBadPassphrase
	}
	salt := raw[hdrLen : hdrLen+16]
	key := s.deriveKey(passphrase, salt)
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, nil, err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return nil, nil, err
	}
	nonceStart := hdrLen + 16
	nonceEnd := nonceStart + gcm.NonceSize()
	nonce := raw[nonceStart:nonceEnd]
	ct := raw[nonceEnd:]
	plain, err := gcm.Open(nil, nonce, ct, []byte("cas:"+cp.SHA256))
	if err != nil {
		return nil, nil, ErrBadPassphrase
	}
	return &cp, plain, nil
}

// Delete removes a logical file record and decrements its blob reference count.
// Zero-reference blobs are reclaimed on RunGC().
func (s *Store) Delete(id, actor string, isAdmin bool) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	rec, ok := s.files[id]
	if !ok {
		return ErrNotFound
	}
	if !isAdmin && rec.Owner != actor {
		return ErrForbidden
	}
	delete(s.files, id)
	if b, ok := s.blobs[rec.BlobKey]; ok {
		b.RefCount--
		if b.RefCount < 0 {
			b.RefCount = 0
		}
	}
	return s.saveIndexLocked()
}

// List returns all files visible to actor.
func (s *Store) List(actor string, isAdmin bool) []FileRecord {
	s.mu.RLock()
	defer s.mu.RUnlock()
	out := make([]FileRecord, 0, len(s.files))
	for _, rec := range s.files {
		if canAccess(rec, actor, isAdmin) {
			out = append(out, *rec)
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].CreatedAt > out[j].CreatedAt })
	return out
}

// RunGC sweeps all unreferenced blobs (RefCount == 0) and stale .tmp files.
func (s *Store) RunGC() (GCReport, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	var rep GCReport
	for key, b := range s.blobs {
		if b.RefCount <= 0 {
			bp := s.blobPath(key)
			if st, err := os.Stat(bp); err == nil {
				rep.ReclaimedBytes += st.Size()
			}
			_ = os.Remove(bp)
			delete(s.blobs, key)
			rep.SweptBlobs++
		}
	}

	// Sweep orphan .tmp files inside blobDir
	_ = filepath.Walk(s.blobDir, func(path string, info os.FileInfo, err error) error {
		if err != nil || info == nil || info.IsDir() {
			return nil
		}
		if strings.HasSuffix(info.Name(), ".tmp") {
			rep.ReclaimedBytes += info.Size()
			_ = os.Remove(path)
			rep.SweptTempFiles++
		}
		return nil
	})

	_ = s.saveIndexLocked()
	s.fillStatsLocked(&rep)
	return rep, nil
}

// Stats returns current deduplication and storage utilization metrics.
func (s *Store) Stats() GCReport {
	s.mu.RLock()
	defer s.mu.RUnlock()
	var rep GCReport
	s.fillStatsLocked(&rep)
	return rep
}

func (s *Store) fillStatsLocked(rep *GCReport) {
	rep.LiveBlobs = len(s.blobs)
	rep.LiveFiles = len(s.files)
	for _, f := range s.files {
		rep.LogicalBytes += f.SizeBytes
	}
	for _, b := range s.blobs {
		if b.RefCount > 0 {
			rep.PhysicalBytes += b.StoredBytes
		}
	}
	if rep.LogicalBytes > rep.PhysicalBytes {
		rep.SavedBytes = rep.LogicalBytes - rep.PhysicalBytes
	}
	if rep.LogicalBytes > 0 {
		rep.DedupRatio = float64(rep.SavedBytes) / float64(rep.LogicalBytes)
	}
}
