package delivery

import (
	"atelier/stream/internal/contract"
	"atelier/stream/internal/spool"
	"context"
	"sync"
)

type Limits struct{ Workers, Backlog int }

type Engine struct {
	tasks    *spool.Queue
	post     contract.Handler
	lifetime context.Context
	release  context.CancelFunc
	wg       sync.WaitGroup
	done     chan struct{}
}

func Start(cfg Limits, h contract.Handler) *Engine {
	life, cancel := context.WithCancel(context.Background())
	engine := &Engine{
		tasks: spool.New(cfg.Backlog), post: h,
		lifetime: life, release: cancel, done: make(chan struct{}),
	}
	engine.wg.Add(cfg.Workers)
	for range cfg.Workers {
		go engine.consume()
	}
	go engine.join()
	return engine
}

func (e *Engine) consume() {
	defer e.wg.Done()
	for {
		w := e.tasks.Take()
		if w == nil {
			return
		}
		err := e.post(e.lifetime, w.Payload)
		e.tasks.Finish(w, err)
	}
}
func (e *Engine) join() {
	e.wg.Wait()
	e.release()
	close(e.done)
}
func (e *Engine) Enqueue(ctx context.Context, m contract.Message) (*contract.Promise, error) {
	return e.tasks.Submit(ctx, m)
}
func (e *Engine) Retire() {
	e.tasks.Seal()
}
func (e *Engine) Done() <-chan struct{}       { return e.done }
func (e *Engine) Snapshot() contract.Snapshot { return e.tasks.Snapshot() }
