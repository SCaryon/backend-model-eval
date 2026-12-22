// Package contract is shared by the ingest service, exchange format and viewer.
package contract

import "errors"

var (
	ErrInput  = errors.New("invalid request")
	ErrReused = errors.New("ticket reused with other edits")
	ErrStale  = errors.New("generation is not newer")
	ErrGap    = errors.New("unavailable revision")
	ErrCursor = errors.New("wrong continuation")
	ErrImage  = errors.New("cannot load image")
	ErrOrder  = errors.New("unexpected page")
)

// Card carries the published rendition. A generation belongs to a key
// within a room and survives moves between albums.
type Card struct {
	Key    string
	Gen    uint64
	Album  string
	Rank   int
	Title  string
	Labels []string
}

// An erasure carries just the key and its new generation.
type Edit struct {
	Erase bool
	Card  Card
}

type Batch struct {
	Room   string
	Device string
	Ticket string
	Edits  []Edit
}

type Receipt struct {
	Rev     uint64
	Added   int
	Changed int
	Removed int
	Live    int
}

// A Mark includes the one-based position inside an atomic commit.
type Mark struct {
	Rev uint64
	Pos int
}

type View struct {
	Room  string
	Album string
	Label string
}

type Query struct {
	View   View
	Base   uint64
	Until  uint64
	Limit  int
	Cursor string
}

type Change struct {
	At    Mark
	Erase bool
	Card  Card
}

// Each page carries the input cursor as well as the next cursor so
// it can travel separately from the terminal that requested it.
type Page struct {
	View      View
	Base      uint64
	End       uint64
	Start     string
	Next      string
	Remaining int
	Rows      []Change
}

type Info struct {
	Head     uint64
	Floor    uint64
	Live     int
	Keys     int
	Albums   int
	Receipts int
	Retained int
}

type Section struct {
	Album string
	First string
	Count int
}

// Sheet is the materialized display, in reading order.
type Sheet struct {
	View     View
	Rev      uint64
	Cards    []Card
	Sections []Section
}

type Progress struct {
	Rev       uint64
	Staging   bool
	Base      uint64
	End       uint64
	Cursor    string
	Received  int
	Remaining int
}
