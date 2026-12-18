package main

import (
	"atelier/desk"
	"fmt"
)

func createRoom(s *session) (any, error) {
	db := desk.New()
	if err := s.store(db, false); err != nil {
		return nil, err
	}
	return db.Status(s.room)
}

func post(s *session) (any, error) {
	var batch desk.Batch
	if err := readInput(s.input, &batch); err != nil {
		return nil, err
	}
	if batch.Room != s.room {
		return nil, fmt.Errorf("batch room %q differs from -room", batch.Room)
	}
	db, err := s.database()
	if err != nil {
		return nil, err
	}
	rc, err := db.Post(batch)
	if err != nil {
		return nil, err
	}
	if err := s.store(db, true); err != nil {
		return nil, err
	}
	return rc, nil
}

func status(s *session) (any, error) {
	db, err := s.database()
	if err != nil {
		return nil, err
	}
	return db.Status(s.room)
}

func preview(s *session) (any, error) {
	db, err := s.database()
	if err != nil {
		return nil, err
	}
	return db.Preview(s.view(), s.rev)
}

func trim(s *session) (any, error) {
	db, err := s.database()
	if err != nil {
		return nil, err
	}
	if err := db.Trim(s.room, s.rev); err != nil {
		return nil, err
	}
	if err := s.store(db, true); err != nil {
		return nil, err
	}
	return db.Status(s.room)
}

func compare(s *session) (any, error) {
	db, err := s.database()
	if err != nil {
		return nil, err
	}
	dock, err := s.checkpoint()
	if err != nil {
		return nil, err
	}
	got := dock.Display()
	want, err := db.Preview(got.View, s.rev)
	if err != nil {
		return nil, err
	}
	return desk.Compare(got, want)
}
