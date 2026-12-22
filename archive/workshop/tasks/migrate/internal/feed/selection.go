// Package feed produces complete and incremental delivery manifests.
package feed

import (
	"atelier/desk/internal/book"
	"atelier/desk/internal/catalog"
	"atelier/desk/internal/contract"
	"cmp"
	"slices"
)

type Range struct {
	View contract.View
	Base uint64
	End  uint64
}

func order(a, b contract.Change) int {
	if n := cmp.Compare(a.At.Rev, b.At.Rev); n != 0 {
		return n
	}
	return cmp.Compare(a.At.Pos, b.At.Pos)
}

func full(b *book.Book, span Range) ([]contract.Change, error) {
	t, err := b.Snap(span.End)
	if err != nil {
		return nil, err
	}
	selected := t.Select(span.View)
	out := make([]contract.Change, 0, len(selected))
	for _, r := range selected {
		out = append(out, r.Change())
	}
	return out, nil
}

// tracker folds a sequence of observations into one operation per key.
type tracker struct {
	view    contract.View
	start   map[string]struct{}
	changed map[string]contract.Change
}

func track(view contract.View, initial []catalog.Record) *tracker {
	t := &tracker{view: view, start: make(map[string]struct{}), changed: make(map[string]contract.Change)}
	for _, r := range initial {
		t.start[r.Card.Key] = struct{}{}
	}
	return t
}

func (t *tracker) observe(r catalog.Record) {
	k := r.Card.Key
	show := !r.Deleted && t.view.Contains(r.Card)
	if show {
		t.changed[k] = r.Change()
		return
	}
	if _, started := t.start[k]; !started {
		delete(t.changed, k)
		return
	}
	if prior, ok := t.changed[k]; ok && prior.Erase {
		return
	}
	t.changed[k] = contract.Change{At: r.At, Erase: true, Card: r.Card.Tombstone()}
}

func (t *tracker) rows() []contract.Change {
	out := make([]contract.Change, 0, len(t.changed))
	for _, c := range t.changed {
		out = append(out, c)
	}
	return out
}

func delta(b *book.Book, span Range) ([]contract.Change, error) {
	t, err := b.Snap(span.Base)
	if err != nil {
		return nil, err
	}
	scan := track(span.View, t.Select(span.View))
	if err := b.Walk(span.Base, span.End, scan.observe); err != nil {
		return nil, err
	}
	return scan.rows(), nil
}

func collect(b *book.Book, span Range) ([]contract.Change, error) {
	var out []contract.Change
	var err error
	if span.Base == 0 {
		out, err = full(b, span)
	} else {
		out, err = delta(b, span)
	}
	if err != nil {
		return nil, err
	}
	slices.SortFunc(out, order)
	return out, nil
}
