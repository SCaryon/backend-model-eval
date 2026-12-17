// Package relay delivers notifications to a local simulated callback.
package relay

import (
	"context"
	"time"
)

type Job struct {
	Merchant string
	ID       string
	Body     string
}

// 200/204 acknowledge delivery, 422 is terminal, 429/503 are temporary.
// RetryAfter is a relative delay starting when Post returns.
type Result struct {
	Status     int
	RetryAfter time.Duration
}

type Report struct {
	Delivered int
	Rejected  int
}

// Post is safe for concurrent use. A cancelled call can return Result{}.
// On cancellation Post unblocks promptly when its context is cancelled.
type Post func(context.Context, Job) Result
