// Package bootstrap imports the optional, versioned demo dataset. Only the
// seed command needs access to these files, never the API or worker.
package bootstrap

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"

	"golang.org/x/sync/errgroup"
	"piano/internal/assets"
)

type image struct {
	ID                  int
	Name, Kind, File    string
	Columns, Rows, Tile int
}

// Split the legacy sheets only once per import. The exported PNGs are each
// ingested as an independent original; there are no sprite rules in the UI.
func Images(ctx context.Context, root string, library *assets.Service) error {
	manifest, err := os.ReadFile(filepath.Join(root, "assets.json"))
	if err != nil {
		return err
	}
	var images []image
	if err = json.Unmarshal(manifest, &images); err != nil {
		return err
	}
	tmp, err := os.MkdirTemp("", "piano-images-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(tmp)
	sheets := map[string]string{}
	ids := map[int]bool{}
	for i, img := range images {
		if !filepath.IsLocal(img.File) || ids[img.ID] {
			return fmt.Errorf("invalid seed image %d", img.ID)
		}
		ids[img.ID] = true
		file := filepath.Join(root, "images", img.File)
		if img.Columns > 0 {
			if img.Rows < 1 || img.Tile < 0 || img.Tile >= img.Columns*img.Rows {
				return fmt.Errorf("invalid tile %d", img.ID)
			}
			prefix := sheets[file]
			if prefix == "" {
				prefix = filepath.Join(tmp, fmt.Sprintf("sheet%d-", i))
				grid := fmt.Sprintf("%dx%d@", img.Columns, img.Rows)
				cmd := exec.CommandContext(ctx, "convert", "webp:"+file, "-crop", grid, "+repage", "-strip", "png:"+prefix+"%d.png")
				cmd.Env = []string{"PATH=/usr/bin:/bin", "MAGICK_THREAD_LIMIT=1"}
				if err := cmd.Run(); err != nil {
					return fmt.Errorf("split %s: %w", file, err)
				}
				sheets[file] = prefix
			}
			file = fmt.Sprintf("%s%d.png", prefix, img.Tile)
		}
		images[i].File = file
	}
	group, work := errgroup.WithContext(ctx)
	group.SetLimit(3)
	for _, img := range images {
		if work.Err() != nil {
			break
		}
		group.Go(func() error {
			data, err := os.ReadFile(img.File)
			if err != nil {
				return err
			}
			if err := library.Seed(work, img.ID, img.Name, img.Kind, data); err != nil {
				return fmt.Errorf("image %d (%s): %w", img.ID, img.Name, err)
			}
			return nil
		})
	}
	return group.Wait()
}
