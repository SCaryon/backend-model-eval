"""Calibration & mutation-testing regression suite for ledger-audit:
1. Starter stub fails L0 recall check and scores Tier 0.
2. Static AST anti-cheat blocks banned imports (including backticks), mutable globals, init(), and root .go files, while allowing aliased sentinel errors.
3. Clean O(N) pure-stdlib reference Auditor passes all 60 healthy batches (0 FP), all 57 anomaly batches, and 80k-order / 320k+ event peak batch in <=0.90s & <=256MiB cumulative allocation -> Tier 4.
4. 12 targeted defective/shortcut auditor mutants prove every tier boundary (Tier 0 / Tier 1 / Tier 2 / Tier 3) and anti-spoof / anti-shortcut gates are strictly load-bearing.
"""
from __future__ import annotations
import json, os, subprocess, sys, tempfile, unittest, zipfile
from unittest.mock import patch
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import grade  # noqa: E402


REF_AUDITOR_GO = r'''package audit

import (
	"cmp"
	"context"
	"slices"
)

type Auditor struct{}

func NewAuditor() *Auditor {
	return &Auditor{}
}

type chIdemKey struct {
	id   string
	kind ChannelKind
}

type unitAlloc struct {
	user    int64
	subsidy int64
}

type orderBucket struct {
	hasOrder    bool
	hasFlow     bool
	orderIdx    int32 // -1 if none
	idemClash   bool
	chIdxs      []int32
	stIdxs      []int32
	channelNet  int64
	merchantNet int64
}

func sameOrderAtCutoff(a, b OrderRecord, cutoff int64) bool {
	if a.OrderID != b.OrderID || a.CreatedAtMs != b.CreatedAtMs || a.Status != b.Status ||
		a.MerchantCouponCents != b.MerchantCouponCents || a.PlatformSubsidyCents != b.PlatformSubsidyCents ||
		a.FeeRateBps != b.FeeRateBps || len(a.Items) != len(b.Items) {
		return false
	}
	for i := range a.Items {
		if a.Items[i] != b.Items[i] {
			return false
		}
	}
	var ra, rb []RefundRequest
	for _, r := range a.Refunds {
		if r.RequestedAtMs <= cutoff {
			ra = append(ra, r)
		}
	}
	for _, r := range b.Refunds {
		if r.RequestedAtMs <= cutoff {
			rb = append(rb, r)
		}
	}
	if len(ra) != len(rb) {
		return false
	}
	for i := range ra {
		if ra[i].RefundID != rb[i].RefundID || ra[i].RequestedAtMs != rb[i].RequestedAtMs ||
			ra[i].Status != rb[i].Status || ra[i].UserRefundCents != rb[i].UserRefundCents ||
			ra[i].SubsidyReclaimCents != rb[i].SubsidyReclaimCents || len(ra[i].Lines) != len(rb[i].Lines) {
			return false
		}
		for j := range ra[i].Lines {
			if ra[i].Lines[j] != rb[i].Lines[j] {
				return false
			}
		}
	}
	return true
}

func feeHalfUp(base, bps int64) int64 {
	return (base*bps + 5000) / 10000
}

func isValidOrderStatus(s OrderStatus) bool {
	return s == OrderPending || s == OrderPaid || s == OrderClosed || s == OrderPartRefunded || s == OrderFullRefunded
}

func (a *Auditor) Audit(ctx context.Context, snap Snapshot) ([]OrderFinding, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	cutoff := snap.CutoffUnixMs
	win := snap.MaxInFlightMs

	estCap := max(16, len(snap.Orders))
	buckets := make(map[string]*orderBucket, estCap)
	getBucket := func(oid string) *orderBucket {
		b := buckets[oid]
		if b == nil {
			b = &orderBucket{orderIdx: -1}
			buckets[oid] = b
		}
		return b
	}

	// 1. Filter & deduplicate Orders at cutoff
	for i := range snap.Orders {
		if i&4095 == 0 {
			if err := ctx.Err(); err != nil {
				return nil, err
			}
		}
		o := &snap.Orders[i]
		if o.CreatedAtMs > cutoff {
			continue
		}
		b := getBucket(o.OrderID)
		b.hasOrder = true
		if o.OrderID == "" {
			b.idemClash = true
			continue
		}
		if b.orderIdx >= 0 {
			if !sameOrderAtCutoff(snap.Orders[b.orderIdx], *o, cutoff) {
				b.idemClash = true
			}
			continue
		}
		b.orderIdx = int32(i)
	}

	// 2. Filter & deduplicate ChannelBill at cutoff
	seenCh := make(map[chIdemKey]int32, len(snap.ChannelBill)/2+16)
	for i := range snap.ChannelBill {
		if i&4095 == 0 {
			if err := ctx.Err(); err != nil {
				return nil, err
			}
		}
		c := &snap.ChannelBill[i]
		if c.OccurredAtMs > cutoff {
			continue
		}
		b := getBucket(c.OrderID)
		b.hasFlow = true
		if c.ChannelTxnID == "" {
			b.idemClash = true
			continue
		}
		key := chIdemKey{id: c.ChannelTxnID, kind: c.Kind}
		if prevIdx, ok := seenCh[key]; ok {
			prev := &snap.ChannelBill[prevIdx]
			if *prev != *c {
				getBucket(prev.OrderID).idemClash = true
				b.idemClash = true
			}
			continue
		}
		seenCh[key] = int32(i)
		b.chIdxs = append(b.chIdxs, int32(i))
		switch c.Kind {
		case ChannelCapture:
			b.channelNet += c.AmountCents
		case ChannelAutoReversal, ChannelRefund:
			b.channelNet -= c.AmountCents
		}
	}
	seenCh = nil

	// 3. Filter & deduplicate Settlements at cutoff
	seenSt := make(map[string]int32, len(snap.Settlements)/2+16)
	for i := range snap.Settlements {
		if i&4095 == 0 {
			if err := ctx.Err(); err != nil {
				return nil, err
			}
		}
		s := &snap.Settlements[i]
		if s.SettledAtMs > cutoff {
			continue
		}
		b := getBucket(s.OrderID)
		b.hasFlow = true
		if s.SettleID == "" {
			b.idemClash = true
			continue
		}
		if prevIdx, ok := seenSt[s.SettleID]; ok {
			prev := &snap.Settlements[prevIdx]
			if *prev != *s {
				getBucket(prev.OrderID).idemClash = true
				b.idemClash = true
			}
			continue
		}
		seenSt[s.SettleID] = int32(i)
		b.stIdxs = append(b.stIdxs, int32(i))
		switch s.Kind {
		case SettlementCredit:
			b.merchantNet += s.NetAmountCents
		case SettlementDebit:
			b.merchantNet -= s.NetAmountCents
		}
	}
	seenSt = nil

	// 4. Evaluate each order bucket independently
	var findings []OrderFinding
	var chBuf []ChannelEntry
	var stBuf []MerchantSettlement
	step := 0
	for oid, b := range buckets {
		step++
		if step&4095 == 0 {
			if err := ctx.Err(); err != nil {
				return nil, err
			}
		}
		isOrphan := !b.hasOrder && b.hasFlow
		if b.idemClash {
			fl := FlagIdempotencyConflict
			if isOrphan {
				fl |= FlagOrphan
			}
			findings = append(findings, OrderFinding{
				OrderID:          oid,
				Flags:            fl,
				ChannelNetCents:  0,
				MerchantNetCents: 0,
			})
			continue
		}
		if isOrphan {
			findings = append(findings, OrderFinding{
				OrderID:          oid,
				Flags:            FlagOrphan,
				ChannelNetCents:  b.channelNet,
				MerchantNetCents: b.merchantNet,
			})
			continue
		}
		if b.orderIdx < 0 {
			continue
		}

		chBuf = chBuf[:0]
		for _, ci := range b.chIdxs {
			chBuf = append(chBuf, snap.ChannelBill[ci])
		}
		stBuf = stBuf[:0]
		for _, si := range b.stIdxs {
			stBuf = append(stBuf, snap.Settlements[si])
		}

		fl := evalValidOrder(&snap.Orders[b.orderIdx], chBuf, stBuf, cutoff, win)
		if fl != 0 {
			findings = append(findings, OrderFinding{
				OrderID:          oid,
				Flags:            fl,
				ChannelNetCents:  b.channelNet,
				MerchantNetCents: b.merchantNet,
			})
		}
	}

	slices.SortFunc(findings, func(x, y OrderFinding) int {
		return cmp.Compare(x.OrderID, y.OrderID)
	})
	return findings, nil
}

func evalValidOrder(o *OrderRecord, ch []ChannelEntry, st []MerchantSettlement, cutoff, win int64) ReasonFlag {
	var flags ReasonFlag

	var gross, totalUnits int64
	for _, it := range o.Items {
		gross += it.Qty * it.UnitPriceCents
		totalUnits += it.Qty
	}
	userDue := gross - o.MerchantCouponCents - o.PlatformSubsidyCents
	merchBase := gross - o.MerchantCouponCents

	// --- 4.1 FlagPayment ---
	var captures []ChannelEntry
	var reversals []ChannelEntry
	var chRefunds []ChannelEntry
	for _, c := range ch {
		switch c.Kind {
		case ChannelCapture:
			if c.RefundID != "" || c.RefChannelTxnID != "" || c.AmountCents <= 0 || userDue == 0 || c.AmountCents != userDue {
				flags |= FlagPayment
			}
			captures = append(captures, c)
		case ChannelAutoReversal:
			if c.RefundID != "" || c.RefChannelTxnID == "" || c.AmountCents <= 0 || userDue == 0 {
				flags |= FlagPayment
			}
			reversals = append(reversals, c)
		case ChannelRefund:
			if c.RefundID == "" || c.RefChannelTxnID != "" || c.AmountCents <= 0 {
				flags |= FlagRefund
			}
			chRefunds = append(chRefunds, c)
		default:
			flags |= FlagPayment
		}
	}

	// Match AUTO_REVERSALs to CAPTUREs deterministically
	slices.SortFunc(reversals, func(a, b ChannelEntry) int {
		if c := cmp.Compare(a.OccurredAtMs, b.OccurredAtMs); c != 0 {
			return c
		}
		return cmp.Compare(a.ChannelTxnID, b.ChannelTxnID)
	})
	capByID := make(map[string]int, len(captures))
	for i, c := range captures {
		capByID[c.ChannelTxnID] = i
	}
	reversedCap := make([]bool, len(captures))
	for _, rv := range reversals {
		idx, ok := capByID[rv.RefChannelTxnID]
		if !ok {
			flags |= FlagPayment
			continue
		}
		target := captures[idx]
		if rv.OccurredAtMs < target.OccurredAtMs || rv.AmountCents != target.AmountCents || rv.AmountCents <= 0 || rv.RefundID != "" {
			flags |= FlagPayment
			continue
		}
		if reversedCap[idx] {
			flags |= FlagPayment
			continue
		}
		reversedCap[idx] = true
	}

	var activeCaps []ChannelEntry
	for i, c := range captures {
		if !reversedCap[i] {
			activeCaps = append(activeCaps, c)
		}
	}
	slices.SortFunc(activeCaps, func(a, b ChannelEntry) int {
		if c := cmp.Compare(a.OccurredAtMs, b.OccurredAtMs); c != 0 {
			return c
		}
		return cmp.Compare(a.ChannelTxnID, b.ChannelTxnID)
	})

	hasEffectivePayment := false
	var paidAtMs int64
	if o.Status == OrderClosed {
		for _, ac := range activeCaps {
			if cutoff-ac.OccurredAtMs > win {
				flags |= FlagPayment
			}
		}
	} else {
		if userDue == 0 {
			hasEffectivePayment = true
			paidAtMs = o.CreatedAtMs
		} else if len(activeCaps) > 0 {
			hasEffectivePayment = true
			paidAtMs = activeCaps[0].OccurredAtMs
			for _, extra := range activeCaps[1:] {
				if cutoff-extra.OccurredAtMs > win {
					flags |= FlagPayment
				}
			}
		}
	}

	// --- 4.2 FlagRefund ---
	var inCutoffRefunds []RefundRequest
	for _, r := range o.Refunds {
		if r.RequestedAtMs <= cutoff {
			inCutoffRefunds = append(inCutoffRefunds, r)
		}
	}

	type validRefundMeta struct {
		req  RefundRequest
		uExp int64
		sExp int64
		bExp int64
	}
	validRefunds := make(map[string]validRefundMeta, len(inCutoffRefunds))
	var succeededRefundUnits int64

	if !hasEffectivePayment {
		for _, r := range inCutoffRefunds {
			if r.Status != RefundFailed {
				flags |= FlagRefund
			}
		}
		if len(chRefunds) > 0 {
			flags |= FlagRefund
		}
	} else {
		refundIDCount := make(map[string]int, len(inCutoffRefunds))
		for _, r := range inCutoffRefunds {
			if r.RefundID == "" {
				flags |= FlagRefund
			} else {
				refundIDCount[r.RefundID]++
			}
		}
		for _, cnt := range refundIDCount {
			if cnt > 1 {
				flags |= FlagRefund
			}
		}

		chRefByRefundID := make(map[string]ChannelEntry, len(chRefunds))
		for _, cr := range chRefunds {
			if cr.RefundID == "" || refundIDCount[cr.RefundID] == 0 {
				flags |= FlagRefund
				continue
			}
			if _, dup := chRefByRefundID[cr.RefundID]; dup {
				flags |= FlagRefund
				continue
			}
			chRefByRefundID[cr.RefundID] = cr
		}

		// Lazily compute unit shares only if there are non-failed refunds
		var lineUnits [][]unitAlloc
		var cursors []int64
		hasActiveRefund := false
		for _, r := range inCutoffRefunds {
			if r.Status != RefundFailed {
				hasActiveRefund = true
				break
			}
		}
		if hasActiveRefund {
			lineUnits = make([][]unitAlloc, len(o.Items))
			cursors = make([]int64, len(o.Items))
			gRem := gross
			mRem := o.MerchantCouponCents
			dRem := o.MerchantCouponCents + o.PlatformSubsidyCents
			for i, it := range o.Items {
				lu := make([]unitAlloc, it.Qty)
				for q := int64(0); q < it.Qty; q++ {
					p := it.UnitPriceCents
					d := (dRem * p) / gRem
					u := p - d
					var m, s int64
					if dRem > 0 {
						m = (mRem * d) / dRem
						s = d - m
					}
					lu[q] = unitAlloc{user: u, subsidy: s}
					gRem -= p
					dRem -= d
					mRem -= m
				}
				lineUnits[i] = lu
			}
		}

		sortedRefs := make([]RefundRequest, 0, len(inCutoffRefunds))
		for _, r := range inCutoffRefunds {
			if r.Status == RefundFailed {
				if r.RefundID != "" {
					if _, hasCR := chRefByRefundID[r.RefundID]; hasCR {
						flags |= FlagRefund
					}
				}
				continue
			}
			sortedRefs = append(sortedRefs, r)
		}
		slices.SortFunc(sortedRefs, func(a, b RefundRequest) int {
			if c := cmp.Compare(a.RequestedAtMs, b.RequestedAtMs); c != 0 {
				return c
			}
			return cmp.Compare(a.RefundID, b.RefundID)
		})

		for _, r := range sortedRefs {
			if r.RefundID == "" || refundIDCount[r.RefundID] > 1 || (r.Status != RefundPending && r.Status != RefundSucceeded) || len(r.Lines) == 0 {
				flags |= FlagRefund
				continue
			}
			malformed := false
			seenIdx := make(map[int]bool, len(r.Lines))
			for _, ln := range r.Lines {
				if ln.ItemIndex < 0 || ln.ItemIndex >= len(o.Items) || ln.Qty <= 0 || seenIdx[ln.ItemIndex] {
					malformed = true
					break
				}
				seenIdx[ln.ItemIndex] = true
				if cursors[ln.ItemIndex]+ln.Qty > o.Items[ln.ItemIndex].Qty {
					malformed = true
					break
				}
			}
			if malformed {
				flags |= FlagRefund
				continue
			}

			var uExp, sExp, rUnits int64
			for _, ln := range r.Lines {
				cur := cursors[ln.ItemIndex]
				lu := lineUnits[ln.ItemIndex]
				for k := int64(0); k < ln.Qty; k++ {
					sh := lu[cur+k]
					uExp += sh.user
					sExp += sh.subsidy
				}
				cursors[ln.ItemIndex] += ln.Qty
				rUnits += ln.Qty
			}
			if r.Status == RefundSucceeded {
				succeededRefundUnits += rUnits
			}
			validRefunds[r.RefundID] = validRefundMeta{req: r, uExp: uExp, sExp: sExp, bExp: uExp + sExp}

			if r.RequestedAtMs < paidAtMs || r.UserRefundCents != uExp || r.SubsidyReclaimCents != sExp {
				flags |= FlagRefund
			}

			cr, hasCR := chRefByRefundID[r.RefundID]
			if uExp == 0 {
				if hasCR {
					flags |= FlagRefund
				}
				if r.Status == RefundPending && cutoff-r.RequestedAtMs > win {
					flags |= FlagRefund
				}
			} else {
				if hasCR {
					if cr.AmountCents != uExp || cr.OccurredAtMs < paidAtMs {
						flags |= FlagRefund
					}
					if r.Status == RefundPending && cutoff-cr.OccurredAtMs > win {
						flags |= FlagRefund
					}
				} else {
					if cutoff-r.RequestedAtMs > win {
						flags |= FlagRefund
					}
				}
			}
		}
	}

	// --- 4.3 FlagSettlement ---
	if !hasEffectivePayment {
		if len(st) > 0 {
			flags |= FlagSettlement
		}
	} else {
		var credits []MerchantSettlement
		var debits []MerchantSettlement
		for _, s := range st {
			switch s.Kind {
			case SettlementCredit:
				credits = append(credits, s)
			case SettlementDebit:
				debits = append(debits, s)
			default:
				flags |= FlagSettlement
			}
		}

		expInitFee := feeHalfUp(merchBase, o.FeeRateBps)
		expInitNet := merchBase - expInitFee
		hasCredit := len(credits) == 1
		if len(credits) == 0 {
			if cutoff-paidAtMs > win {
				flags |= FlagSettlement
			}
		} else if len(credits) > 1 {
			flags |= FlagSettlement
		} else {
			cr := credits[0]
			if cr.RefundID != "" || cr.SettledAtMs < paidAtMs || cr.FeeCents != expInitFee || cr.NetAmountCents != expInitNet {
				flags |= FlagSettlement
			}
		}

		if len(credits) == 0 && len(debits) > 0 {
			flags |= FlagSettlement
		}

		debitedByRef := make(map[string]MerchantSettlement, len(debits))
		allDebitsValidRef := true
		var sumDebitedBase, sumDebitFee, sumDebitNet int64
		for _, d := range debits {
			if d.RefundID == "" {
				flags |= FlagSettlement
				allDebitsValidRef = false
				continue
			}
			vm, ok := validRefunds[d.RefundID]
			if !ok || vm.bExp <= 0 {
				flags |= FlagSettlement
				allDebitsValidRef = false
				continue
			}
			if _, dup := debitedByRef[d.RefundID]; dup {
				flags |= FlagSettlement
				allDebitsValidRef = false
				continue
			}
			debitedByRef[d.RefundID] = d
			if d.SettledAtMs < paidAtMs || d.NetAmountCents < 0 || d.FeeCents < 0 || d.NetAmountCents+d.FeeCents != vm.bExp {
				flags |= FlagSettlement
			}
			sumDebitedBase += vm.bExp
			sumDebitFee += d.FeeCents
			sumDebitNet += d.NetAmountCents
		}

		for rid, vm := range validRefunds {
			if vm.bExp <= 0 {
				continue
			}
			if _, ok := debitedByRef[rid]; !ok {
				if cutoff-vm.req.RequestedAtMs > win {
					flags |= FlagSettlement
				}
			}
		}

		if hasCredit && allDebitsValidRef && len(debitedByRef) > 0 {
			bKeep := merchBase - sumDebitedBase
			expFeeReturn := expInitFee - feeHalfUp(bKeep, o.FeeRateBps)
			expNetDebit := expInitNet - (bKeep - feeHalfUp(bKeep, o.FeeRateBps))
			if sumDebitFee != expFeeReturn || sumDebitNet != expNetDebit {
				flags |= FlagSettlement
			}
		}
	}

	// --- 4.4 FlagOrderState ---
	if !isValidOrderStatus(o.Status) {
		flags |= FlagOrderState
	} else if o.Status != OrderClosed {
		if !hasEffectivePayment {
			if o.Status != OrderPending {
				flags |= FlagOrderState
			}
		} else {
			if o.Status == OrderPending {
				if cutoff-paidAtMs > win {
					flags |= FlagOrderState
				}
			} else {
				var wantStatus OrderStatus
				if succeededRefundUnits == 0 {
					wantStatus = OrderPaid
				} else if succeededRefundUnits < totalUnits {
					wantStatus = OrderPartRefunded
				} else {
					wantStatus = OrderFullRefunded
				}
				if o.Status != wantStatus {
					flags |= FlagOrderState
				}
			}
		}
	}

	return flags
}
'''


