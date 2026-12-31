//go:build !integration

package jobs

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	"piano/contracts"
	"piano/internal/market"
)

type testQueues struct {
	EditionQueue
	cancel   context.CancelFunc
	failures int
	problem  string
}

func (q *testQueues) ProcessNext(context.Context) (bool, error) {
	q.cancel()
	return false, context.Canceled
}

func (q *testQueues) StorageFailure(ctx context.Context, _ *market.Job) error {
	q.failures++
	return ctx.Err()
}

func (q *testQueues) Complete(ctx context.Context, _ *market.Job, _, _, _ int, _ *contracts.Keyboard, message string) error {
	q.problem = message
	return ctx.Err()
}

type testStore struct {
	contracts.Storage
	failOn string
	stop   context.CancelFunc
}

func (s testStore) Get(ctx context.Context, key string) ([]byte, error) {
	if deadline, ok := ctx.Deadline(); !ok || time.Until(deadline) > time.Minute {
		panic("unbounded read")
	}
	if s.stop != nil {
		s.stop()
		return nil, ctx.Err()
	}
	if strings.HasSuffix(key, s.failOn) {
		return nil, context.DeadlineExceeded
	}
	return []byte("invalid file"), nil
}

func TestWorkerFailureClassification(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct {
		name, failure string
		retries       int
		invalid, stop bool
	}{
		{"pdf unavailable", ".pdf", 1, false, false},
		{"midi unavailable", ".mid", 1, false, false},
		{"malformed upload", ".unused", 0, true, false},
		{"shutdown during read", "", 0, false, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			ctx, cancel := context.WithCancel(t.Context())
			defer cancel()
			q := new(testQueues)
			store := testStore{failOn: tc.failure}
			if tc.stop {
				store.stop = cancel
			}
			r := Runner{Editions: q, Store: store}
			err := r.process(ctx, &market.Job{Prefix: "upload", Attempt: 1})
			if (tc.stop && !errors.Is(err, context.Canceled)) || (!tc.stop && err != nil) || q.failures != tc.retries || (q.problem != "") != tc.invalid {
				t.Fatalf("error %v, retries %d, media error %q", err, q.failures, q.problem)
			}
		})
	}
}

func TestStopBeforeClaim(t *testing.T) {
	t.Parallel()
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	q := &testQueues{cancel: cancel}
	// CollectUpload and Claim are deliberately absent. No job should be
	// leased once the image queue observes cancellation.
	r := Runner{Images: q, Editions: q}
	if err := r.Run(ctx); err != nil {
		t.Fatal(err)
	}
}
