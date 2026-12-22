package main

import (
	"atelier/desk"
	"errors"
	"fmt"
	"os"
)

func send(s *session) (any, error) {
	var query desk.Query
	if err := readInput(s.input, &query); err != nil {
		return nil, err
	}
	if query.View.Room != s.room {
		return nil, errors.New("request is for another room")
	}
	db, err := s.database()
	if err != nil {
		return nil, err
	}
	summary, data, err := db.Dispatch(query, s.pages)
	if err != nil {
		return nil, err
	}
	if err := install(s.file, data, false); err != nil {
		return nil, err
	}
	return summary, nil
}

type partReport struct {
	Number    int
	Rows      int
	Erased    int
	Albums    int
	First     desk.Mark
	Last      desk.Mark
	Remaining int
}

func describe(index int, p desk.Page) partReport {
	r := partReport{Number: index + 1, Rows: len(p.Rows), Remaining: p.Remaining}
	if r.Rows == 0 {
		return r
	}
	r.First = p.Rows[0].At
	r.Last = p.Rows[len(p.Rows)-1].At
	areas := map[string]bool{}
	for _, c := range p.Rows {
		if c.Erase {
			r.Erased++
			continue
		}
		areas[c.Card.Album] = true
	}
	r.Albums = len(areas)
	return r
}

func inspect(s *session) (any, error) {
	data, err := os.ReadFile(s.file)
	if err != nil {
		return nil, err
	}
	m, pages, err := desk.Unpack(data)
	if err != nil {
		return nil, err
	}
	out := struct {
		Delivery desk.Delivery
		Parts    []partReport
	}{Delivery: m}
	for i, p := range pages {
		out.Parts = append(out.Parts, describe(i, p))
	}
	return out, nil
}

func take(s *session) (any, error) {
	blob, err := os.ReadFile(s.dock)
	if err != nil {
		return nil, err
	}
	data, err := os.ReadFile(s.file)
	if err != nil {
		return nil, err
	}
	viewer, err := desk.Receive(blob, data)
	if err != nil {
		return nil, fmt.Errorf("delivery not applied: %w", err)
	}
	return s.persist(viewer, true)
}

// syncLocal executes a single trip. It preserves the old checkpoint
// until every page has been read and staged or committed.
func syncLocal(s *session) (any, error) {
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
	batch, raw, err := db.Dispatch(q, s.pages)
	if err != nil {
		return nil, err
	}
	checkpoint, err := viewer.Pause()
	if err != nil {
		return nil, err
	}
	next, err := desk.Receive(checkpoint, raw)
	if err != nil {
		return nil, err
	}
	progress, err := s.persist(next, true)
	if err != nil {
		return nil, err
	}
	return struct {
		Transfer desk.Delivery
		Viewer   desk.Progress
	}{batch, progress}, nil
}
