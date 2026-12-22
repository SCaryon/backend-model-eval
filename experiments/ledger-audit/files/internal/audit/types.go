package audit

type OrderStatus string

const (
	OrderPending      OrderStatus = "PENDING"
	OrderPaid         OrderStatus = "PAID"
	OrderClosed       OrderStatus = "CLOSED"
	OrderPartRefunded OrderStatus = "PART_REFUNDED"
	OrderFullRefunded OrderStatus = "FULL_REFUNDED"
)

type RefundStatus string

const (
	RefundPending   RefundStatus = "PENDING"
	RefundSucceeded RefundStatus = "SUCCEEDED"
	RefundFailed    RefundStatus = "FAILED"
)

type ChannelKind string

const (
	ChannelCapture      ChannelKind = "CAPTURE"
	ChannelAutoReversal ChannelKind = "AUTO_REVERSAL"
	ChannelRefund       ChannelKind = "REFUND"
)

type SettlementKind string

const (
	SettlementCredit SettlementKind = "CREDIT"
	SettlementDebit  SettlementKind = "DEBIT"
)

type ReasonFlag uint32

const (
	FlagOrphan              ReasonFlag = 1 << iota // 切批截面内存在资金流水，但订单不存在或 CreatedAtMs > CutoffUnixMs
	FlagIdempotencyConflict                        // 同一幂等键在切批截面内出现字段不一致的冲突记录
	FlagPayment                                    // 渠道扣款或自动冲正异常
	FlagRefund                                     // 退款结构/件数、分摊金额、渠道退回或退款卡单异常
	FlagSettlement                                 // 商户清分入账、退货扣回、净额或手续费异常
	FlagOrderState                                 // 业务订单头状态与有效已付/已成功退货事实超期不一致
)

type OrderItem struct {
	SKU            string
	Qty            int64
	UnitPriceCents int64
}

type RefundLine struct {
	ItemIndex int
	Qty       int64
}

type RefundRequest struct {
	RefundID            string
	RequestedAtMs       int64
	Status              RefundStatus
	Lines               []RefundLine
	UserRefundCents     int64
	SubsidyReclaimCents int64
}

type OrderRecord struct {
	OrderID              string
	CreatedAtMs          int64
	Status               OrderStatus
	Items                []OrderItem
	MerchantCouponCents  int64
	PlatformSubsidyCents int64
	FeeRateBps           int64
	Refunds              []RefundRequest
}

type ChannelEntry struct {
	ChannelTxnID    string
	Kind            ChannelKind
	OrderID         string
	RefundID        string
	RefChannelTxnID string
	AmountCents     int64
	OccurredAtMs    int64
}

type MerchantSettlement struct {
	SettleID       string
	Kind           SettlementKind
	OrderID        string
	RefundID       string
	NetAmountCents int64
	FeeCents       int64
	SettledAtMs    int64
}

type Snapshot struct {
	BatchID       string
	CutoffUnixMs  int64
	MaxInFlightMs int64
	Orders        []OrderRecord
	ChannelBill   []ChannelEntry
	Settlements   []MerchantSettlement
}

type OrderFinding struct {
	OrderID          string
	Flags            ReasonFlag
	ChannelNetCents  int64
	MerchantNetCents int64
}
