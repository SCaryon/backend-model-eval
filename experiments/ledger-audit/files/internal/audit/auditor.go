package audit

import "context"

// Auditor performs 3-way cutover reconciliation across orders, payment channels, and merchant settlements.
type Auditor struct{}

// NewAuditor constructs a stateless, concurrency-safe reconciliation auditor.
func NewAuditor() *Auditor {
	return &Auditor{}
}

// Audit inspects snap up to snap.CutoffUnixMs and returns all anomalous orders sorted by OrderID.
func (a *Auditor) Audit(ctx context.Context, snap Snapshot) ([]OrderFinding, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	// TODO: implement 3-way reconciliation according to BOUNDS.md.
	return nil, nil
}
