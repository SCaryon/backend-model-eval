// Package journal maintains per-album editions. Published roots never change.
package journal

import (
	"atelier/folio/internal/contract"
	"sync"
	"sync/atomic"
)

const stripeWidth = 8

type DB struct {
	cold   atomic.Uint64
	mu     sync.RWMutex
	albums map[string]*series
}

func New() *DB { return &DB{albums: make(map[string]*series)} }

type series struct {
	mu     sync.RWMutex
	blocks []*block
	count  int
}

type block struct {
	first    int
	versions []*Edition
}

func (db *DB) entry(album string, create bool) *series {
	db.mu.RLock()
	s := db.albums[album]
	db.mu.RUnlock()
	if s != nil || !create {
		return s
	}
	db.mu.Lock()
	defer db.mu.Unlock()
	if db.albums[album] == nil {
		db.albums[album] = new(series)
	}
	return db.albums[album]
}

func (db *DB) Apply(album string, b contract.Batch) (int, error) {
	if album == "" || !valid(b) {
		return 0, contract.ErrInput
	}
	s := db.entry(album, true)
	s.mu.Lock()
	defer s.mu.Unlock()
	var prev *Edition
	if s.count > 0 {
		tail := s.blocks[len(s.blocks)-1]
		prev = tail.versions[len(tail.versions)-1]
	}
	next := build(prev, b)
	next.change = digest(s.count+1, b)
	if s.count%stripeWidth == 0 {
		s.blocks = append(s.blocks, &block{first: s.count + 1})
	}
	i := len(s.blocks) - 1
	// Readers can retain any prefix. Copy only the last block.
	old := s.blocks[i]
	editions := append([]*Edition{}, old.versions...)
	editions = append(editions, next)
	s.blocks[i] = &block{first: old.first, versions: editions}
	s.count++
	return s.count, nil
}

type View struct {
	blocks []*block
	head   int
	cold   *atomic.Uint64
}

func (db *DB) Read(album string) (View, bool) {
	s := db.entry(album, false)
	if s == nil {
		return View{}, false
	}
	s.mu.RLock()
	defer s.mu.RUnlock()
	if s.count == 0 {
		return View{}, false
	}
	return View{append([]*block(nil), s.blocks...), s.count, &db.cold}, true
}

func (v View) Head() int { return v.head }
func (v View) At(rev int) (*Edition, bool) {
	if rev < 1 || rev > v.head {
		return nil, false
	}
	if rev < v.head {
		v.cold.Add(1)
	}
	b := v.blocks[(rev-1)/stripeWidth]
	return b.versions[rev-b.first], true
}
func (v View) Current() *Edition {
	e, _ := v.At(v.head)
	return e
}
