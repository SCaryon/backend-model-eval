// Package routes associates a session with its current registration.
package routes

import (
	"atelier/stream/internal/contract"
	"atelier/stream/internal/delivery"
	"context"
	"sync"
)

type Directory struct {
	mu      sync.Mutex
	limits  delivery.Limits
	current map[string]*Binding
	closed  bool
	done    chan struct{}
}

func New(limits delivery.Limits) *Directory {
	return &Directory{
		limits:  limits,
		current: make(map[string]*Binding),
		done:    make(chan struct{}),
	}
}

func (d *Directory) Add(name string, h contract.Handler) (*Binding, error) {
	d.mu.Lock()
	defer d.mu.Unlock()
	if d.closed {
		return nil, contract.ErrClosed
	}
	if name == "" || h == nil {
		return nil, contract.ErrInput
	}
	if d.current[name] != nil {
		return nil, contract.ErrTaken
	}
	s := &Binding{
		dir:    d,
		route:  name,
		engine: delivery.Start(d.limits, h),
		done:   make(chan struct{}),
	}
	d.current[name] = s
	return s, nil
}

func (d *Directory) lookup(route string) (*Binding, error) {
	d.mu.Lock()
	defer d.mu.Unlock()
	if d.closed {
		return nil, contract.ErrClosed
	}
	if route == "" {
		return nil, contract.ErrInput
	}
	s := d.current[route]
	if s == nil {
		return nil, contract.ErrUnknown
	}
	return s, nil
}

func (d *Directory) Submit(ctx context.Context, route string, msg contract.Message) (*contract.Promise, error) {
	s, err := d.lookup(route)
	if err != nil {
		return nil, err
	}
	if msg.Tenant == "" || msg.ID == "" {
		return nil, contract.ErrInput
	}
	return s.engine.Enqueue(ctx, msg)
}
