package market

import (
	"piano/internal/seeddata"
	"sync"
	"testing"
)

var fixtureMetadata = sync.OnceValues(func() (seeddata.Metadata, error) { return seeddata.Load("../../seed") })

func metadata(t *testing.T) seeddata.Metadata {
	t.Helper()
	m, err := fixtureMetadata()
	if err != nil {
		t.Fatal(err)
	}
	return m
}
