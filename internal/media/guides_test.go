//go:build !integration

package media

import (
	"encoding/json"
	"fmt"
	"os"
)

func readGuideFixture(name string) ([]byte, error) {
	data, err := os.ReadFile("../../seed/guides.json")
	if err != nil {
		return nil, err
	}
	var guides map[string]json.RawMessage
	if err = json.Unmarshal(data, &guides); err != nil {
		return nil, err
	}
	b, ok := guides[name]
	if !ok {
		return nil, fmt.Errorf("missing guide %q", name)
	}
	return b, nil
}
