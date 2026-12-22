package book

import (
	"atelier/desk/internal/catalog"
	"atelier/desk/internal/contract"
	"cmp"
	"slices"
)

// The frame and all its records become immutable on installation.
type Frame struct {
	Rev    uint64
	Author Address
	Items  []catalog.Record
}

type Image struct {
	Floor     uint64
	Base      []catalog.Record
	Frames    []Frame
	Directory []Memo
}

type Book struct {
	floor   uint64
	anchor  *catalog.Table
	current *catalog.Table
	log     []Frame
	memos   map[Address]Memo
	closed  map[string]Memo
}

func Empty() *Book {
	return &Book{current: catalog.New(), anchor: catalog.New(), memos: make(map[Address]Memo)}
}

func (b *Book) Head() uint64 { return b.floor + uint64(len(b.log)) }

func (b *Book) Status() contract.Info {
	return contract.Info{Head: b.Head(), Floor: b.floor, Live: b.current.Count(), Keys: b.current.Size(), Albums: b.current.Albums(), Receipts: len(b.memos), Retained: len(b.log)}
}

// Snap reconstructs a complete revision, using both inclusive endpoints
// directly without copying the working indexes.
func (b *Book) Snap(rev uint64) (*catalog.Table, error) {
	if rev < b.floor || rev > b.Head() {
		return nil, contract.ErrGap
	}
	if rev == b.Head() {
		return b.current, nil
	}
	if rev == b.floor {
		return b.anchor, nil
	}
	t := catalog.Read(b.anchor.Entries())
	for _, frame := range b.log[:rev-b.floor] {
		for _, row := range frame.Items {
			t.Put(row)
		}
	}
	return t, nil
}

func (b *Book) Walk(base, end uint64, visit func(catalog.Record)) error {
	if base < b.floor || end > b.Head() || end < base {
		return contract.ErrGap
	}
	for _, frame := range b.log[base-b.floor : end-b.floor] {
		for _, r := range frame.Items {
			visit(r)
		}
	}
	return nil
}

// Build the read-mostly lookup for receipts at or before the checkpoint.
func (b *Book) indexClosed() {
	b.closed = make(map[string]Memo)
	for _, m := range b.Dump().Directory {
		if m.Receipt.Rev > b.floor {
			break
		}
		b.closed[m.Address.Device+"/"+m.Address.Ticket] = m
	}
}

// Cut runs while posting is suspended. Revisions are never renumbered.
func (b *Book) Cut(through uint64) error {
	if through == b.floor {
		return nil
	}
	base, err := b.Snap(through)
	if err != nil {
		return err
	}
	retained := slices.Clone(b.log[through-b.floor:])
	b.anchor = catalog.Read(base.Entries())
	b.floor = through
	b.log = retained
	b.indexClosed()
	return nil
}

// Dump builds a deterministic directory. There is a receipt for every
// accepted ticket, including revisions no longer present in the log.
func (b *Book) Dump() Image {
	directory := make([]Memo, 0, len(b.memos))
	for _, m := range b.memos {
		directory = append(directory, m)
	}
	slices.SortFunc(directory, func(a, b Memo) int { return cmp.Compare(a.Receipt.Rev, b.Receipt.Rev) })
	return Image{Floor: b.floor, Base: b.anchor.Entries(), Frames: slices.Clone(b.log), Directory: directory}
}
