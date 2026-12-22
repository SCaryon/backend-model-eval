package contract

import (
	"slices"
	"strings"
	"unicode/utf8"
)

// IDs are opaque. Spaces inside IDs and path punctuation occur in
// archived projects. Outer whitespace is reserved by the form editor.
func ID(s string) bool {
	return len(s) > 0 && len(s) <= 96 && utf8.ValidString(s) &&
		strings.TrimSpace(s) == s && !strings.ContainsAny(s, "\n\r\x00")
}

func Optional(s string) bool { return s == "" || ID(s) }

func (v View) Valid() bool {
	return ID(v.Room) && Optional(v.Album) && Optional(v.Label)
}

func (v View) Contains(c Card) bool {
	if c.Album == "" || v.Album != "" && v.Album != c.Album {
		return false
	}
	return v.Label == "" || slices.Contains(c.Labels, v.Label)
}

func (c Card) Clone() Card {
	c.Labels = slices.Clone(c.Labels)
	return c
}

func (c Card) Equal(other Card) bool {
	return c.Key == other.Key && c.Gen == other.Gen && c.Album == other.Album &&
		c.Rank == other.Rank && c.Title == other.Title && slices.Equal(c.Labels, other.Labels)
}

func (c Card) Valid(erase bool) bool {
	if !ID(c.Key) || c.Gen == 0 {
		return false
	}
	if erase {
		return c.Album == "" && c.Rank == 0 && c.Title == "" && len(c.Labels) == 0
	}
	if !ID(c.Album) || c.Rank < -100000 || c.Rank > 100000 || !utf8.ValidString(c.Title) || len(c.Title) > 320 || len(c.Labels) > 24 {
		return false
	}
	for _, s := range c.Labels {
		if !ID(s) {
			return false
		}
	}
	return true
}

func (c Card) Canonical() Card {
	if len(c.Labels) == 0 {
		c.Labels = nil
		return c
	}
	c = c.Clone()
	slices.Sort(c.Labels)
	c.Labels = slices.Compact(c.Labels)
	return c
}

func (c Card) Tombstone() Card { return Card{Key: c.Key, Gen: c.Gen} }

func (m Mark) Less(other Mark) bool {
	if m.Rev != other.Rev {
		return m.Rev < other.Rev
	}
	return m.Pos < other.Pos
}

func (m Mark) Valid() bool { return m.Rev > 0 && m.Pos > 0 && m.Pos <= 64 }

func (c Change) Clone() Change {
	c.Card = c.Card.Clone()
	return c
}

func (p Page) Clone() Page {
	p.Rows = slices.Clone(p.Rows)
	for i := range p.Rows {
		p.Rows[i] = p.Rows[i].Clone()
	}
	return p
}

func (p Page) Same(q Page) bool {
	if p.View != q.View || p.Base != q.Base || p.End != q.End || p.Start != q.Start || p.Next != q.Next || p.Remaining != q.Remaining || len(p.Rows) != len(q.Rows) {
		return false
	}
	for i, x := range p.Rows {
		y := q.Rows[i]
		if x.At != y.At || x.Erase != y.Erase || !x.Card.Equal(y.Card) {
			return false
		}
	}
	return true
}
