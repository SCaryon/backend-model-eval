package stream

import (
	"atelier/desk/internal/contract"
	"io"
)

type Handoff struct {
	At      int64
	Query   contract.Query
	Problem string
}

// Read accepts an offline tape. The old importer only advanced to EOF.
func Read(r io.Reader, emit func(Handoff) error) error {
	_, err := io.Copy(io.Discard, r)
	return err
}
