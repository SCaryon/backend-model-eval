package routes

import (
	"atelier/stream/internal/contract"
	"context"
)

func (d *Directory) Close(ctx context.Context) error {
	d.mu.Lock()
	if !d.closed {
		d.closed = true
		list := make([]*Binding, 0, len(d.current))
		for _, s := range d.current {
			list = append(list, s)
		}
		go d.drain(list)
	}
	d.mu.Unlock()
	return contract.Await(ctx, d.done)
}

func (d *Directory) drain(list []*Binding) {
	for _, s := range list {
		_ = s.Stop(context.Background())
	}
	close(d.done)
}
