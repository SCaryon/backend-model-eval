package engine_test

import (
	"testing"

	"lsmquant.eval/internal/engine"
)

func TestSmokeAPISignatures(t *testing.T) {
	dir := t.TempDir()
	eng, err := engine.Open(dir)
	if err != nil {
		t.Fatalf("Open failed: %v", err)
	}
	defer func() { _ = eng.Close() }()

	if err := eng.Put(nil, 1, nil, 1); err == nil {
		t.Fatalf("expected error on empty key Put")
	}
	if err := eng.Delete(nil, 1); err == nil {
		t.Fatalf("expected error on empty key Delete")
	}
	var _ func([]byte, int64, []byte, uint64) error = eng.Put
	var _ func([]byte, uint64) error = eng.Delete
	var _ func([]byte) (int64, []byte, uint64, bool, error) = eng.Get
	var _ func([]byte, []byte) (engine.RangeStats, error) = eng.RangeAggregate
	var _ func() error = eng.Sync
	var _ func() error = eng.Close
}
