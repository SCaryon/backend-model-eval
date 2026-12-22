// Package catalog maintains the room's working projection.
package catalog

import (
	"atelier/desk/internal/contract"
	"slices"
)

type Record struct {
	At      contract.Mark
	Deleted bool
	Card    contract.Card
}

func (r Record) Change() contract.Change {
	return contract.Change{At: r.At, Erase: r.Deleted, Card: r.Card.Clone()}
}

type Table struct {
	byKey  map[string]Record
	albums map[string]map[string]struct{}
	labels map[string]map[string]struct{}
	live   int
}

func New() *Table {
	return &Table{byKey: make(map[string]Record), albums: make(map[string]map[string]struct{}), labels: make(map[string]map[string]struct{})}
}

func Read(rows []Record) *Table {
	t := New()
	for _, r := range rows {
		t.Put(r)
	}
	return t
}

func (t *Table) Lookup(id string) (Record, bool) {
	r, ok := t.byKey[id]
	return r, ok
}

func (t *Table) Size() int   { return len(t.byKey) }
func (t *Table) Count() int  { return t.live }
func (t *Table) Albums() int { return len(t.albums) }

func include(index map[string]map[string]struct{}, group, key string) {
	bucket := index[group]
	if bucket == nil {
		bucket = make(map[string]struct{})
		index[group] = bucket
	}
	bucket[key] = struct{}{}
}

func exclude(index map[string]map[string]struct{}, group, key string) {
	bucket := index[group]
	delete(bucket, key)
	if len(bucket) == 0 {
		delete(index, group)
	}
}

func (t *Table) Put(r Record) {
	key := r.Card.Key
	if prev, ok := t.byKey[key]; ok && !prev.Deleted {
		t.live--
		exclude(t.albums, prev.Card.Album, key)
		for _, s := range prev.Card.Labels {
			exclude(t.labels, s, key)
		}
	}
	t.byKey[key] = r
	if r.Deleted {
		return
	}
	t.live++
	include(t.albums, r.Card.Album, key)
	for _, s := range r.Card.Labels {
		include(t.labels, s, key)
	}
}

// Select starts with the smaller available index and applies the
// complete predicate to the selected keys.
func (t *Table) Select(v contract.View) []Record {
	var bucket map[string]struct{}
	indexed := false
	if v.Album != "" {
		bucket = t.albums[v.Album]
		indexed = true
	}
	if v.Label != "" {
		b := t.labels[v.Label]
		if !indexed || len(b) < len(bucket) {
			bucket = b
			indexed = true
		}
	}
	out := make([]Record, 0)
	add := func(r Record) {
		if !r.Deleted && v.Contains(r.Card) {
			out = append(out, r)
		}
	}
	if indexed {
		for key := range bucket {
			add(t.byKey[key])
		}
	} else {
		for _, r := range t.byKey {
			add(r)
		}
	}
	return out
}

// Entries are immutable until control returns to the caller.
// Never hand the backing label slices to a client.
func (t *Table) Entries() []Record {
	keys := make([]string, 0, len(t.byKey))
	for k := range t.byKey {
		keys = append(keys, k)
	}
	slices.Sort(keys)
	out := make([]Record, 0, len(keys))
	for _, k := range keys {
		out = append(out, t.byKey[k])
	}
	return out
}
