//go:build linux || darwin || freebsd || openbsd || netbsd || dragonfly

package labfiles

import (
	"errors"
	"os"
	"syscall"
)

// Directory locks survive atomic replacement of individual files, and two
// Registry instances on the same local filesystem coordinate without exposing
// sidecar lock files in research storage. Unsupported filesystems fail closed.
func lockWriteDirectory(dir string) (func(), error) {
	f, err := os.Open(dir)
	if err != nil {
		return nil, err
	}
	for {
		err = syscall.Flock(int(f.Fd()), syscall.LOCK_EX)
		if !errors.Is(err, syscall.EINTR) {
			break
		}
	}
	if err != nil {
		f.Close()
		return nil, err
	}
	return func() { _ = f.Close() }, nil
}
