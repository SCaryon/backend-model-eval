// Package folio publishes versioned albums and serves old and new readers.
package folio

import (
	"atelier/folio/internal/contract"
	"atelier/folio/internal/journal"
	"atelier/folio/internal/link"
	"atelier/folio/internal/reader"
)

type (
	Scope      = contract.Scope
	Item       = contract.Item
	Batch      = contract.Batch
	Membership = contract.Membership
	Request    = contract.Request
	Result     = contract.Result
	Card       = contract.Card
)

const (
	Everyone = contract.Everyone
	Circle   = contract.Circle
	Owner    = contract.Owner
	Removed  = contract.Removed
)

var (
	ErrInput   = contract.ErrInput
	ErrMissing = contract.ErrMissing
	ErrLimit   = contract.ErrLimit
	ErrLink    = contract.ErrLink
)

// Library is shared by editors and independent reading processes.
type Library struct{ db *journal.DB }

// ArchiveReads reports the number of historical body fetches by this library.
func (l *Library) ArchiveReads() uint64 { return l.db.ArchiveReads() }

type Reader struct{ svc *reader.Service }

func New() *Library                                         { return &Library{journal.New()} }
func (l *Library) Apply(album string, b Batch) (int, error) { return l.db.Apply(album, b) }
func (l *Library) Open() *Reader                            { return &Reader{reader.New(l.db)} }

// Legacy simulates a share link from the old web client.
// Index counts raw sorted rows, including hidden ones.
func (l *Library) Legacy(album, viewer string, revision, index int) (string, error) {
	v, ok := l.db.Read(album)
	if !ok {
		return "", ErrMissing
	}
	s, ok := v.At(revision)
	if !ok || index < 0 || index > s.Len() {
		return "", ErrLink
	}
	return link.Legacy(album, viewer, revision, index), nil
}

func (r *Reader) Browse(q Request) (Result, error) { return r.svc.Browse(q) }
func (r *Reader) Export(q Request) (Result, error) { return r.svc.Export(q) }
