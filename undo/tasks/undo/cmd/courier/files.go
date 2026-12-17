package main

import (
	"atelier/desk"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
)

func readInput(r io.Reader, out any) error {
	dec := json.NewDecoder(r)
	dec.DisallowUnknownFields()
	if err := dec.Decode(out); err != nil {
		return fmt.Errorf("read command: %w", err)
	}
	if err := dec.Decode(new(any)); err != io.EOF {
		return errors.New("expected one JSON value")
	}
	return nil
}

// Install from a sibling temporary file so interrupted copies leave
// the previous checkpoint available. New exports may not replace files.
func install(dest string, data []byte, replace bool) error {
	dir := filepath.Dir(dest)
	f, err := os.CreateTemp(dir, ".courier-*")
	if err != nil {
		return err
	}
	tmp := f.Name()
	installed := false
	defer func() {
		if !installed {
			os.Remove(tmp)
		}
	}()
	if _, err := f.Write(data); err != nil {
		f.Close()
		return err
	}
	if err := f.Sync(); err != nil {
		f.Close()
		return err
	}
	if err := f.Close(); err != nil {
		return err
	}
	if !replace {
		return os.Link(tmp, dest)
	}
	if err := os.Rename(tmp, dest); err != nil {
		return err
	}
	installed = true
	return nil
}

func (s *session) database() (*desk.Desk, error) {
	data, err := os.ReadFile(s.db)
	if err != nil {
		return nil, err
	}
	db, err := desk.Load(s.room, data)
	if err != nil {
		return nil, fmt.Errorf("cannot open room %q: %w", s.room, err)
	}
	return db, nil
}

func (s *session) checkpoint() (*desk.Dock, error) {
	data, err := os.ReadFile(s.dock)
	if err != nil {
		return nil, err
	}
	viewer, err := desk.Resume(data)
	if err != nil {
		return nil, fmt.Errorf("cannot resume viewer: %w", err)
	}
	if s.room != "" && viewer.Display().View.Room != s.room {
		return nil, errors.New("viewer belongs to another room")
	}
	return viewer, nil
}

func (s *session) store(d *desk.Desk, replace bool) error {
	data, err := d.Save(s.room)
	if err != nil {
		return err
	}
	return install(s.db, data, replace)
}

func (s *session) persist(d *desk.Dock, replace bool) (desk.Progress, error) {
	data, err := d.Pause()
	if err != nil {
		return desk.Progress{}, err
	}
	if err := install(s.dock, data, replace); err != nil {
		return desk.Progress{}, err
	}
	return d.Inspect(), nil
}
