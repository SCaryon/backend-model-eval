package relay_test

import (
	"context"
	"notify/relay"
	"sync"
	"testing"
	"time"
)

func TestExistingCustomer(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	in := make(chan relay.Job, 5)
	for _, id := range []string{"A", "B", "A", "C", "B"} {
		in <- relay.Job{Merchant: "flower", ID: id, Body: "msg:" + id}
	}
	close(in)
	var mu sync.Mutex
	var order string
	stats, err := relay.Run(ctx, in, func(_ context.Context, j relay.Job) relay.Result {
		mu.Lock()
		defer mu.Unlock()
		if j.Merchant != "flower" || j.Body != "msg:"+j.ID {
			t.Error("mutated payload")
		}
		order += j.ID
		if j.ID == "B" {
			return relay.Result{Status: 422}
		}
		return relay.Result{Status: 204}
	})
	mu.Lock()
	defer mu.Unlock()
	if err != nil || order != "ABC" || stats != (relay.Report{Delivered: 2, Rejected: 1}) {
		t.Fatalf("%q %+v %v", order, stats, err)
	}
}

func TestClosedEmpty(t *testing.T) {
	in := make(chan relay.Job)
	close(in)
	r, err := relay.Run(context.Background(), in, func(context.Context, relay.Job) relay.Result {
		t.Error("unexpected send")
		return relay.Result{Status: 204}
	})
	if r != (relay.Report{}) || err != nil {
		t.Fatal(r, err)
	}
}
