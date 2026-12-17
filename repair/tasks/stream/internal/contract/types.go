package contract

import (
	"context"
	"errors"
)

type Message struct {
	Tenant string
	ID     string
	Text   string
}
type Handler func(ctx context.Context, m Message) error

type Snapshot struct {
	Accepted  int
	Started   int
	Active    int
	Queued    int
	Succeeded int
	Failed    int
	Canceled  int
}

var (
	ErrInput   = errors.New("invalid argument")
	ErrTaken   = errors.New("route in use")
	ErrUnknown = errors.New("route missing")
	ErrStopped = errors.New("subscription stopped")
	ErrClosed  = errors.New("board closed")
)
