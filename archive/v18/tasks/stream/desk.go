// Package desk provides the local exchange database used by the curation
// console and the receiving end embedded in the offline viewer.
package desk

import (
	"atelier/desk/internal/contract"
	"atelier/desk/internal/library"
	"atelier/desk/internal/terminal"
)

type (
	Card     = contract.Card
	Edit     = contract.Edit
	Batch    = contract.Batch
	Receipt  = contract.Receipt
	Mark     = contract.Mark
	View     = contract.View
	Query    = contract.Query
	Change   = contract.Change
	Page     = contract.Page
	Info     = contract.Info
	Sheet    = contract.Sheet
	Section  = contract.Section
	Progress = contract.Progress
)

var (
	ErrInput  = contract.ErrInput
	ErrReused = contract.ErrReused
	ErrStale  = contract.ErrStale
	ErrGap    = contract.ErrGap
	ErrCursor = contract.ErrCursor
	ErrImage  = contract.ErrImage
	ErrOrder  = contract.ErrOrder
)

type Desk struct{ store *library.Store }

// New creates an empty database. Rooms are allocated on first commit.
func New() *Desk { return &Desk{library.New()} }

// Load checks the room before replacing a workspace on disk.
func Load(room string, blob []byte) (*Desk, error) {
	if !contract.ID(room) {
		return nil, ErrInput
	}
	s, err := library.Load(room, blob)
	if err != nil {
		return nil, err
	}
	return &Desk{s}, nil
}

// Open loads a single room into a new database.
func Open(blob []byte) (*Desk, error) {
	store, err := library.Open(blob)
	if err != nil {
		return nil, err
	}
	return &Desk{store}, nil
}

func (d *Desk) Post(batch Batch) (Receipt, error)         { return d.store.Post(batch) }
func (d *Desk) Status(room string) (Info, error)          { return d.store.Status(room) }
func (d *Desk) Pull(q Query) (Page, error)                { return d.store.Pull(q) }
func (d *Desk) Trim(room string, through uint64) error    { return d.store.Trim(room, through) }
func (d *Desk) Save(room string) ([]byte, error)          { return d.store.Save(room) }
func (d *Desk) Preview(v View, rev uint64) (Sheet, error) { return d.store.Preview(v, rev) }

type Dock struct{ station *terminal.Station }

// Connect binds a new viewer to one delivery selection.
func Connect(view View) (*Dock, error) {
	station, err := terminal.New(view)
	if err != nil {
		return nil, err
	}
	return &Dock{station}, nil
}

func Resume(blob []byte) (*Dock, error) {
	station, err := terminal.Open(blob)
	if err != nil {
		return nil, err
	}
	return &Dock{station}, nil
}

func (d *Dock) Take(p Page) error      { return d.station.Take(p) }
func (d *Dock) Inspect() Progress      { return d.station.Inspect() }
func (d *Dock) Display() Sheet         { return d.station.Display() }
func (d *Dock) Pause() ([]byte, error) { return d.station.Pause() }
func (d *Dock) Discard()               { d.station.Discard() }
