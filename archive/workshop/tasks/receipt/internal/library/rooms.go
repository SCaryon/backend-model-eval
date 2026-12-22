// Package library multiplexes independent journals in a single process.
package library

import (
	"atelier/desk/internal/book"
	"atelier/desk/internal/contract"
	"atelier/desk/internal/feed"
	"sync"
)

type room struct {
	sync.RWMutex
	journal *book.Book
}

type Store struct {
	mu    sync.RWMutex
	rooms map[string]*room
}

func New() *Store { return &Store{rooms: make(map[string]*room)} }

func (s *Store) find(name string) *room {
	s.mu.RLock()
	r := s.rooms[name]
	s.mu.RUnlock()
	return r
}

func (s *Store) lookup(name string, create bool) (*room, error) {
	if !contract.ID(name) {
		return nil, contract.ErrInput
	}
	if r := s.find(name); r != nil {
		return r, nil
	}
	if !create {
		return &room{journal: book.Empty()}, nil
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	r := s.rooms[name]
	if r == nil {
		r = &room{journal: book.Empty()}
		s.rooms[name] = r
	}
	return r, nil
}

func (s *Store) Post(b contract.Batch) (contract.Receipt, error) {
	req, err := book.Prepare(b)
	if err != nil {
		return contract.Receipt{}, err
	}
	r, err := s.lookup(b.Room, true)
	if err != nil {
		return contract.Receipt{}, err
	}
	r.Lock()
	defer r.Unlock()
	return r.journal.Commit(req)
}

func (s *Store) Status(name string) (contract.Info, error) {
	r, err := s.lookup(name, false)
	if err != nil {
		return contract.Info{}, err
	}
	r.RLock()
	defer r.RUnlock()
	return r.journal.Status(), nil
}

func (s *Store) Trim(name string, through uint64) error {
	r, err := s.lookup(name, false)
	if err != nil {
		return err
	}
	r.Lock()
	defer r.Unlock()
	return r.journal.Cut(through)
}

func (s *Store) Pull(q contract.Query) (contract.Page, error) {
	r, err := s.lookup(q.View.Room, false)
	if err != nil {
		return contract.Page{}, err
	}
	r.RLock()
	defer r.RUnlock()
	return feed.Build(r.journal, q)
}

func (s *Store) Preview(v contract.View, rev uint64) (contract.Sheet, error) {
	if !v.Valid() {
		return contract.Sheet{}, contract.ErrInput
	}
	r, err := s.lookup(v.Room, false)
	if err != nil {
		return contract.Sheet{}, err
	}
	r.RLock()
	defer r.RUnlock()
	if rev == 0 {
		rev = r.journal.Head()
	}
	t, err := r.journal.Snap(rev)
	if err != nil {
		return contract.Sheet{}, err
	}
	return t.Sheet(v, rev), nil
}
