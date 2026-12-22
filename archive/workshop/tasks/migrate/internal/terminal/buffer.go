// Package terminal stages pages on the receiving station.
package terminal

import (
	"atelier/desk/internal/contract"
	"slices"
)

type queue struct {
	base      uint64
	end       uint64
	cursor    string
	remaining int
	seen      map[string]struct{}
	last      contract.Mark
	pages     []contract.Page
}

func start(p contract.Page) *queue {
	return &queue{base: p.Base, end: p.End, remaining: len(p.Rows) + p.Remaining, seen: make(map[string]struct{})}
}

func checkBody(p contract.Page) error {
	if p.Base > p.End || len(p.Rows) > 100 || p.Remaining < 0 {
		return contract.ErrOrder
	}
	if (p.Next == "") != (p.Remaining == 0) {
		return contract.ErrOrder
	}
	if len(p.Rows) == 0 && (p.Start != "" || p.Next != "") {
		return contract.ErrOrder
	}
	if p.Start != "" && p.Start == p.Next {
		return contract.ErrOrder
	}
	if p.Next != "" && len(p.Next) > 8192 {
		return contract.ErrOrder
	}
	return nil
}

func checkRow(v contract.View, r contract.Change) bool {
	if !r.At.Valid() || !r.Card.Valid(r.Erase) {
		return false
	}
	if r.Erase {
		return true
	}
	if !v.Contains(r.Card) {
		return false
	}
	return r.Card.Equal(r.Card.Canonical())
}

func (q *queue) accepts(p contract.Page, display map[string]contract.Card) error {
	if err := checkBody(p); err != nil {
		return err
	}
	if q.base != p.Base || q.end != p.End || q.cursor != p.Start || q.remaining != len(p.Rows)+p.Remaining {
		return contract.ErrOrder
	}
	local := make(map[string]struct{})
	prev := q.last
	for _, item := range p.Rows {
		if !checkRow(p.View, item) || !prev.Less(item.At) || item.At.Rev <= p.Base || item.At.Rev > p.End {
			return contract.ErrOrder
		}
		key := item.Card.Key
		if _, ok := q.seen[key]; ok {
			return contract.ErrOrder
		}
		if _, ok := local[key]; ok {
			return contract.ErrOrder
		}
		if item.Erase {
			if p.Base == 0 {
				return contract.ErrOrder
			}
			if _, ok := display[key]; !ok {
				return contract.ErrOrder
			}
		}
		local[key] = struct{}{}
		prev = item.At
	}
	return nil
}

func (q *queue) append(p contract.Page) {
	q.pages = append(q.pages, p)
	for _, r := range p.Rows {
		q.seen[r.Card.Key] = struct{}{}
		q.last = r.At
	}
	q.cursor = p.Next
	q.remaining = p.Remaining
}

func (q *queue) install(current map[string]contract.Card) map[string]contract.Card {
	dst := current
	if q.base == 0 {
		dst = make(map[string]contract.Card, len(q.seen))
	}
	for _, p := range q.pages {
		for _, r := range p.Rows {
			if r.Erase {
				delete(dst, r.Card.Key)
			} else {
				dst[r.Card.Key] = r.Card
			}
		}
	}
	return dst
}

func (q *queue) snapshot() []contract.Page {
	return slices.Clone(q.pages)
}
