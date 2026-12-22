package routes

import (
	"atelier/stream/internal/contract"
	"atelier/stream/internal/delivery"
	"context"
	"sync"
)

type Binding struct {
	route  string
	dir    *Directory
	engine *delivery.Engine
	once   sync.Once
	done   chan struct{}
}

func (s *Binding) Done() <-chan struct{}       { return s.done }
func (s *Binding) Snapshot() contract.Snapshot { return s.engine.Snapshot() }

func (s *Binding) Stop(ctx context.Context) error {
	s.once.Do(func() {
		s.dir.mu.Lock()
		delete(s.dir.current, s.route)
		s.dir.mu.Unlock()
		s.engine.Retire()
		go s.finish()
	})
	return contract.Await(ctx, s.done)
}

func (s *Binding) finish() {
	<-s.engine.Done()
	d := s.dir
	d.mu.Lock()
	defer d.mu.Unlock()
	delete(d.current, s.route)
	close(s.done)
}
