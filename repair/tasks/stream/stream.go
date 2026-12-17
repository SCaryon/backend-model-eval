// Package stream posts in-process export notifications to local subscribers.
package stream

import (
	"atelier/stream/internal/contract"
	"atelier/stream/internal/delivery"
	"atelier/stream/internal/routes"
	"context"
)

type (
	Message  = contract.Message
	Handler  = contract.Handler
	Snapshot = contract.Snapshot
)

var (
	ErrInput   = contract.ErrInput
	ErrTaken   = contract.ErrTaken
	ErrUnknown = contract.ErrUnknown
	ErrStopped = contract.ErrStopped
	ErrClosed  = contract.ErrClosed
)

type Board struct{ rt *routes.Directory }
type Session struct{ binding *routes.Binding }
type Receipt struct{ result *contract.Promise }

func New(workers, backlog int) *Board {
	if workers < 1 || backlog < 1 {
		panic("invalid limits")
	}
	return &Board{rt: routes.New(delivery.Limits{Workers: workers, Backlog: backlog})}
}
func (b *Board) Subscribe(name string, h Handler) (*Session, error) {
	entry, err := b.rt.Add(name, h)
	if err != nil {
		return nil, err
	}
	return &Session{binding: entry}, nil
}
func (b *Board) Send(ctx context.Context, route string, m Message) (*Receipt, error) {
	r, err := b.rt.Submit(ctx, route, m)
	if err != nil {
		return nil, err
	}
	return &Receipt{result: r}, nil
}
func (b *Board) Close(ctx context.Context) error  { return b.rt.Close(ctx) }
func (s *Session) Stop(ctx context.Context) error { return s.binding.Stop(ctx) }
func (s *Session) Done() <-chan struct{}          { return s.binding.Done() }
func (s *Session) Snapshot() Snapshot             { return s.binding.Snapshot() }
func (r *Receipt) Wait(ctx context.Context) error { return r.result.Wait(ctx) }
func (r *Receipt) Done() <-chan struct{}          { return r.result.Ready() }
