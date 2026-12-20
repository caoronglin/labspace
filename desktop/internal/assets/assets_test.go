package assets

import (
	"bytes"
	"testing"
)

func TestEmbeddedBrandIcons(t *testing.T) {
	pngMagic := []byte{0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A}
	if !bytes.HasPrefix(AppIconPNG, pngMagic) {
		t.Fatalf("AppIconPNG missing PNG magic header, len=%d", len(AppIconPNG))
	}
	icoMagic := []byte{0x00, 0x00, 0x01, 0x00}
	if !bytes.HasPrefix(AppIconICO, icoMagic) {
		t.Fatalf("AppIconICO missing ICO magic header, len=%d", len(AppIconICO))
	}
}
