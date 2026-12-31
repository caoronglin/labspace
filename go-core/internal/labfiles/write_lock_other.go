//go:build !linux && !darwin && !freebsd && !openbsd && !netbsd && !dragonfly

package labfiles

import "errors"

func lockWriteDirectory(_ string) (func(), error) {
	return nil, errors.New("atomic write coordination is not supported on this platform")
}
