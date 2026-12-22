package book

import (
	"atelier/desk/internal/catalog"
	"atelier/desk/internal/contract"
	"encoding/hex"
)

func validMemo(m Memo, rev uint64) bool {
	if !contract.ID(m.Address.Device) || !contract.ID(m.Address.Ticket) {
		return false
	}
	if len(m.Digest) != 64 {
		return false
	}
	if _, err := hex.DecodeString(m.Digest); err != nil {
		return false
	}
	r := m.Receipt
	return r.Rev == rev && r.Added >= 0 && r.Removed >= 0 && r.Changed >= 0 && r.Live >= 0 && r.Added+r.Removed+r.Changed <= 64
}

func validRow(r catalog.Record) bool {
	return r.At.Valid() && r.Card.Valid(r.Deleted) && r.Card.Equal(r.Card.Canonical())
}

func importBase(b *Book, image Image) error {
	marks := make(map[contract.Mark]struct{})
	for _, r := range image.Base {
		if r.At.Rev > image.Floor || !validRow(r) {
			return contract.ErrImage
		}
		if _, ok := marks[r.At]; ok {
			return contract.ErrImage
		}
		if _, ok := b.anchor.Lookup(r.Card.Key); ok {
			return contract.ErrImage
		}
		marks[r.At] = struct{}{}
		b.anchor.Put(r)
		b.current.Put(r)
	}
	if image.Floor > 0 && b.anchor.Count() != image.Directory[image.Floor-1].Receipt.Live {
		return contract.ErrImage
	}
	b.floor = image.Floor
	return nil
}

func loadDirectory(b *Book, image Image) error {
	live := 0
	for i, m := range image.Directory {
		if !validMemo(m, uint64(i)+1) {
			return contract.ErrImage
		}
		if _, ok := b.memos[m.Address]; ok {
			return contract.ErrImage
		}
		live += m.Receipt.Added - m.Receipt.Removed
		if m.Receipt.Live != live {
			return contract.ErrImage
		}
		b.memos[m.Address] = m
	}
	return nil
}

func (b *Book) restore(frame Frame) error {
	if frame.Rev != b.Head()+1 || len(frame.Items) == 0 || len(frame.Items) > 64 {
		return contract.ErrImage
	}
	m, ok := b.memos[frame.Author]
	if !ok || m.Receipt.Rev != frame.Rev {
		return contract.ErrImage
	}
	edits := make([]contract.Edit, 0, len(frame.Items))
	for i, r := range frame.Items {
		if r.At.Rev != frame.Rev || r.At.Pos != i+1 || !validRow(r) {
			return contract.ErrImage
		}
		edits = append(edits, contract.Edit{Erase: r.Deleted, Card: r.Card.Canonical()})
	}
	sig, err := Signature(edits)
	if err != nil || sig != m.Digest {
		return contract.ErrImage
	}
	rebuilt, rc, err := b.stage(Request{Address: m.Address, Edits: edits, Digest: sig})
	if err != nil || rc != m.Receipt {
		return contract.ErrImage
	}
	b.install(rebuilt)
	return nil
}

// Rebuild validates the anchor, cross-checks every retained frame and
// only exposes the new book after the whole image is readable.
func Rebuild(image Image) (*Book, error) {
	if len(image.Directory) < len(image.Frames) || uint64(len(image.Directory)-len(image.Frames)) != image.Floor {
		return nil, contract.ErrImage
	}
	b := Empty()
	if err := loadDirectory(b, image); err != nil {
		return nil, err
	}
	if err := importBase(b, image); err != nil {
		return nil, err
	}
	for _, frame := range image.Frames {
		if err := b.restore(frame); err != nil {
			return nil, err
		}
	}
	b.indexClosed()
	return b, nil
}
