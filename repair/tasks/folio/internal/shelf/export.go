package shelf

import "atelier/folio/internal/contract"

// Download and the header count use the same full-shelf visitor.
func (p *Projection) Download() contract.Result {
	data := contract.Result{Revision: p.bookmark.Rev, Items: []contract.Card{}}
	p.scan(func(offset int, item contract.Item) {
		data.Count++
		if offset >= p.bookmark.Start {
			data.Items = append(data.Items, card(item))
		}
	})
	return data
}

func (p *Projection) Count() int {
	total := 0
	p.scan(func(_ int, _ contract.Item) { total++ })
	return total
}

func (p *Projection) scan(visit func(int, contract.Item)) {
	pos := 0
	walk(p.source, 0, func(item contract.Item) bool {
		if p.included(item.ID) {
			visit(pos, item)
		}
		pos++
		return true
	})
}
