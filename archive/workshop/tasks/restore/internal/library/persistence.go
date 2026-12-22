package library

import (
	"atelier/desk/internal/bundle"
	"atelier/desk/internal/contract"
)

// Save returns an independent byte slice for one room. Frames, cards
// and identifiers referenced by Dump cannot change after publication.
func (s *Store) Save(name string) ([]byte, error) {
	r, err := s.lookup(name, false)
	if err != nil {
		return nil, err
	}
	r.RLock()
	img := r.journal.Dump()
	r.RUnlock()
	return bundle.PackRoom(name, img)
}

func Open(blob []byte) (*Store, error) {
	return Load("", blob)
}

func Load(expected string, blob []byte) (*Store, error) {
	name, b, err := bundle.UnpackRoom(blob)
	if err != nil {
		return nil, err
	}
	if expected != "" && expected != name {
		return nil, contract.ErrImage
	}
	s := New()
	s.rooms[name] = &room{journal: b}
	return s, nil
}
