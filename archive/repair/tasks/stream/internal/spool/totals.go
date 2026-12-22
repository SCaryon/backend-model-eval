package spool

import "atelier/stream/internal/contract"

type totals struct {
	accepted  int
	started   int
	succeeded int
	failed    int
	canceled  int
}

func (q *Queue) Finish(t *Work, err error) {
	q.mu.Lock()
	defer q.mu.Unlock()
	lane := t.Payload.Tenant
	if q.active[lane] != t {
		return
	}
	delete(q.active, lane)
	if err == nil {
		q.tally.succeeded++
	} else {
		q.tally.failed++
	}
	t.Future.Resolve(err)
	q.signal()
}
func (q *Queue) Snapshot() contract.Snapshot {
	q.mu.Lock()
	defer q.mu.Unlock()
	return contract.Snapshot{
		Accepted: q.tally.accepted, Started: q.tally.started,
		Active: len(q.active), Queued: q.waiting.size,
		Succeeded: q.tally.succeeded, Failed: q.tally.failed, Canceled: q.tally.canceled,
	}
}
