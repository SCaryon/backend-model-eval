package works

import (
	"studio/display"
)

type Page struct {
	Items []display.Card `json:"items"`
	Next  string         `json:"next"`
}

// list includes one more visible record to decide whether to issue a token.
// The cursor points to the last returned item, not the end of a scan window.
func (s *Service) list(q query, p position, current uint64) Page {
	out := Page{Items: []display.Card{}}
	scan := p.Last
	for {
		rows, more := s.db.Scan(q.Creator, p.Snapshot, scan, 8)
		for _, w := range rows {
			scan = w.Key()
			if !display.MayShow(w, q.Viewer) {
				continue
			}
			if p.Snapshot != current {
				latest, ok := s.db.At(q.Creator, w.ID, current)
				if !ok || !display.MayShow(latest, q.Viewer) {
					continue
				}
			}
			if len(out.Items) == q.Limit {
				out.Next = encode(p)
				return out
			}
			out.Items = append(out.Items, display.Project(w))
			p.Last = w.Key()
		}
		if !more {
			return out
		}
	}
}
