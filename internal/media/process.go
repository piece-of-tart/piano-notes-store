// Package media validates piano editions and derives safe, independent previews.
package media

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"image"
	"image/draw"
	"image/png"
	"os/exec"
	"strconv"
	"strings"
	"time"
)

const MaxPDFBytes = 15 << 20

type Result struct {
	Pages         int
	Image         []byte
	Full, Preview Track
}

// Process never returns partial media on failure, so an invalid file cannot
// accidentally publish the other half of an edition.
func Process(ctx context.Context, pdf, midi []byte) (Result, error) {
	if err := ctx.Err(); err != nil {
		return Result{}, err
	}
	if len(pdf) > MaxPDFBytes {
		return Result{}, errors.New("размер PDF превышает 15 МиБ")
	}
	if !bytes.HasPrefix(pdf, []byte("%PDF-")) {
		return Result{}, errors.New("загрузите файл в формате PDF")
	}
	track, err := parseMIDI(midi)
	if err != nil {
		return Result{}, err
	}
	fragment := boundedTrack(track, min(30_000, track.DurationMs/4))
	if !hasSound(fragment) {
		return Result{}, errors.New("в начале MIDI нет звучащих нот: сократите паузу перед первой нотой")
	}
	ctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	pages, preview, err := render(ctx, pdf)
	if err != nil {
		return Result{}, err
	}
	return Result{
		Pages: pages, Image: preview, Full: boundedTrack(track, track.DurationMs),
		Preview: fragment,
	}, nil
}

type limitedOutput struct {
	buf   bytes.Buffer
	limit int
}

func (w *limitedOutput) Write(p []byte) (int, error) {
	if w.buf.Len()+len(p) > w.limit {
		return 0, errors.New("превышен лимит вывода при обработке PDF")
	}
	return w.buf.Write(p)
}

func poppler(ctx context.Context, pdf []byte, limit int, args ...string) ([]byte, error) {
	// Limit both CPU and address space of native code. Files and filenames
	// supplied by the user never become command arguments. No secrets in env.
	params := append([]string{"--as=402653184", "--cpu=8", "--"}, args...)
	cmd := exec.CommandContext(ctx, "prlimit", params...)
	cmd.Env = []string{"PATH=/usr/bin:/bin", "LC_ALL=C"}
	cmd.Stdin = bytes.NewReader(pdf)
	out := limitedOutput{limit: limit}
	cmd.Stdout = &out
	if err := cmd.Run(); err != nil {
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		var exit *exec.ExitError
		if !errors.As(err, &exit) || exit.ExitCode() == 127 {
			return nil, fmt.Errorf("недоступен обработчик PDF: %w", err)
		}
		return nil, errors.New("не удалось открыть PDF: проверьте целостность файла и отсутствие пароля")
	}
	return out.buf.Bytes(), nil
}

func render(ctx context.Context, pdf []byte) (int, []byte, error) {
	info, err := poppler(ctx, pdf, 128<<10, "pdfinfo", "-")
	if err != nil {
		return 0, nil, err
	}
	pages := 0
	for _, line := range strings.Split(string(info), "\n") {
		if count, ok := strings.CutPrefix(line, "Pages:"); ok {
			pages, _ = strconv.Atoi(strings.TrimSpace(count))
		}
		if flag, ok := strings.CutPrefix(line, "Encrypted:"); ok && strings.HasPrefix(strings.TrimSpace(flag), "yes") {
			return 0, nil, errors.New("загрузите PDF без шифрования")
		}
	}
	if pages < 1 {
		return 0, nil, errors.New("не удалось определить число страниц PDF")
	}
	data, err := poppler(ctx, pdf, 16<<20, "pdftoppm", "-singlefile", "-scale-to", "1800", "-png", "-")
	if err != nil {
		return 0, nil, err
	}
	cfg, err := png.DecodeConfig(bytes.NewReader(data))
	if err != nil || cfg.Width < 3 || cfg.Width > 1801 || cfg.Height < 3 || cfg.Height > 1801 {
		return 0, nil, errors.New("недопустимые размеры страницы PDF")
	}
	src, err := png.Decode(bytes.NewReader(data))
	if err != nil {
		return 0, nil, errors.New("не удалось подготовить изображение нот")
	}
	crop := image.NewRGBA(image.Rect(0, 0, cfg.Width, cfg.Height/3))
	draw.Draw(crop, crop.Bounds(), src, image.Point{}, draw.Src)
	var preview bytes.Buffer
	if err := png.Encode(&preview, crop); err != nil {
		return 0, nil, err
	}
	return pages, preview.Bytes(), nil
}
