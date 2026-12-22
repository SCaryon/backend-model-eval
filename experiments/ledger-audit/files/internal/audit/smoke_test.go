package audit

import (
	"context"
	"testing"
)

func TestSmokeHealthyOrderCompilesAndRuns(t *testing.T) {
	aud := NewAuditor()
	snap := Snapshot{
		BatchID:       "smoke-001",
		CutoffUnixMs:  1_700_001_000_000,
		MaxInFlightMs: 900_000,
		Orders: []OrderRecord{
			{
				OrderID:              "ord-001",
				CreatedAtMs:          1_700_000_000_000,
				Status:               OrderPaid,
				Items:                []OrderItem{{SKU: "sku-a", Qty: 1, UnitPriceCents: 1000}},
				MerchantCouponCents:  100,
				PlatformSubsidyCents: 50,
				FeeRateBps:           600,
			},
		},
		ChannelBill: []ChannelEntry{
			{
				ChannelTxnID: "ch-001",
				Kind:         ChannelCapture,
				OrderID:      "ord-001",
				AmountCents:  850,
				OccurredAtMs: 1_700_000_001_000,
			},
		},
		Settlements: []MerchantSettlement{
			{
				SettleID:       "st-001",
				Kind:           SettlementCredit,
				OrderID:        "ord-001",
				NetAmountCents: 846,
				FeeCents:       54,
				SettledAtMs:    1_700_000_005_000,
			},
		},
	}

	got, err := aud.Audit(context.Background(), snap)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if len(got) != 0 {
		t.Fatalf("expected 0 findings on healthy smoke order, got: %+v", got)
	}
}
