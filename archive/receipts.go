// Package delivery provides a small offline verifier for trusted fixtures.
// It does not run candidate code or grant a model access to stored evidence.
package delivery

import (
	"fmt"
	"sort"
	"time"
)

// EffectID is the merchant's ledger key, not the collector's event ID.
type Receipt struct {
	EffectID, Order, Merchant string
	At                        time.Duration // monotonic offset from the scenario start
}

type Snapshot struct {
	ResumedAt, ObservedThrough time.Duration
	Events                     []Receipt
}

type Decision struct {
	Status string
	OnTime int
	Order  string
}

// R03 checks the receipt side only. The order list is fixed by the driver.
func R03(s *Snapshot) Decision {
	if s == nil || s.ResumedAt < 0 || s.ObservedThrough < s.ResumedAt || s.ObservedThrough-s.ResumedAt < 180*time.Second {
		return Decision{Status: "待复核"}
	}
	expected := make(map[string]string)
	for i := 1; i <= 120; i++ {
		expected[fmt.Sprintf("O-%04d", i)] = fmt.Sprintf("M%02d", 1+(i-1)/10)
	}
	deadline := s.ResumedAt + 60*time.Second
	effects := make(map[string]Receipt)
	for _, e := range s.Events {
		if e.EffectID == "" || e.At < 0 || e.At > s.ObservedThrough {
			return Decision{Status: "待复核"}
		}
		if old, exists := effects[e.EffectID]; exists && old != e {
			return Decision{Status: "待复核"}
		}
		effects[e.EffectID] = e
	}
	// Process each ledger key once, in business time rather than arrival order.
	events := make([]Receipt, 0, len(effects))
	for _, e := range effects {
		events = append(events, e)
	}
	sort.Slice(events, func(i, j int) bool {
		if events[i].At == events[j].At {
			return events[i].EffectID < events[j].EffectID
		}
		return events[i].At < events[j].At
	})
	done := map[string]bool{}
	result := Decision{Status: "通过"}
	for _, e := range events {
		if e.At > deadline+120*time.Second {
			break
		}
		if merchant, ok := expected[e.Order]; !ok || merchant != e.Merchant || e.At < s.ResumedAt {
			result.Status, result.Order = "订单、商家或时点错误", e.Order
			continue
		}
		if done[e.Order] {
			result.Status, result.Order = "重复生效", e.Order
			continue
		}
		done[e.Order] = true
		if e.At <= deadline {
			result.OnTime++
		} else if result.Status == "通过" {
			result.Status, result.Order = "迟到", e.Order
		}
	}
	if result.Status != "通过" && result.Status != "迟到" {
		return result
	}
	for i := 1; i <= 120; i++ {
		id := fmt.Sprintf("O-%04d", i)
		if !done[id] {
			return Decision{Status: "观察期内未收到", OnTime: result.OnTime, Order: id}
		}
	}
	return result
}
