package main

import "atelier/desk"

func attach(s *session) (any, error) {
	d, err := desk.Connect(s.view())
	if err != nil {
		return nil, err
	}
	return s.persist(d, false)
}

func state(s *session) (any, error) {
	viewer, err := s.checkpoint()
	if err != nil {
		return nil, err
	}
	return struct {
		Selection desk.View
		Transfer  desk.Progress
	}{viewer.Display().View, viewer.Inspect()}, nil
}

func display(s *session) (any, error) {
	viewer, err := s.checkpoint()
	if err != nil {
		return nil, err
	}
	return viewer.Display(), nil
}

func request(s *session) (any, error) {
	viewer, err := s.checkpoint()
	if err != nil {
		return nil, err
	}
	return viewer.Request(s.limit, s.full)
}

func discard(s *session) (any, error) {
	viewer, err := s.checkpoint()
	if err != nil {
		return nil, err
	}
	viewer.Discard()
	return s.persist(viewer, true)
}
