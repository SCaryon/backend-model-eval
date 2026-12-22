package contract

import (
	"context"
	"sync"
)

// Await gives an already observed completion priority over a canceled wait.
func Await(ctx context.Context, ch <-chan struct{}) error {
	select {
	case <-ch:
		return nil
	case <-ctx.Done():
		select {
		case <-ch:
			return nil
		default:
			return ctx.Err()
		}
	}
}

type Promise struct {
	once   sync.Once
	ready  chan struct{}
	result error
}

func NewPromise() *Promise { return &Promise{ready: make(chan struct{})} }
func (p *Promise) Resolve(err error) {
	p.once.Do(func() {
		p.result = err
		close(p.ready)
	})
}
func (p *Promise) Wait(ctx context.Context) error {
	if err := Await(ctx, p.ready); err != nil {
		return err
	}
	return p.result
}
func (p *Promise) Ready() <-chan struct{} { return p.ready }
