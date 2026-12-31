//go:build integration

package assets

import (
	"bytes"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"testing"
)

func samplePNG(t *testing.T, width, height int) []byte {
	t.Helper()
	img := image.NewNRGBA(image.Rect(0, 0, width, height))
	img.Set(0, 0, color.NRGBA{R: 255, A: 255})
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func TestRenderStaticImages(t *testing.T) {
	var jpegData bytes.Buffer
	if err := jpeg.Encode(&jpegData, image.NewGray(image.Rect(0, 0, 40, 80)), nil); err != nil {
		t.Fatal(err)
	}
	first, err := render(t.Context(), samplePNG(t, 2048, 1024))
	if err != nil || len(first) != 4 {
		t.Fatalf("PNG render failed: %v", err)
	}
	for i, v := range first {
		if v.name != sizes[i].name || v.width != sizes[i].side || v.height != v.width/2 || v.checksum != digest(v.data) {
			t.Fatalf("unexpected %s variant %dx%d", v.name, v.width, v.height)
		}
	}
	for name, source := range map[string][]byte{"webp": first[0].data, "jpeg": jpegData.Bytes()} {
		t.Run(name, func(t *testing.T) {
			cfg, err := inspect(source)
			if err != nil {
				t.Fatal(err)
			}
			variants, err := render(t.Context(), source)
			if err != nil || len(variants) != 4 {
				t.Fatalf("render failed: %v", err)
			}
			for _, v := range variants {
				if v.width != cfg.width || v.height != cfg.height {
					t.Fatalf("unexpected upscale to %dx%d", v.width, v.height)
				}
			}
		})
	}
}
