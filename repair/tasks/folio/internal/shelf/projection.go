package shelf

import (
	"atelier/folio/internal/contract"
	"atelier/folio/internal/journal"
	"atelier/folio/internal/link"
)

type Projection struct {
	who      Identity
	versions journal.View
	bookmark link.Position
	source   *journal.Edition
}

func For(q contract.Request, v journal.View, p link.Position) *Projection {
	e, _ := v.At(p.Rev)
	return &Projection{
		who: Identity{q.Album, q.Viewer}, versions: v, bookmark: p, source: e,
	}
}

func (p *Projection) included(id string) bool {
	if !p.who.permitted(p.source, id) {
		return false
	}
	return p.who.permitted(p.versions.Current(), id)
}

// Page builds cards in archive order and reads through the first overrun.
func (p *Projection) Page(q contract.Request) contract.Result {
	after := p.bookmark.Start
	result := contract.Result{Items: []contract.Card{}, Revision: p.bookmark.Rev}
	var last contract.Item
	walk(p.source, after, func(w contract.Item) bool {
		if !p.included(w.ID) {
			return true
		}
		if len(result.Items) == q.Limit {
			result.Next = link.Next(q, p.bookmark.Rev, last)
			return false
		}
		result.Items = append(result.Items, card(w))
		last = w
		return true
	})
	return result
}

func card(w contract.Item) contract.Card {
	return contract.Card{ID: w.ID, Title: w.Title, Rank: w.Rank}
}
func walk(e *journal.Edition, from int, visit func(contract.Item) bool) {
	for i := from; i < e.Len(); {
		batch := e.Slice(i, 7)
		for _, item := range batch {
			if !visit(item) {
				return
			}
		}
		i += len(batch)
	}
}
