package stream_test

import (
	"atelier/stream"
	"context"
	"errors"
	"sync"
	"testing"
	"time"
)

func TestNormalQueue(t *testing.T) {
	ctx, stop := context.WithTimeout(context.Background(), 2*time.Second)
	defer stop()
	var mu sync.Mutex
	var ids []string
	b := stream.New(3, 2)
	callbackErr := errors.New("cannot render")
	s, err := b.Subscribe("print", func(ctx context.Context, m stream.Message) error {
		mu.Lock()
		ids = append(ids, m.ID)
		mu.Unlock()
		if m.ID == "bad" {
			return callbackErr
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	var receipts []*stream.Receipt
	for _, id := range []string{"ok", "bad", "ok"} {
		r, err := b.Send(ctx, "print", stream.Message{Tenant: "one", ID: id})
		if err != nil {
			t.Fatal(err)
		}
		receipts = append(receipts, r)
	}
	for i, r := range receipts {
		var want error
		if i == 1 {
			want = callbackErr
		}
		if got := r.Wait(ctx); got != want {
			t.Fatalf("receipt %d %v", i, got)
		}
	}
	if err := s.Stop(ctx); err != nil {
		t.Fatal(err)
	}
	if err := b.Close(ctx); err != nil {
		t.Fatal(err)
	}
	mu.Lock()
	defer mu.Unlock()
	if len(ids) != 3 || ids[0] != "ok" || ids[1] != "bad" || ids[2] != "ok" {
		t.Fatal(ids)
	}
	if got := s.Snapshot(); got.Accepted != 3 || got.Succeeded != 2 || got.Failed != 1 {
		t.Fatal(got)
	}
}
func TestRouting(t *testing.T) {
	ctx, stop := context.WithTimeout(context.Background(), 2*time.Second)
	defer stop()
	b := stream.New(1, 3)
	h := func(context.Context, stream.Message) error { return nil }
	if _, err := b.Subscribe("x", nil); err != stream.ErrInput {
		t.Fatal(err)
	}
	if _, err := b.Subscribe("x", h); err != nil {
		t.Fatal(err)
	}
	if _, err := b.Subscribe("x", h); err != stream.ErrTaken {
		t.Fatal(err)
	}
	if _, err := b.Send(ctx, "y", stream.Message{Tenant: "one", ID: "a"}); err != stream.ErrUnknown {
		t.Fatal(err)
	}
	if err := b.Close(ctx); err != nil {
		t.Fatal(err)
	}
	if _, err := b.Subscribe("z", h); err != stream.ErrClosed {
		t.Fatal(err)
	}
}
func TestCanceledOffer(t *testing.T) {
	b := stream.New(1, 1)
	h := func(context.Context, stream.Message) error { return nil }
	s, err := b.Subscribe("print", h)
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err := b.Send(ctx, "print", stream.Message{Tenant: "one", ID: "a"}); err != context.Canceled {
		t.Fatal(err)
	}
	if s.Snapshot().Accepted != 0 {
		t.Fatal(s.Snapshot())
	}
	if err := b.Close(context.Background()); err != nil {
		t.Fatal(err)
	}
}
