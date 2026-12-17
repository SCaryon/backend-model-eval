package terminal

import (
	"atelier/desk/internal/bundle"
	"atelier/desk/internal/contract"
	"cmp"
	"slices"
)

type savedState struct {
	View         contract.View
	Watermark    uint64
	Display      []contract.Card
	Transit      []contract.Page
	Acknowledged *contract.Page
}

func (s *Station) export() savedState {
	s.mu.RLock()
	defer s.mu.RUnlock()
	dst := savedState{View: s.view, Watermark: s.rev}
	for _, c := range s.visible {
		dst.Display = append(dst.Display, c)
	}
	if s.pending != nil {
		dst.Transit = s.pending.snapshot()
	} else if s.last != nil {
		dst.Acknowledged = s.last
	}
	return dst
}

func (s *Station) Pause() ([]byte, error) {
	state := s.export()
	slices.SortFunc(state.Display, func(a, b contract.Card) int { return cmp.Compare(a.Key, b.Key) })
	return bundle.Seal(bundle.Viewer, state)
}

func (s *Station) importCards(cards []contract.Card) error {
	if s.rev == 0 && len(cards) > 0 {
		return contract.ErrImage
	}
	for _, c := range cards {
		if !c.Valid(false) || !s.view.Contains(c) || !c.Equal(c.Canonical()) {
			return contract.ErrImage
		}
		if _, ok := s.visible[c.Key]; ok {
			return contract.ErrImage
		}
		s.visible[c.Key] = c
	}
	return nil
}

func (s *Station) restorePages(pages []contract.Page) error {
	for i, p := range pages {
		if p.Next == "" {
			return contract.ErrImage
		}
		if err := s.take(p); err != nil {
			return contract.ErrImage
		}
		if s.pending == nil || len(s.pending.pages) != i+1 {
			return contract.ErrImage
		}
	}
	return nil
}

func (s *Station) restoreLast(last *contract.Page) error {
	if last == nil {
		return nil
	}
	if s.pending != nil || last.View != s.view || last.End != s.rev || last.Next != "" || checkBody(*last) != nil {
		return contract.ErrImage
	}
	prev := contract.Mark{}
	for _, row := range last.Rows {
		if !checkRow(s.view, row) || !prev.Less(row.At) || row.At.Rev <= last.Base || row.At.Rev > last.End {
			return contract.ErrImage
		}
		c, exists := s.visible[row.Card.Key]
		if row.Erase == exists {
			return contract.ErrImage
		}
		if exists && !c.Equal(row.Card) {
			return contract.ErrImage
		}
		prev = row.At
	}
	s.last = last
	return nil
}

func Open(blob []byte) (*Station, error) {
	var src savedState
	if err := bundle.Unseal(blob, bundle.Viewer, &src); err != nil {
		return nil, err
	}
	s, err := New(src.View)
	if err != nil {
		return nil, contract.ErrImage
	}
	s.rev = src.Watermark
	if err := s.importCards(src.Display); err != nil {
		return nil, err
	}
	if err := s.restorePages(src.Transit); err != nil {
		return nil, err
	}
	if err := s.restoreLast(src.Acknowledged); err != nil {
		return nil, err
	}
	return s, nil
}
