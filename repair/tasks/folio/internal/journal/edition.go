package journal

import (
	"atelier/folio/internal/contract"
	"sort"
)

type Edition struct {
	change Change
	scope  contract.Scope
	seats  map[string]bool
	items  map[string]contract.Item
	order  []string
	pos    map[string]int
}

func (e *Edition) index() {
	for id := range e.items {
		e.order = append(e.order, id)
	}
	sort.Slice(e.order, func(i, j int) bool {
		a, b := e.items[e.order[i]], e.items[e.order[j]]
		if a.Rank != b.Rank {
			return a.Rank > b.Rank
		}
		return a.ID < b.ID
	})
	e.pos = make(map[string]int, len(e.order))
	for i, id := range e.order {
		e.pos[id] = i
	}
}
func (e *Edition) Len() int                { return len(e.order) }
func (e *Edition) Scope() contract.Scope   { return e.scope }
func (e *Edition) Member(user string) bool { return e.seats[user] }
func (e *Edition) Get(id string) (contract.Item, bool) {
	item, ok := e.items[id]
	return item, ok
}
func (e *Edition) Position(id string) (int, bool) {
	pos, ok := e.pos[id]
	return pos, ok
}

// Slice returns a bounded range from the original ordering.
func (e *Edition) Slice(start, limit int) []contract.Item {
	if start < 0 || start >= e.Len() || limit <= 0 {
		return nil
	}
	end := min(start+limit, e.Len())
	rows := make([]contract.Item, 0, end-start)
	for _, id := range e.order[start:end] {
		rows = append(rows, e.items[id])
	}
	return rows
}
