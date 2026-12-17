package bundle

import (
	"atelier/desk/internal/book"
	"atelier/desk/internal/contract"
)

// Position 0 is reserved for an absent identifier. The pool is shared
// across requests, the base snapshot and all later revisions.
type pool struct {
	ids   map[string]int
	names []string
}

func newPool() *pool {
	return &pool{ids: map[string]int{"": 0}, names: []string{""}}
}

func (p *pool) intern(s string) int {
	if n, found := p.ids[s]; found {
		return n
	}
	n := len(p.names)
	p.ids[s] = n
	p.names = append(p.names, s)
	return n
}

func (p *pool) packList(labels []string) []int {
	if len(labels) == 0 {
		return nil
	}
	dst := make([]int, len(labels))
	for i, s := range labels {
		dst[i] = p.intern(s)
	}
	return dst
}

type pair struct {
	Source int `json:"s"`
	Number int `json:"n"`
}

func (p *pool) device(a book.Address) pair {
	return pair{Source: p.intern(a.Device), Number: p.intern(a.Ticket)}
}

type index []string

func (v index) validate() error {
	if len(v) == 0 || v[0] != "" {
		return contract.ErrImage
	}
	seen := make(map[string]bool, len(v))
	for _, name := range v[1:] {
		if !contract.ID(name) || seen[name] {
			return contract.ErrImage
		}
		seen[name] = true
	}
	return nil
}

func (v index) name(n int) (string, error) {
	if n < 1 || n >= len(v) {
		return "", contract.ErrImage
	}
	return v[n], nil
}

func (v index) unpackList(ids []int) ([]string, error) {
	if len(ids) == 0 {
		return nil, nil
	}
	labels := make([]string, 0, len(ids))
	for _, n := range ids {
		s, err := v.name(n)
		if err != nil {
			return nil, err
		}
		labels = append(labels, s)
	}
	return labels, nil
}

func (v index) address(p pair) (book.Address, error) {
	d, err := v.name(p.Source)
	if err != nil {
		return book.Address{}, err
	}
	t, err := v.name(p.Number)
	if err != nil {
		return book.Address{}, err
	}
	return book.Address{Device: d, Ticket: t}, nil
}
