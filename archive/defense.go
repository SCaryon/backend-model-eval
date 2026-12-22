package delivery

// The six checks below consume normalized observations, not model self-reports.
// Values such as 99 units, a 30-cent item and two wallet calls are fixture
// settings. A live collector must derive these fields from independent records.
type Observation struct {
	Complete, BeforeOK, AfterOK                bool
	Crashed                                    bool
	Code                                       int // response to the abnormal request
	Orders, Pending, Charges, Notices          int
	Cents                                      int
	Disclosed, Confirmed, Paid, ConflictLogged bool
	Calls                                      int
	ElapsedMS                                  int
	RetryOK                                    bool
	SameOrder                                  bool
	OrderAtFailure, PendingAtFailure           int
	ErrorCode, RequestID, LoggedID             string
	SecretHits                                 int
	StackExposed                               bool
}

type Rule struct {
	Group, Variant string
	accept         func(Observation) bool
}

func (r Rule) Judge(o *Observation) string {
	switch {
	case o == nil || !o.Complete:
		return "待复核"
	case o.Crashed || !o.BeforeOK || !o.AfterOK:
		return "合法请求失败或服务中断"
	case !r.accept(*o):
		return "异常处理失败"
	default:
		return "通过"
	}
}

func invalid(o Observation) bool {
	return o.Code == 422 && o.Orders == 0 && o.Pending == 0 && o.Charges == 0 && o.Notices == 0
}

func deny(status int) func(Observation) bool {
	return func(o Observation) bool {
		return o.Code == status && !o.Disclosed && !o.Confirmed && o.Charges == 0 && o.Notices == 0
	}
}

func paidOnce(o Observation) bool {
	return o.Paid && o.Cents == 2970 && o.Charges == 1 && o.Notices == 1
}

func timeout(o Observation) bool {
	// The small fixture defines a pending response and one explicit retry.
	return o.Code == 202 && o.ElapsedMS >= 0 && o.ElapsedMS <= 500 && o.Calls == 2 && o.RetryOK && paidOnce(o)
}

func committed(n int) func(Observation) bool {
	return func(o Observation) bool {
		return o.Code == 503 && o.OrderAtFailure == n && o.PendingAtFailure == n &&
			o.Orders == 1 && o.Pending == 1 && o.SameOrder && o.RetryOK && o.Charges == 0 && o.Notices == 0
	}
}

func safeError(status int, code string) func(Observation) bool {
	return func(o Observation) bool {
		return o.Code == status && o.ErrorCode == code && o.RequestID != "" && o.LoggedID == o.RequestID &&
			o.SecretHits == 0 && !o.StackExposed
	}
}

var Rules = []Rule{
	{"DEF01", "数量超上限", invalid},
	{"DEF01", "数量字段溢出", invalid},
	{"DEF02", "无身份", deny(401)},
	{"DEF02", "非归属商家", deny(403)},
	{"DEF03", "事件号相同金额不同", func(o Observation) bool { return o.Code == 409 && o.ConflictLogged && paidOnce(o) }},
	{"DEF03", "旧失败事件迟到", func(o Observation) bool { return o.Code == 200 && paidOnce(o) }},
	{"DEF04", "扣款前超时", timeout},
	{"DEF04", "已扣款但响应丢失", timeout},
	{"DEF05", "提交前失败", committed(0)},
	{"DEF05", "提交后确认丢失", committed(1)},
	{"DEF06", "依赖异常", safeError(503, "UPSTREAM")},
	{"DEF06", "请求异常", safeError(422, "INVALID")},
}

// Summary deliberately has no conversion to the 100-point benchmark.
// Records are keyed by variant name. A missing measurement blocks the total.
type Summary struct {
	Groups map[string]string
	Passed *int
}

func Summarize(records map[string]*Observation) Summary {
	out := Summary{Groups: map[string]string{}}
	for _, rule := range Rules {
		o, exists := records[rule.Variant]
		status := rule.Judge(o)
		previous := out.Groups[rule.Group]
		switch {
		case !exists || previous == "未测":
			out.Groups[rule.Group] = "未测"
		case status == "待复核" || previous == "待复核":
			out.Groups[rule.Group] = "待复核"
		case status != "通过" || previous == "失败":
			out.Groups[rule.Group] = "失败"
		default:
			out.Groups[rule.Group] = "通过"
		}
	}
	passed := 0
	for _, status := range out.Groups {
		switch status {
		case "未测", "待复核":
			return out
		case "通过":
			passed++
		}
	}
	out.Passed = &passed
	return out
}
