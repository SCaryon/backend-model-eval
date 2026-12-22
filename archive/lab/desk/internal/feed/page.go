package feed

import (
	"atelier/desk/internal/book"
	"atelier/desk/internal/contract"
	"sort"
)

func (pos resume) start(changes []contract.Change) (int, error) {
	if pos.legacy {
		if pos.offset >= len(changes) {
			return 0, contract.ErrCursor
		}
		return pos.offset, nil
	}
	if pos.after == (contract.Mark{}) {
		return 0, nil
	}
	ix := sort.Search(len(changes), func(i int) bool {
		return changes[i].At.Rev > pos.after.Rev
	})
	if ix == 0 || changes[ix-1].At.Rev != pos.after.Rev {
		return 0, contract.ErrCursor
	}
	return ix, nil
}

func (pos resume) page(q contract.Query, changes []contract.Change) (contract.Page, error) {
	start, err := pos.start(changes)
	if err != nil {
		return contract.Page{}, err
	}
	stop := min(len(changes), start+q.Limit)
	p := contract.Page{
		View:      pos.span.View,
		Base:      pos.span.Base,
		End:       pos.span.End,
		Start:     q.Cursor,
		Remaining: len(changes) - stop,
		Rows:      changes[start:stop:stop],
	}
	if stop < len(changes) {
		p.Next = encode(pos.span, changes[stop-1].At)
	}
	return p, nil
}

func Build(b *book.Book, q contract.Query) (contract.Page, error) {
	pos, err := resolve(q, b.Head())
	if err != nil {
		return contract.Page{}, err
	}
	if pos.legacy && q.Until == 0 {
		pos.span.End = b.Head()
	}
	changes, err := collect(b, pos.span)
	if err != nil {
		return contract.Page{}, err
	}
	return pos.page(q, changes)
}
