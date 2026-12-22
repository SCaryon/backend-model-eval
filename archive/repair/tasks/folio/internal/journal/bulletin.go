package journal

import (
	"atelier/folio/internal/contract"
	"slices"
)

type ScopeChange struct {
	ID    string
	Value contract.Scope
}

// Change is the metadata projection of one committed edit.
type Change struct {
	Revision    int
	AlbumScope  contract.Scope
	Items       []ScopeChange
	Memberships []contract.Membership
}

func digest(rev int, b contract.Batch) Change {
	c := Change{Revision: rev, AlbumScope: b.Scope, Memberships: slices.Clone(b.Memberships)}
	for _, w := range b.Items {
		c.Items = append(c.Items, ScopeChange{w.ID, w.Scope})
	}
	return c
}

func (db *DB) ArchiveReads() uint64 { return db.cold.Load() }

// Changes returns the remainder of one block, starting strictly after after.
// More means another block is available in this read view.
func (v View) Changes(after int) (entries []Change, more bool) {
	if after < 0 || after >= v.head {
		return nil, false
	}
	b := v.blocks[after/stripeWidth]
	for _, e := range b.versions[after+1-b.first:] {
		c := e.change
		c.Items = slices.Clone(c.Items)
		c.Memberships = slices.Clone(c.Memberships)
		entries = append(entries, c)
	}
	return entries, entries[len(entries)-1].Revision < v.head
}
