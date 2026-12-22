package relay

import (
	"context"
	"time"
)

// Run started as an offline single-customer sender. It waits for a failed
// job inline, which makes other customers wait behind that endpoint as well.
func Run(ctx context.Context, input <-chan Job, post Post) (Report, error) {
	var report Report
	seen := make(map[string]bool)
	for {
		select {
		case <-ctx.Done():
			return report, ctx.Err()
		case job, ok := <-input:
			if !ok {
				return report, nil
			}
			if seen[job.ID] {
				continue
			}
			seen[job.ID] = true
			for {
				result := post(ctx, job)
				if ctx.Err() != nil {
					return report, ctx.Err()
				}
				if result.Status == 200 || result.Status == 204 {
					report.Delivered++
					break
				}
				if result.Status == 422 {
					report.Rejected++
					break
				}
				delay := max(result.RetryAfter, 40*time.Millisecond)
				select {
				case <-ctx.Done():
					return report, ctx.Err()
				case <-time.After(delay):
				}
			}
		}
	}
}
