// Package spool implements bounded per-subscription admission.
package spool

import (
	"atelier/stream/internal/contract"
	"context"
	"sync"
)

type Queue struct {
	mu      sync.Mutex
	backlog int
	waiting waiting
	active  map[string]*Work
	sealed  bool
	changed chan struct{}
	tally   totals
}

func New(limit int) *Queue {
	return &Queue{backlog: limit, active: make(map[string]*Work), changed: make(chan struct{})}
}

// signal is called with the queue locked.
func (q *Queue) signal() {
	close(q.changed)
	q.changed = make(chan struct{})
}

func (q *Queue) Submit(ctx context.Context, payload contract.Message) (*contract.Promise, error) {
	for {
		q.mu.Lock()
		if q.sealed {
			q.mu.Unlock()
			return nil, contract.ErrStopped
		}
		if err := ctx.Err(); err != nil {
			q.mu.Unlock()
			return nil, err
		}
		if q.waiting.size < q.backlog {
			p := contract.NewPromise()
			q.waiting.push(&Work{Payload: payload, Future: p})
			q.tally.accepted++
			q.signal()
			q.mu.Unlock()
			return p, nil
		}
		changed := q.changed
		q.mu.Unlock()
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		case <-changed:
		}
	}
}

func (q *Queue) Take() *Work {
	for {
		q.mu.Lock()
		t := q.waiting.pop(q.active)
		if t != nil {
			q.active[t.Payload.Tenant] = t
			q.tally.started++
			q.signal()
			q.mu.Unlock()
			return t
		}
		if q.sealed && q.waiting.size == 0 {
			q.mu.Unlock()
			return nil
		}
		changed := q.changed
		q.mu.Unlock()
		<-changed
	}
}

func (q *Queue) Seal() {
	q.mu.Lock()
	defer q.mu.Unlock()
	if !q.sealed {
		q.sealed = true
		q.signal()
	}
}
