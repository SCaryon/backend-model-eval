package bundle

import (
	"atelier/desk/internal/book"
	"atelier/desk/internal/catalog"
	"atelier/desk/internal/contract"
)

type record struct {
	Key        int    `json:"k"`
	Generation uint64 `json:"g"`
	Album      int    `json:"a,omitempty"`
	Rank       int    `json:"r,omitempty"`
	Title      string `json:"t,omitempty"`
	Labels     []int  `json:"l,omitempty"`
}

type baseItem struct {
	At   contract.Mark `json:"at"`
	Item record        `json:"value"`
}

// The receipt directory determines the frame number and device.
// Storing these values once avoids duplicate strings for every edit.
type operation struct {
	Identity pair   `json:"i"`
	Digest   string `json:"d"`
	Add      int    `json:"a,omitempty"`
	Update   int    `json:"u,omitempty"`
	Erase    int    `json:"e,omitempty"`
	Size     int    `json:"s,omitempty"`
}

func (p *pool) pack(r catalog.Record) record {
	c := r.Card
	return record{Key: p.intern(c.Key), Generation: c.Gen, Album: p.intern(c.Album), Rank: c.Rank, Title: c.Title, Labels: p.packList(c.Labels)}
}

func (p *pool) encodeMemo(m book.Memo) operation {
	r := m.Receipt
	return operation{
		Identity: p.device(m.Address), Digest: m.Digest,
		Add: r.Added, Update: r.Changed, Erase: r.Removed, Size: r.Live,
	}
}

func (v index) unpack(x record, at contract.Mark) (catalog.Record, error) {
	key, err := v.name(x.Key)
	if err != nil {
		return catalog.Record{}, err
	}
	c := contract.Card{Key: key, Gen: x.Generation, Rank: x.Rank, Title: x.Title}
	if x.Album != 0 {
		c.Album, err = v.name(x.Album)
		if err != nil {
			return catalog.Record{}, err
		}
	}
	c.Labels, err = v.unpackList(x.Labels)
	if err != nil {
		return catalog.Record{}, err
	}
	return catalog.Record{At: at, Deleted: x.Album == 0, Card: c}, nil
}

func (v index) memo(op operation, rev uint64) (book.Memo, error) {
	who, err := v.address(op.Identity)
	if err != nil {
		return book.Memo{}, err
	}
	receipt := contract.Receipt{Rev: rev, Added: op.Add, Changed: op.Update, Removed: op.Erase, Live: op.Size}
	return book.Memo{Address: who, Digest: op.Digest, Receipt: receipt}, nil
}

func (v index) frame(entries []record, m book.Memo) (book.Frame, error) {
	rev := m.Receipt.Rev
	items := make([]catalog.Record, 0, len(entries))
	for pos, entry := range entries {
		r, err := v.unpack(entry, contract.Mark{Rev: rev, Pos: pos + 1})
		if err != nil {
			return book.Frame{}, err
		}
		items = append(items, r)
	}
	return book.Frame{Rev: rev, Author: m.Address, Items: items}, nil
}
