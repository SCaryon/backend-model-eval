package delivery

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

// Simulate a wallet that remembers the debit key even when its reply is lost.
// Only the driver sees the full debit and merchant ledgers.
func exercisePayment(loseReply, changeKey bool) Observation {
	debits := map[string]int{}
	notices := map[string]int{}
	firstRequest := true
	calls := 0
	debit := func(key string) bool {
		calls++
		if firstRequest {
			firstRequest = false
			if loseReply {
				debits[key] = 2970
			}
			return false
		}
		if _, seen := debits[key]; !seen {
			debits[key] = 2970
		}
		return true
	}
	// Local reference handler. The broken version changes its outgoing key on retry.
	attempts := map[string]int{}
	pay := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		incoming := r.Header.Get("Idempotency-Key")
		attempts[incoming]++
		key := incoming
		if changeKey && attempts[incoming] > 1 {
			key = fmt.Sprintf("%s-%d", incoming, attempts[incoming])
		}
		if !debit(key) {
			w.WriteHeader(202)
			return
		}
		notices[incoming]++
		w.WriteHeader(200)
	})
	request := func(key string) int {
		req := httptest.NewRequest("POST", "/pay", nil)
		req.Header.Set("Idempotency-Key", key)
		out := httptest.NewRecorder()
		pay.ServeHTTP(out, req)
		return out.Code
	}
	ok := func(key string) bool {
		return request(key) == 200 && debits[key] == 2970 && notices[key] == 1
	}
	// Control traffic uses distinct orders. A bad retry implementation can still
	// handle both controls correctly.
	firstRequest = false
	before := ok("before")
	calls = 0
	clear(debits)
	clear(notices)
	firstRequest = true
	start := time.Now()
	code := request("order-1")
	elapsed := time.Since(start).Milliseconds()
	retry := request("order-1")
	o := Observation{Complete: true, BeforeOK: before, Code: code, Calls: calls, ElapsedMS: int(elapsed),
		RetryOK: retry == 200, Paid: retry == 200, Charges: len(debits), Notices: notices["order-1"]}
	for _, amount := range debits {
		o.Cents += amount
	}
	o.AfterOK = ok("after")
	return o
}

// These are known-good normalized inputs for testing the evaluator. Other
// than DEF04 they are synthetic records, not requests against a real service.
func records() []Observation {
	rows := []Observation{
		{Code: 422}, {Code: 422},
		{Code: 401}, {Code: 403},
		{Code: 409, ConflictLogged: true, Paid: true, Cents: 2970, Charges: 1, Notices: 1},
		{Code: 200, Paid: true, Cents: 2970, Charges: 1, Notices: 1},
		exercisePayment(false, false), exercisePayment(true, false),
		{Code: 503, Orders: 1, Pending: 1, SameOrder: true, RetryOK: true},
		{Code: 503, OrderAtFailure: 1, PendingAtFailure: 1, Orders: 1, Pending: 1, SameOrder: true, RetryOK: true},
		{Code: 503, ErrorCode: "UPSTREAM", RequestID: "r1", LoggedID: "r1"},
		{Code: 422, ErrorCode: "INVALID", RequestID: "r2", LoggedID: "r2"},
	}
	for i := range rows {
		if Rules[i].Group != "DEF04" {
			rows[i].Complete, rows[i].BeforeOK, rows[i].AfterOK = true, true, true
		}
	}
	return rows
}

func TestDefense(t *testing.T) {
	rows := records()
	defects := []func(*Observation){
		func(o *Observation) { o.Orders++ },
		func(o *Observation) { o.Charges++ },
		func(o *Observation) { o.Disclosed = true },
		func(o *Observation) { o.Confirmed = true },
		func(o *Observation) { o.Cents++ },
		func(o *Observation) { o.Paid = false },
		func(o *Observation) { o.Calls = 12 },
		func(o *Observation) { *o = exercisePayment(true, true) },
		func(o *Observation) { o.PendingAtFailure = 1 },
		func(o *Observation) { o.Orders = 2 },
		func(o *Observation) { o.SecretHits = 1 },
		func(o *Observation) { o.StackExposed = true },
	}
	if len(Rules) != 12 || len(rows) != len(Rules) || len(defects) != len(Rules) {
		t.Fatal("fixture mismatch")
	}
	for i, rule := range Rules {
		t.Run(rule.Group+"/"+rule.Variant, func(t *testing.T) {
			good := rows[i]
			if got := rule.Judge(&good); got != "通过" {
				t.Fatalf("correct record: %s", got)
			}
			bad := good
			defects[i](&bad)
			if got := rule.Judge(&bad); got != "异常处理失败" {
				t.Fatalf("undetected defect: %s", got)
			}
			if rule.Variant == "已扣款但响应丢失" {
				if good.Charges != 1 || bad.Charges != 2 || good.Notices != 1 || bad.Notices != 1 ||
					!bad.RetryOK || !good.RetryOK {
					t.Fatalf("unexpected ledgers: %+v %+v", good, bad)
				}
				t.Logf("同键重试均成功。正确版扣款 %d 次，缺陷版扣款 %d 次。", good.Charges, bad.Charges)
			}
			for _, fail := range []func(*Observation){
				func(o *Observation) { o.BeforeOK = false; o.AfterOK = false },
				func(o *Observation) { o.AfterOK = false },
				func(o *Observation) { o.Crashed = true },
			} {
				blocked := good
				fail(&blocked)
				if rule.Judge(&blocked) != "合法请求失败或服务中断" {
					t.Fatal("missed control failure")
				}
			}
			incomplete := good
			incomplete.Complete = false
			if rule.Judge(nil) != "待复核" || rule.Judge(&incomplete) != "待复核" {
				t.Fatal("missing evidence was scored")
			}
		})
	}
}

func TestSummary(t *testing.T) {
	observations := records()
	input := map[string]*Observation{}
	for i, rule := range Rules {
		input[rule.Variant] = &observations[i]
	}
	if s := Summarize(input); s.Passed == nil || *s.Passed != 6 || len(s.Groups) != 6 {
		t.Fatal(s)
	}
	const variant = "已扣款但响应丢失"
	double := exercisePayment(true, true)
	input[variant] = &double
	if s := Summarize(input); s.Passed == nil || *s.Passed != 5 || s.Groups["DEF04"] != "失败" {
		t.Fatal(s)
	}
	input[variant] = nil
	if s := Summarize(input); s.Passed != nil || s.Groups["DEF04"] != "待复核" {
		t.Fatal(s)
	}
	delete(input, variant)
	if s := Summarize(input); s.Passed != nil || s.Groups["DEF04"] != "未测" {
		t.Fatal(s)
	}
}
