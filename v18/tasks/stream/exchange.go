package desk

import (
	"atelier/desk/internal/parcel"
	"cmp"
	"slices"
)

// Pack and ReadPage are the file-picker boundary. The page can travel
// on its own, or as part of a larger offline delivery.
func Pack(page Page) ([]byte, error)     { return parcel.Pack(page) }
func ReadPage(file []byte) (Page, error) { return parcel.Read(file) }

type Difference struct {
	Key    string
	Change string
	From   uint64
	To     uint64
}

type Comparison struct {
	Have     uint64
	Want     uint64
	Missing  int
	Obsolete int
	Wrong    int
	Details  []Difference
}

// Compare checks a terminal's display against the intended selection.
// Versions are reported separately from differences in materialized data.
func Compare(have, want Sheet) (Comparison, error) {
	if !have.View.Valid() || have.View != want.View {
		return Comparison{}, ErrInput
	}
	got := make(map[string]Card)
	for _, c := range have.Cards {
		if _, ok := got[c.Key]; ok {
			return Comparison{}, ErrInput
		}
		got[c.Key] = c
	}
	visited := make(map[string]struct{})
	out := Comparison{Have: have.Rev, Want: want.Rev, Details: []Difference{}}
	for _, w := range want.Cards {
		if _, dup := visited[w.Key]; dup {
			return Comparison{}, ErrInput
		}
		visited[w.Key] = struct{}{}
		h, found := got[w.Key]
		switch {
		case !found:
			out.Missing++
			out.Details = append(out.Details, Difference{Key: w.Key, Change: "missing", To: w.Gen})
		case !h.Equal(w):
			out.Wrong++
			out.Details = append(out.Details, Difference{Key: w.Key, Change: "changed", From: h.Gen, To: w.Gen})
		}
		delete(got, w.Key)
	}
	for _, h := range got {
		out.Obsolete++
		out.Details = append(out.Details, Difference{Key: h.Key, Change: "obsolete", From: h.Gen})
	}
	slices.SortFunc(out.Details, func(a, b Difference) int { return cmp.Compare(a.Key, b.Key) })
	return out, nil
}

// Request returns the next query for an attached viewer. A full refresh
// can start only after an unfinished delivery has been discarded.
func (d *Dock) Request(limit int, full bool) (Query, error) {
	if limit < 1 || limit > 100 {
		return Query{}, ErrInput
	}
	state := d.Inspect()
	view := d.station.View()
	if full && state.Staging {
		return Query{}, ErrOrder
	}
	q := Query{View: view, Limit: limit}
	if state.Staging {
		q.Base = state.Base
		q.Until = state.End
		q.Cursor = state.Cursor
	} else if !full {
		q.Base = state.Rev
	}
	return q, nil
}
