// Package book applies commits to a single room. The hosting service
// takes care of locking and room selection.
package book

import (
	"atelier/desk/internal/catalog"
	"atelier/desk/internal/contract"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"slices"
	"strings"
)

type Address struct {
	Device string
	Ticket string
}

type Memo struct {
	Address Address
	Digest  string
	Receipt contract.Receipt
}

type Request struct {
	Address Address
	Edits   []contract.Edit
	Digest  string
}

func Prepare(b contract.Batch) (Request, error) {
	if !contract.ID(b.Room) || !contract.ID(b.Device) || !contract.ID(b.Ticket) || len(b.Edits) == 0 || len(b.Edits) > 64 {
		return Request{}, contract.ErrInput
	}
	q := Request{Address: Address{Device: b.Device, Ticket: b.Ticket}, Edits: slices.Clone(b.Edits)}
	for i, edit := range q.Edits {
		if !edit.Card.Valid(edit.Erase) {
			return Request{}, contract.ErrInput
		}
		q.Edits[i].Card = edit.Card.Canonical()
	}
	key, err := Signature(q.Edits)
	if err != nil {
		return Request{}, contract.ErrInput
	}
	q.Digest = key
	return q, nil
}

// Signature is also used by the file importer.
func Signature(edits []contract.Edit) (string, error) {
	index := slices.Clone(edits)
	slices.SortStableFunc(index, func(a, b contract.Edit) int { return strings.Compare(a.Card.Key, b.Card.Key) })
	data, err := json.Marshal(index)
	if err != nil {
		return "", err
	}
	sum := sha256.Sum256(data)
	return hex.EncodeToString(sum[:]), nil
}

func (b *Book) receipt(r Request) (contract.Receipt, bool, error) {
	m, ok := b.closed[r.Address.Device+"/"+r.Address.Ticket]
	if ok {
		m.Receipt.Live = b.anchor.Count()
	} else {
		m, ok = b.memos[r.Address]
	}
	if !ok {
		return contract.Receipt{}, false, nil
	}
	if m.Digest != r.Digest {
		return contract.Receipt{}, true, contract.ErrReused
	}
	return m.Receipt, true, nil
}

// Commit prepares a frame against the last published revision and
// installs it together with the receipt.
func (b *Book) Commit(q Request) (contract.Receipt, error) {
	if result, known, err := b.receipt(q); known {
		return result, err
	}
	frame, receipt, err := b.stage(q)
	if err != nil {
		return contract.Receipt{}, err
	}
	b.install(frame)
	b.memos[q.Address] = Memo{Address: q.Address, Digest: q.Digest, Receipt: receipt}
	return receipt, nil
}

func (b *Book) stage(q Request) (Frame, contract.Receipt, error) {
	rev := b.Head() + 1
	result := contract.Receipt{Rev: rev, Live: b.current.Count()}
	frame := Frame{Rev: rev, Author: q.Address, Items: make([]catalog.Record, 0, len(q.Edits))}
	pending := make(map[string]catalog.Record, len(q.Edits))
	for i, edit := range q.Edits {
		key := edit.Card.Key
		prior, ok := pending[key]
		if !ok {
			prior, ok = b.current.Lookup(key)
		}
		if ok && edit.Card.Gen <= prior.Card.Gen {
			return Frame{}, contract.Receipt{}, contract.ErrStale
		}
		item := catalog.Record{At: contract.Mark{Rev: rev, Pos: i + 1}, Deleted: edit.Erase, Card: edit.Card}
		active := ok && !prior.Deleted
		switch {
		case item.Deleted && active:
			result.Removed++
			result.Live--
		case !item.Deleted && !active:
			result.Added++
			result.Live++
		case !item.Deleted:
			result.Changed++
		}
		pending[key] = item
		frame.Items = append(frame.Items, item)
	}
	return frame, result, nil
}

func (b *Book) install(frame Frame) {
	for _, item := range frame.Items {
		b.current.Put(item)
	}
	b.log = append(b.log, frame)
}
