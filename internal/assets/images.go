package assets

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"errors"
	"fmt"
	"image/jpeg"
	"image/png"
	"os"
	"os/exec"
	"path/filepath"
	"time"
)

const (
	maxFile   = 12 << 20
	maxSide   = 8192
	maxPixels = 24_000_000
)

var sizes = [...]struct {
	name string
	side int
}{
	{"thumbnail", 160},
	{"small", 480},
	{"medium", 960},
	{"large", 1920},
}

var errImage = errors.New("Загрузите статичное изображение JPEG, PNG или WebP до 8192 пикселей по стороне и 24 мегапикселей")

type imageInfo struct {
	format        string
	width, height int
}

func inspect(data []byte) (imageInfo, error) {
	if len(data) == 0 || len(data) > maxFile {
		return imageInfo{}, errImage
	}
	var info imageInfo
	switch {
	case bytes.HasPrefix(data, []byte("\xff\xd8")):
		cfg, err := jpeg.DecodeConfig(bytes.NewReader(data))
		if err != nil {
			return info, errImage
		}
		info = imageInfo{"jpeg", cfg.Width, cfg.Height}
	case bytes.HasPrefix(data, []byte("\x89PNG\r\n\x1a\n")):
		cfg, err := png.DecodeConfig(bytes.NewReader(data))
		if err != nil || !staticPNG(data[8:]) {
			return info, errImage
		}
		info = imageInfo{"png", cfg.Width, cfg.Height}
	default:
		w, h := webpDimensions(data)
		info = imageInfo{"webp", w, h}
	}
	if info.width < 1 || info.width > maxSide || info.height < 1 || info.height > maxSide || info.width*info.height > maxPixels {
		return imageInfo{}, errImage
	}
	return info, nil
}

func staticPNG(chunks []byte) bool {
	for len(chunks) >= 12 {
		n := binary.BigEndian.Uint32(chunks)
		if n > uint32(len(chunks)-12) {
			return false
		}
		switch string(chunks[4:8]) {
		case "acTL", "fcTL", "fdAT":
			return false
		case "IEND":
			return n == 0 && len(chunks) == 12
		}
		chunks = chunks[12+n:]
	}
	return false
}

// WebP has three size encodings. Validate the canvas against the actual frame
// and reject animations before the native decoder allocates its pixel cache.
func webpDimensions(data []byte) (int, int) {
	if len(data) < 12 || string(data[:4]) != "RIFF" || string(data[8:12]) != "WEBP" ||
		binary.LittleEndian.Uint32(data[4:]) != uint32(len(data)-8) {
		return 0, 0
	}
	var w, h, cw, ch int
	for p := data[12:]; len(p) > 0; {
		if len(p) < 8 {
			return 0, 0
		}
		n := binary.LittleEndian.Uint32(p[4:])
		if n > uint32(len(p)-8) || n+n%2 > uint32(len(p)-8) {
			return 0, 0
		}
		b := p[8 : 8+n]
		switch string(p[:4]) {
		case "ANIM", "ANMF":
			return 0, 0
		case "VP8X":
			if cw != 0 || w != 0 || len(b) != 10 || b[0]&2 != 0 {
				return 0, 0
			}
			cw = int(binary.LittleEndian.Uint32(b[4:])&0xffffff) + 1
			ch = int(binary.LittleEndian.Uint32(b[6:])>>8) + 1
		case "VP8 ":
			if w != 0 || len(b) < 10 || string(b[3:6]) != "\x9d\x01\x2a" {
				return 0, 0
			}
			w = int(binary.LittleEndian.Uint16(b[6:]) & 0x3fff)
			h = int(binary.LittleEndian.Uint16(b[8:]) & 0x3fff)
		case "VP8L":
			if w != 0 || len(b) < 5 || b[0] != 0x2f {
				return 0, 0
			}
			dims := binary.LittleEndian.Uint32(b[1:])
			w, h = int(dims&0x3fff)+1, int((dims>>14)&0x3fff)+1
		}
		p = p[8+n+n%2:]
	}
	if cw != 0 && (w != cw || h != ch) {
		return 0, 0
	}
	return w, h
}

type object struct {
	key, name, checksum string
	width, height       int
	data                []byte
}

func digest(data []byte) string {
	sum := sha256.Sum256(data)
	return hex.EncodeToString(sum[:])
}

func original(data []byte) (object, error) {
	info, err := inspect(data)
	if err != nil {
		return object{}, err
	}
	return object{name: "original", width: info.width, height: info.height, checksum: digest(data), data: data}, nil
}

// Decode once in a resource-limited process. The coder, arguments and output
// paths are fixed by the server, never inferred from a client-supplied filename.
func render(ctx context.Context, data []byte) ([]object, error) {
	info, err := inspect(data)
	if err != nil {
		return nil, err
	}
	dir, err := os.MkdirTemp("", "piano-images-")
	if err != nil {
		return nil, err
	}
	defer os.RemoveAll(dir)
	args := []string{"--as=805306368", "--cpu=20", "--fsize=12582912", "--", "convert",
		"-limit", "thread", "1", "-limit", "memory", "512MiB", "-limit", "map", "0", "-limit", "disk", "0",
		"-regard-warnings", info.format + ":-[0]", "-auto-orient", "-strip", "-colorspace", "sRGB", "-quality", "84"}
	for _, spec := range sizes {
		args = append(args, "(", "+clone", "-resize", fmt.Sprintf("%dx%d>", spec.side, spec.side),
			"-write", "webp:"+spec.name+".webp", "+delete", ")")
	}
	args = append(args, "null:")
	ctx, cancel := context.WithTimeout(ctx, 25*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, "prlimit", args...)
	cmd.Dir = dir
	cmd.Env = []string{"PATH=/usr/bin:/bin", "LC_ALL=C", "OMP_NUM_THREADS=1", "MAGICK_TMPDIR=" + dir}
	cmd.Stdin = bytes.NewReader(data)
	if err := cmd.Run(); err != nil {
		return nil, fmt.Errorf("convert image: %w", err)
	}
	out := make([]object, 0, len(sizes))
	for _, spec := range sizes {
		b, err := os.ReadFile(filepath.Join(dir, spec.name+".webp"))
		if err != nil {
			return nil, err
		}
		w, h := webpDimensions(b)
		if w < 1 || h < 1 || max(w, h) != min(spec.side, max(info.width, info.height)) || len(b) > maxFile {
			return nil, errImage
		}
		out = append(out, object{name: spec.name, width: w, height: h, data: b, checksum: digest(b)})
	}
	return out, nil
}
