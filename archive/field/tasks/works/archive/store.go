// Package archive is a small in-memory model of our versioned content index.
package archive

import (
	"sort"
	"sync"
)

// IDs are unique within a creator, not across creators. Changing creator or
// Created on an existing work is unsupported. Created is a Unix millisecond.
type Work struct {
	Creator    string
	ID         string
	Created    int64
	Title      string
	State      string // published or draft
	Scope      string // all or self
	Deleted    bool
	Kind       string // normalized at write time for native posts from 2023 on
	Source     string // native, import, or empty on records migrated before 2021
	ImportType int
	AlbumSize  int
	FootageMS  int
}

type Key struct {
	Created int64
	ID      string
}

func (w Work) Key() Key { return Key{w.Created, w.ID} }
func (k Key) Before(b Key) bool {
	if k.Created != b.Created {
		return k.Created > b.Created
	}
	return k.ID < b.ID
}

type version struct {
	stamp uint64
	row   Work
}
type identity struct{ creator, id string }

type Store struct {
	mu      sync.RWMutex
	rev     uint64
	history map[identity][]version
}

func New() *Store { return &Store{history: make(map[identity][]version)} }

func (s *Store) Revision() uint64 {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.rev
}

// Put writes one new version atomically, including for deletions.
func (s *Store) Put(row Work) uint64 {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.rev++
	k := identity{row.Creator, row.ID}
	s.history[k] = append(s.history[k], version{s.rev, row})
	return s.rev
}

func find(vs []version, rev uint64) (Work, bool) {
	i := sort.Search(len(vs), func(i int) bool { return vs[i].stamp > rev })
	if i == 0 {
		return Work{}, false
	}
	return vs[i-1].row, true
}

func (s *Store) At(creator, id string, rev uint64) (Work, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return find(s.history[identity{creator, id}], rev)
}

// Scan reads a shard window in feed order. Rows have not passed moderation,
// visibility or client filters. It can return fewer than 'size' even when
// more is true. Advance past the last scanned key in that case.
func (s *Store) Scan(creator string, rev uint64, after Key, size int) ([]Work, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	if size < 1 {
		return nil, false
	}
	if size > 8 {
		size = 8
	}
	var rows []Work
	for k, h := range s.history {
		if k.creator != creator {
			continue
		}
		w, ok := find(h, rev)
		if !ok || (after.ID != "" && !after.Before(w.Key())) {
			continue
		}
		rows = append(rows, w)
	}
	sort.Slice(rows, func(i, j int) bool { return rows[i].Key().Before(rows[j].Key()) })
	if len(rows) > size {
		return rows[:size], true
	}
	return rows, false
}
