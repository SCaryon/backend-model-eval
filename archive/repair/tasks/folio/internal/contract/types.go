// Package contract is the wire format shared by the editor and the reader.
package contract

import "errors"

type Scope string

const (
	Everyone Scope = "everyone"
	Circle   Scope = "circle"
	Owner    Scope = "owner"
	Removed  Scope = "removed"
)

type Item struct {
	ID    string
	Title string
	Rank  int
	Scope Scope
}

type Membership struct {
	User   string
	Joined bool
}

type Batch struct {
	Scope       Scope
	Items       []Item
	Memberships []Membership
}

type Request struct {
	Album  string
	Viewer string
	After  string
	Limit  int
}

type Card struct {
	ID    string
	Title string
	Rank  int
}

type Result struct {
	Items    []Card
	Count    int
	Next     string
	Revision int
}

var (
	ErrInput   = errors.New("invalid edit or album")
	ErrMissing = errors.New("unknown album")
	ErrLimit   = errors.New("invalid page size")
	ErrLink    = errors.New("invalid bookmark")
)