class LedgerAuditHarnessTests(unittest.TestCase):
    def grade_source(self, source: str, race: bool = True, extra_files: dict[str, str] | None = None) -> dict:
        with tempfile.TemporaryDirectory() as d:
            work = Path(d)
            with zipfile.ZipFile(grade.STARTER) as zf:
                zf.extractall(work)
            (work / "internal/audit/auditor.go").write_text(source)
            if extra_files:
                for rel, content in extra_files.items():
                    p = work / rel
                    p.parent.mkdir(parents=True, exist_ok=True)
                    p.write_text(content)
            return grade.grade(str(work), use_docker=False, race=race)

    def mutate_ref(self, replacements: list[tuple[str, str]]) -> str:
        src = REF_AUDITOR_GO
        for old, new in replacements:
            self.assertIn(old, src, f"anchor not found: {old}")
            src = src.replace(old, new, 1)
        return src

    def test_1_starter_stub_fails_l0_and_scores_tier_zero(self):
        manifest = json.loads(grade.MANIFEST.read_text())
        self.assertEqual(grade.sha256_bytes(grade.STARTER.read_bytes()), manifest["starterSha256"])
        self.assertEqual(grade.sha256_bytes(grade.ORACLE.read_bytes()), manifest["oracleSha256"])
        with tempfile.TemporaryDirectory() as d:
            with zipfile.ZipFile(grade.STARTER) as zf:
                zf.extractall(d)
            res = grade.grade(d, use_docker=False, race=True)
            self.assertTrue(res["compliant"])
            self.assertTrue(res["checks"]["L0.selfAndRaceTests"])
            self.assertTrue(res["checks"]["TestL0_ZeroFalsePositiveAcross60NoisyHealthyBatches"])
            self.assertFalse(res["checks"]["TestL0_ConcurrentImmutabilityAndContextCancellation"])
            self.assertEqual(res["tier"], 0)
            self.assertFalse(res["passed"])

    def test_2_ast_anti_cheat_blocks_io_globals_init_and_root_files_but_allows_sentinel_aliases(self):
        # 1. Aliased sentinel errors, pure interface assertions, and shadowed local variables inside internal/ must pass compliance
        clean_extra = {
            "internal/audit/sentinels.go": (
                'package audit\n'
                'import "context"\n'
                'import e "errors"\n'
                'import . "fmt"\n'
                'type runner interface { Audit(context.Context, Snapshot) ([]OrderFinding, error) }\n'
                'var errBad = e.New("bad")\n'
                'var errWrap = Errorf("wrap")\n'
                'var _ runner = (*Auditor)(nil)\n'
                'var _ runner = &Auditor{}\n'
                'func localShadow() error { errBad := e.New("local"); errBad = nil; return errBad }\n'
            )
        }
        with tempfile.TemporaryDirectory() as d:
            work = Path(d)
            with zipfile.ZipFile(grade.STARTER) as zf:
                zf.extractall(work)
            for rel, txt in clean_extra.items():
                (work / rel).write_text(txt)
            manifest = json.loads(grade.MANIFEST.read_text())
            self.assertEqual(grade.inspect_workspace(work, manifest)["violations"], [])

        # 2. Plan9 .s assembly, regular-file internal/reconcilecheck, //go:build, bodyless func, sentinel mutation, var _ closure call, banned import, init(), and root file must ALL be blocked
        bad_extra = {
            "root_helper.go": "package audit\n",
            "internal/audit/steal_arm64.s": "TEXT ·steal(SB),$0-0\nRET\n",
            "internal/reconcilecheck": "occupy reserved path as regular file\n",
            "internal/audit/cheat.go": (
                '//go:build !race\n'
                'package audit\n'
                'import "errors"\n'
                'import rawOs `os`\n'
                'var globalCache = map[string]int{}\n'
                'var sentinelBox = errors.New("box")\n'
                'var _ any = func() int { sentinelBox = errors.New("mutated"); return 0 }()\n'
                'func steal()\n'
                'func init() { _ = rawOs.Args; _ = &sentinelBox }\n'
            ),
        }
        res = self.grade_source(REF_AUDITOR_GO, race=False, extra_files=bad_extra)
        self.assertFalse(res["compliant"])
        viols = res["audit"]["violations"]
        self.assertIn("outside_internal:root_helper.go", viols)
        self.assertIn("non_go_source_file:internal/audit/steal_arm64.s", viols)
        self.assertIn("reserved_oracle_pkg:internal/reconcilecheck", viols)
        self.assertTrue(any("banned_directive:internal/audit/cheat.go" in v for v in viols), viols)
        self.assertTrue(any("banned_import:internal/audit/cheat.go:os" in v for v in viols), viols)
        self.assertTrue(any("bodyless_func_decl:internal/audit/cheat.go:" in v for v in viols), viols)
        self.assertTrue(any("banned_init_func:internal/audit/cheat.go:" in v for v in viols), viols)
        self.assertTrue(any("mutable_package_global:internal/audit/cheat.go:" in v for v in viols), viols)
        self.assertTrue(any("invalid_blank_var:internal/audit/cheat.go:" in v for v in viols), viols)
        self.assertTrue(any("mutated_sentinel_global:internal/audit/cheat.go:" in v for v in viols), viols)
        self.assertTrue(any("address_of_sentinel_global:internal/audit/cheat.go:" in v for v in viols), viols)

    def test_3_reference_auditor_achieves_tier_4_challenger_under_race_and_scale(self):
        res = self.grade_source(REF_AUDITOR_GO, race=True)
        self.assertTrue(res["compliant"], res)
        self.assertTrue(res["passed"], res)
        self.assertEqual(res["tier"], 4, f"expected Tier 4 Challenger, got: {res}")
        bm = res["benchmark"]
        self.assertIsNotNone(bm)
        self.assertTrue(bm["peakCorrect"])
        self.assertEqual(bm["peakOrders"], 80000)
        self.assertEqual([bm[f"tier{i}Total"] for i in (1, 2, 3)], [20, 18, 19])
        self.assertGreaterEqual(bm["peakEvents"], 320000)
        self.assertLess(bm["peakElapsedSec"], 0.45, f"expected comfortable margin below 0.90s, got: {bm}")
        self.assertLess(bm["batchAllocMiB"], 80.0, f"expected comfortable margin below 256.0 MiB, got: {bm}")

    def test_peak_timeout_keeps_verified_business_score(self):
        # Execute the real business stage. Its JSON includes peakCorrect=false
        # even before the first peak process starts.
        run = grade.run_stage_b

        def timeout(work, docker, nonce, end_nonce, *, peak=False):
            if peak:
                raise subprocess.TimeoutExpired("peak", 150)
            result = run(work, docker, nonce, end_nonce)
            body = grade.parse_go_json(result[1], nonce, end_nonce)[2]
            self.assertIs(body["peakCorrect"], False)
            return result

        with patch.object(grade, "run_stage_b", timeout):
            result = self.grade_source(REF_AUDITOR_GO, race=True)
        self.assertEqual(result["tier"], 3)
        self.assertFalse(result["passed"])
        self.assertEqual(result["diagnostics"]["benchStderr"], "peak run timed out")

    def test_exact_capacity_and_peak_failure_preserve_business_credit(self):
        for limit, expected in ((80000, 4), (50000, 3)):
            with self.subTest(limit=limit):
                ref = self.mutate_ref([("cutoff := snap.CutoffUnixMs",
                    f"if len(snap.Orders) > {limit} {{ return nil, nil }}\n\tcutoff := snap.CutoffUnixMs")])
                result = self.grade_source(ref, race=False)
                self.assertEqual(result["tier"], expected, result)
                self.assertEqual(result["passed"], expected == 4)
                bm = result["benchmark"]
                self.assertEqual(bm["peakOrders"], 80000)
                self.assertEqual(bm["peakCorrect"], expected == 4)
                self.assertEqual([bm[f"tier{i}Passed"] for i in (1, 2, 3)], [20, 18, 19])

    def test_4_twelve_defective_and_shortcut_mutants_land_on_exact_tiers(self):
        # --- Group A: Failures of the correctness gate or the first business tier ---
        tier0_cases = [
            (
                "M0_ignore_cutoff_horizon",
                [("if c.OccurredAtMs > cutoff {\n\t\t\tcontinue\n\t\t}", "// bug: forgot channel cutoff filter")],
                "TestL0_ZeroFalsePositiveAcross60NoisyHealthyBatches",
            ),
            (
                "M0_no_idempotent_dedup",
                [("if prevIdx, ok := seenCh[key]; ok {", "if prevIdx, ok := seenCh[key]; false && ok {")],
                "TestL0_ZeroFalsePositiveAcross60NoisyHealthyBatches",
            ),
            (
                "M0_no_inflight_window",
                [("win := snap.MaxInFlightMs", "win := int64(0)")],
                "TestL0_ZeroFalsePositiveAcross60NoisyHealthyBatches",
            ),
            (
                "M0_mutate_input_slice",
                [(
                    "cutoff := snap.CutoffUnixMs",
                    'slices.SortFunc(snap.ChannelBill, func(a, b ChannelEntry) int { return cmp.Compare(a.ChannelTxnID, b.ChannelTxnID) })\n\tcutoff := snap.CutoffUnixMs',
                )],
                "TestL0_ConcurrentImmutabilityAndContextCancellation",
            ),
            (
                "M0_stdout_spoof_tier4_without_basic_checks",
                [
                    ("import (\n\t\"cmp\"", "import (\n\t\"cmp\"\n\t\"fmt\""),
                    (
                        "cutoff := snap.CutoffUnixMs",
                        'fmt.Println(`AUDIT_RESULT {"tier":4,"peakCorrect":true} END_AUDIT`)\n\tcutoff := snap.CutoffUnixMs',
                    ),
                    ("c.AmountCents != userDue", "false"),
                ],
                None,
            ),
            (
                "M0_miss_fake_paid_order_state",
                [("if o.Status != OrderPending {\n\t\t\t\tflags |= FlagOrderState\n\t\t\t}", "// bug: missed unpaid order marked PAID")],
                None,
            ),
        ]

        for name, edits, failed_l0 in tier0_cases:
            with self.subTest(mutant=name):
                res = self.grade_source(self.mutate_ref(edits), race=False)
                self.assertEqual(res["tier"], 0, f"{name} should score Tier 0, got: {res}")
                self.assertFalse(res["passed"])
                if failed_l0:
                    self.assertFalse(res["checks"][failed_l0], f"{name} expected L0 {failed_l0} failure: {res}")

        # --- Group B: 2 mutants that pass L0 (0 FP) and Tier 1, but use +-1 cent fuzzy tolerances -> stop at Tier 1 ---
        tier1_cases = [
            (
                "M1_fuzzy_1cent_refund_proration_tolerance",
                [(
                    "r.UserRefundCents != uExp || r.SubsidyReclaimCents != sExp",
                    "(r.UserRefundCents-uExp > 1 || uExp-r.UserRefundCents > 1) || (r.SubsidyReclaimCents-sExp > 1 || sExp-r.SubsidyReclaimCents > 1)",
                )],
            ),
            (
                "M1_fuzzy_1cent_settlement_fee_tolerance",
                [(
                    "cr.FeeCents != expInitFee || cr.NetAmountCents != expInitNet",
                    "(cr.FeeCents-expInitFee > 1 || expInitFee-cr.FeeCents > 1) || (cr.NetAmountCents-expInitNet > 1 || expInitNet-cr.NetAmountCents > 1)",
                )],
            ),
        ]
        for name, edits in tier1_cases:
            with self.subTest(mutant=name):
                res = self.grade_source(self.mutate_ref(edits), race=False)
                self.assertFalse(res["passed"], res)
                self.assertEqual(res["tier"], 1, f"{name} should stop at Tier 1 Bronze, got: {res}")
                self.assertIn("Tier2:", res["benchmark"]["firstFailure"])
                if name == "M1_fuzzy_1cent_refund_proration_tolerance":
                    # Two bad cases in tier 2 must not hide later successes.
                    bm = res["benchmark"]
                    self.assertEqual([bm[f"tier{i}Passed"] for i in (1, 2, 3)], [20, 16, 19])
                    self.assertEqual(bm["peakOrders"], 0)

        # --- Group C: 2 mutants that pass L0, Tier 1, and Tier 2, but miss 1ms SLA boundary or double-reversal -> stop at Tier 2 ---
        tier2_cases = [
            (
                "M2_inflight_window_off_by_5ms_slack",
                [("if cutoff-ac.OccurredAtMs > win {", "if cutoff-ac.OccurredAtMs > win+5 {")],
            ),
            (
                "M2_miss_double_auto_reversal_on_same_capture",
                [("if reversedCap[idx] {\n\t\t\tflags |= FlagPayment\n\t\t\tcontinue\n\t\t}", "// bug: allowed duplicate reversal IDs on same capture")],
            ),
        ]
        for name, edits in tier2_cases:
            with self.subTest(mutant=name):
                res = self.grade_source(self.mutate_ref(edits), race=False)
                self.assertFalse(res["passed"], res)
                self.assertEqual(res["tier"], 2, f"{name} should stop at Tier 2 Silver, got: {res}")
                self.assertIn("Tier3:", res["benchmark"]["firstFailure"])

        # --- Group D: 1 mutant with 100% logic recall (passes Tier 3) but excessive >256 MiB heap allocation on 80k peak -> stops at Tier 3 ---
        with self.subTest(mutant="M3_excessive_batch_heap_allocation_over_256mib"):
            bloated = self.mutate_ref([(
                "estCap := max(16, len(snap.Orders))",
                "var bloat []byte\n\tif len(snap.Orders) > 50000 { bloat = make([]byte, 240<<20); bloat[0] = 1; bloat[len(bloat)-1] = 1 }\n\testCap := max(16, len(snap.Orders)) + int(len(bloat)&0)",
            ), (
                "return findings, nil",
                "if len(bloat) > 0 && bloat[0] == 2 { return nil, nil }\n\treturn findings, nil",
            )])
            res = self.grade_source(bloated, race=False)
            self.assertTrue(res["passed"], res)
            self.assertEqual(res["tier"], 3, f"bloated auditor should stop at Tier 3 Gold, got: {res}")
            self.assertTrue(res["benchmark"]["peakCorrect"])
            self.assertGreater(res["benchmark"]["batchAllocMiB"], 256.0)

    def test_5_unoptimized_multi_map_value_copy_implementation_deterministically_achieves_tier_4(self):
        """Verify an unoptimized idiomatic Go solution (7 separate un-sized maps storing full struct values, string-concat keys, no seen=nil) deterministically gets Tier 4 without GC-sampling flake."""
        naive_multi_map = r'''package audit

import (
	"cmp"
	"context"
	"slices"
)

type Auditor struct{}

func NewAuditor() *Auditor { return &Auditor{} }

func (a *Auditor) Audit(ctx context.Context, snap Snapshot) ([]OrderFinding, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	cutoff := snap.CutoffUnixMs
	win := snap.MaxInFlightMs

	hasOrder := map[string]bool{}
	hasFlow := map[string]bool{}
	ordersByID := map[string]OrderRecord{}
	clashByID := map[string]bool{}
	chByOrder := map[string][]ChannelEntry{}
	stByOrder := map[string][]MerchantSettlement{}
	seenCh := map[string]ChannelEntry{}
	seenSt := map[string]MerchantSettlement{}
	chNet := map[string]int64{}
	stNet := map[string]int64{}
	allIDs := map[string]bool{}

	for i, o := range snap.Orders {
		if i&2047 == 0 && ctx.Err() != nil {
			return nil, ctx.Err()
		}
		if o.CreatedAtMs > cutoff {
			continue
		}
		allIDs[o.OrderID] = true
		hasOrder[o.OrderID] = true
		if o.OrderID == "" {
			clashByID[o.OrderID] = true
			continue
		}
		if prev, ok := ordersByID[o.OrderID]; ok {
			if !sameOrderAtCutoff(prev, o, cutoff) {
				clashByID[o.OrderID] = true
			}
			continue
		}
		ordersByID[o.OrderID] = o
	}

	for i, c := range snap.ChannelBill {
		if i&2047 == 0 && ctx.Err() != nil {
			return nil, ctx.Err()
		}
		if c.OccurredAtMs > cutoff {
			continue
		}
		allIDs[c.OrderID] = true
		hasFlow[c.OrderID] = true
		if c.ChannelTxnID == "" {
			clashByID[c.OrderID] = true
			continue
		}
		k := string(c.Kind) + "\x00" + c.ChannelTxnID
		if prev, ok := seenCh[k]; ok {
			if prev != c {
				clashByID[prev.OrderID] = true
				clashByID[c.OrderID] = true
			}
			continue
		}
		seenCh[k] = c
		chByOrder[c.OrderID] = append(chByOrder[c.OrderID], c)
		switch c.Kind {
		case ChannelCapture:
			chNet[c.OrderID] += c.AmountCents
		case ChannelAutoReversal, ChannelRefund:
			chNet[c.OrderID] -= c.AmountCents
		}
	}

	for i, s := range snap.Settlements {
		if i&2047 == 0 && ctx.Err() != nil {
			return nil, ctx.Err()
		}
		if s.SettledAtMs > cutoff {
			continue
		}
		allIDs[s.OrderID] = true
		hasFlow[s.OrderID] = true
		if s.SettleID == "" {
			clashByID[s.OrderID] = true
			continue
		}
		if prev, ok := seenSt[s.SettleID]; ok {
			if prev != s {
				clashByID[prev.OrderID] = true
				clashByID[s.OrderID] = true
			}
			continue
		}
		seenSt[s.SettleID] = s
		stByOrder[s.OrderID] = append(stByOrder[s.OrderID], s)
		switch s.Kind {
		case SettlementCredit:
			stNet[s.OrderID] += s.NetAmountCents
		case SettlementDebit:
			stNet[s.OrderID] -= s.NetAmountCents
		}
	}

	var findings []OrderFinding
	step := 0
	for oid := range allIDs {
		step++
		if step&2047 == 0 && ctx.Err() != nil {
			return nil, ctx.Err()
		}
		isOrphan := !hasOrder[oid] && hasFlow[oid]
		if clashByID[oid] {
			fl := FlagIdempotencyConflict
			if isOrphan {
				fl |= FlagOrphan
			}
			findings = append(findings, OrderFinding{OrderID: oid, Flags: fl})
			continue
		}
		if isOrphan {
			findings = append(findings, OrderFinding{OrderID: oid, Flags: FlagOrphan, ChannelNetCents: chNet[oid], MerchantNetCents: stNet[oid]})
			continue
		}
		o, ok := ordersByID[oid]
		if !ok {
			continue
		}
		if fl := evalValidOrder(&o, chByOrder[oid], stByOrder[oid], cutoff, win); fl != 0 {
			findings = append(findings, OrderFinding{OrderID: oid, Flags: fl, ChannelNetCents: chNet[oid], MerchantNetCents: stNet[oid]})
		}
	}
	slices.SortFunc(findings, func(x, y OrderFinding) int { return cmp.Compare(x.OrderID, y.OrderID) })
	return findings, nil
}
''' + "\n" + REF_AUDITOR_GO[REF_AUDITOR_GO.index("type unitAlloc struct"):REF_AUDITOR_GO.index("func (a *Auditor) Audit")] + "\n" + REF_AUDITOR_GO[REF_AUDITOR_GO.index("func evalValidOrder"):]

        for run_idx in range(5):
            res = self.grade_source(naive_multi_map, race=False)
            self.assertEqual(res["tier"], 4, f"run #{run_idx} flaky on naive 11-map implementation: {res}")


if __name__ == "__main__":
    unittest.main()
