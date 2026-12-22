package main

import (
	"atelier/desk"
	"fmt"
)

// Rehearsal replays a prepared transfer against a copy of the receiving
// device and checks the final display against the publisher's preview.
type rehearsal struct {
	View       desk.View
	Before     desk.Progress
	After      desk.Progress
	Parts      []partReport
	Difference *desk.Comparison
}

func (r *rehearsal) verify(db *desk.Desk, dock *desk.Dock) error {
	r.After = dock.Inspect()
	if r.After.Staging {
		return nil
	}
	display := dock.Display()
	want, err := db.Preview(r.View, display.Rev)
	if err != nil {
		return err
	}
	delta, err := desk.Compare(display, want)
	if err != nil {
		return err
	}
	r.Difference = &delta
	return nil
}

func audit(s *session) (any, error) {
	db, err := s.database()
	if err != nil {
		return nil, err
	}
	viewer, err := s.checkpoint()
	if err != nil {
		return nil, err
	}
	q, err := viewer.Request(s.limit, s.full)
	if err != nil {
		return nil, err
	}
	r := rehearsal{View: q.View, Before: viewer.Inspect()}
	_, blob, err := db.Dispatch(q, s.pages)
	if err != nil {
		return nil, err
	}
	_, parts, err := desk.Unpack(blob)
	if err != nil {
		return nil, err
	}
	for i, p := range parts {
		r.Parts = append(r.Parts, describe(i, p))
		if err := viewer.Take(p); err != nil {
			return nil, fmt.Errorf("part %d: %w", i+1, err)
		}
	}
	if err := r.verify(db, viewer); err != nil {
		return nil, err
	}
	return r, nil
}
