package media

import (
	"context"
	"encoding/json"
)

type Writer interface {
	Put(context.Context, string, []byte) error
}

// SaveDerived writes all renditions before the edition can become ready.
func SaveDerived(ctx context.Context, store Writer, prefix string, result Result) error {
	for name, track := range map[string]Track{"full": result.Full, "preview": result.Preview} {
		data, err := json.Marshal(track)
		if err != nil {
			return err
		}
		if err = store.Put(ctx, prefix+"/"+name+".json", data); err != nil {
			return err
		}
	}
	return store.Put(ctx, prefix+"/preview.png", result.Image)
}
