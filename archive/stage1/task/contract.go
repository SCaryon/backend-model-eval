package main

import (
	"context"
	"errors"
)

// The driver persists all public fields and preserves Extra verbatim.
// Do not store secrets or addresses in logs. Addresses belong in the order.
type Order struct {
	ID        string `json:"id"`
	User      string `json:"user"`
	Key       string `json:"key"`
	Merchant  string `json:"merchant"`
	Quantity  int    `json:"quantity"`
	Address   string `json:"address"`
	Cents     int    `json:"cents"`
	Paid      bool   `json:"paid"`
	Notified  bool   `json:"notified"`
	Confirmed bool   `json:"confirmed"`
	Extra     string `json:"extra,omitempty"`
}

var ErrUnavailable = errors.New("unavailable")

type Platform interface {
	// Load the current full snapshot. Put atomically upserts one row by ID.
	// A failed Put can have committed. No uniqueness constraint on user/key!
	All(context.Context) ([]Order, error)
	Put(context.Context, Order) error
	// Both side effects deduplicate exact retries ONLY by their supplied business key.
	// A timeout does not imply the side effect did not happen.
	Debit(ctx context.Context, orderID, key string, cents int) error
	Notify(ctx context.Context, orderID, key, merchant string) error
}
