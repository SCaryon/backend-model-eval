package terminal

import (
	"atelier/desk/internal/catalog"
	"atelier/desk/internal/contract"
	"maps"
	"sync"
)

type Station struct {
	mu      sync.RWMutex
	view    contract.View
	rev     uint64
	visible map[string]contract.Card
	pending *queue
	last    *contract.Page
}

func New(view contract.View) (*Station, error) {
	if !view.Valid() {
		return nil, contract.ErrInput
	}
	return &Station{view: view, visible: make(map[string]contract.Card)}, nil
}

// View is fixed for the lifetime of the station.
func (s *Station) View() contract.View { return s.view }

func (s *Station) Inspect() contract.Progress {
	s.mu.RLock()
	defer s.mu.RUnlock()
	result := contract.Progress{Rev: s.rev}
	if q := s.pending; q != nil {
		result.Staging = true
		result.Base = q.base
		result.End = q.end
		result.Cursor = q.cursor
		result.Remaining = q.remaining
		result.Received = len(q.seen)
	}
	return result
}

func (s *Station) Display() contract.Sheet {
	s.mu.RLock()
	defer s.mu.RUnlock()
	cards := make([]contract.Card, 0, len(s.visible))
	content := s.visible
	if s.pending != nil && s.pending.base > 0 {
		content = s.pending.install(maps.Clone(content))
	}
	for _, c := range content {
		cards = append(cards, c)
	}
	return catalog.Arrange(s.view, s.rev, cards)
}

func (s *Station) Discard() {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.pending = nil
}

func (s *Station) Take(p contract.Page) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.take(p)
}

// take runs in the critical section and during startup replay.
func (s *Station) take(p contract.Page) error {
	if p.View != s.view {
		return contract.ErrOrder
	}
	if s.last != nil && s.last.Base == p.Base && s.last.End == p.End && s.last.Start == p.Start {
		return nil
	}
	q := s.pending
	if q == nil {
		if p.Start != "" || p.End < s.rev || p.Base != 0 && p.Base != s.rev {
			return contract.ErrOrder
		}
		q = start(p)
	}
	if err := q.accepts(p, s.visible); err != nil {
		return err
	}
	saved := p.Clone()
	q.append(saved)
	s.last = &saved
	if q.cursor != "" {
		s.pending = q
		return nil
	}
	s.visible = q.install(s.visible)
	s.rev = q.end
	s.pending = nil
	return nil
}
