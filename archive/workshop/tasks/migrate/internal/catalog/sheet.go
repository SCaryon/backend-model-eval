package catalog

import (
	"atelier/desk/internal/contract"
	"cmp"
	"slices"
)

func ByLayout(a, b contract.Card) int {
	if n := cmp.Compare(a.Album, b.Album); n != 0 {
		return n
	}
	if n := cmp.Compare(a.Rank, b.Rank); n != 0 {
		return n
	}
	return cmp.Compare(a.Key, b.Key)
}

func Arrange(view contract.View, rev uint64, cards []contract.Card) contract.Sheet {
	display := contract.Sheet{View: view, Rev: rev, Cards: make([]contract.Card, 0, len(cards)), Sections: []contract.Section{}}
	for _, c := range cards {
		if view.Contains(c) {
			display.Cards = append(display.Cards, c.Clone())
		}
	}
	slices.SortFunc(display.Cards, ByLayout)
	for _, c := range display.Cards {
		i := len(display.Sections) - 1
		if i < 0 || display.Sections[i].Album != c.Album {
			display.Sections = append(display.Sections, contract.Section{Album: c.Album, First: c.Key})
			i++
		}
		display.Sections[i].Count++
	}
	return display
}

func (t *Table) Sheet(v contract.View, rev uint64) contract.Sheet {
	rows := t.Select(v)
	cards := make([]contract.Card, 0, len(rows))
	for _, r := range rows {
		cards = append(cards, r.Card)
	}
	return Arrange(v, rev, cards)
}
