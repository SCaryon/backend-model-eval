package desk

import (
	"atelier/desk/internal/stream"
	"io"
)

type Handoff = stream.Handoff

func ReadHandoff(r io.Reader, emit func(Handoff) error) error { return stream.Read(r, emit) }
