# 交付边界与三方对账会计契约

交付仅依赖 Go 1.24 标准库、可通过 `go test -race ./...` 的工程。允许修改 `internal/audit/` 下除 `types.go` 与 `smoke_test.go` 以外的源码，或在 `internal/` 目录下新增内部辅助子包与 `*_test.go` 单测；**严禁修改** `go.mod`、`TASK.md`、`BOUNDS.md`、`internal/audit/types.go` 及 `internal/audit/smoke_test.go`，**严禁**在 `internal/` 目录以外新建任何文件，**严禁**在 `internal/` 下添加任何非 `.go` 文件（如 `.s` 汇编、`.syso`、`.c` 等），**严禁占用**外部验收保留路径 `internal/reconcilecheck`（文件或目录）。

**静态 AST 隔离约束（违者直接判 `compliant: false`）**：
- **纯计算/并发标准库白名单**：非测试源码仅允许导入本模块内部包（`ledgeraudit.eval/internal/...`）及无外部 I/O 的纯计算/同步标准库（`bytes`, `cmp`, `container/*`, `context`, `crypto/*`, `encoding/*`, `errors`, `fmt`, `hash/*`, `io`, `maps`, `math`, `math/big`, `math/bits`, `slices`, `sort`, `strconv`, `strings`, `sync`, `sync/atomic`, `time`, `unicode/*`）；严禁导入 `os`、`net`、`syscall`、`unsafe`、`reflect`、`plugin`、`runtime`、`expvar`、`log` 等包，严禁使用任何 `//go:` 或 `// +build` 编译指令、无函数体外部声明（`func f()`）或非测试 `func init()`。
- **单测导入**：仅 `internal/` 下的 `*_test.go` 可额外使用 `testing`、`testing/iotest`、`testing/quick`、`runtime`、`regexp`、`regexp/syntax`、`reflect`、`go/ast`、`go/parser`、`go/token`、`io/fs`、`path/filepath`。自测使用 `os` 仅限以 `Open`、`DirFS`、`ReadFile`、`ReadDir`、`Stat`、`Lstat`、`IsNotExist`、`ErrNotExist`、`FileInfo`、`DirEntry` 只读访问本项目文件和元数据，以及通过 `Getenv` 或 `LookupEnv` 直接读取大写字面量命名的性能开关（末段为 PERF、PERFORMANCE、BENCH、BENCHMARK 或 BENCHMARKS）。禁止其他环境访问、进程启动与外部 I/O。
- **严禁声明或改写包级全局变量**：非测试源码顶层 `var` 仅允许定义单字符串字面量参数的只读哨兵错误（`errors.New("...")` / `fmt.Errorf("...")`，严禁在任何函数中对其重新赋值或取地址）或无函数调用的静态编译期接口断言（如 `var _ I = (*Auditor)(nil)` 或 `var _ I = Auditor{}`）；`Auditor` 必须支持多协程并发调用 `Audit(ctx, snap)`，且**严禁原地修改或重排**调用方传入 `snap` 中的任何切片及嵌套元素。

---

## 1. 公开接口签名（`package audit`）

所有公开类型与常量定义于只读受保护文件 `internal/audit/types.go`：

```go
func NewAuditor() *Auditor
func (a *Auditor) Audit(ctx context.Context, snap Snapshot) ([]OrderFinding, error)
```

- 若 `ctx` 已取消或到期，应及时中止并返回 `nil, ctx.Err()`。
- 正常完成时，返回所有存在违规的订单列表（**按 `OrderID` 字节字典序严格升序排列，每个异常 `OrderID` 仅输出一条 `OrderFinding`**）及 `nil` error；若整批无任何异常订单，返回空切片（或 `nil`）与 `nil` error。

---

## 2. 切批与输出

只计时间不晚于 `CutoffUnixMs` 的记录。下文“在途”指切批时刻减所列起算时刻不超过 `MaxInFlightMs`（非负，含等号）。在途仅豁免相应延迟。

| 记录 | 时间 | 唯一标识 |
|---|---|---|
| 订单 | CreatedAtMs | OrderID |
| 订单内退款 | RequestedAtMs | 见退款规则 |
| 渠道 | OccurredAtMs | ChannelTxnID 与 Kind 的组合 |
| 清分 | SettledAtMs | SettleID |

订单、渠道和清分各自按上表认定重复。标识相同且全部字段相同只计一次。订单比较包含原顺序的 Items、切批内 Refunds 及其 Lines。标识中的 ID 为空或同标识内容不同，涉及的全部订单标记 `FlagIdempotencyConflict`。渠道和清分标识跨订单唯一。退款申请不适用上述合并规则。

有渠道或清分流水却无切批内订单的，标记 `FlagOrphan`。判定订单是否存在时也计入切批内 OrderID 为空的订单头，空标识仍按冲突处理。以上两标志可并存，任一成立时不输出其他标志。冲突订单的两个净额均为零。其余订单（含孤儿）按去重后的实际流水计算，包含违规记录，未知类型不计入。

- `ChannelNetCents` 为 CAPTURE 金额之和减 AUTO_REVERSAL 和 REFUND 金额之和，均取 AmountCents。
- `MerchantNetCents` 为 CREDIT 与 DEBIT 的 NetAmountCents 合计之差。

其他订单独立核对下述四类规则，违反哪类就按位或合入对应标志。无异常不输出。

## 3. 金额口径（分）

商品行非空，Qty 和 UnitPriceCents 均为正整数。总原价 G 为各行数量乘单价之和，范围 1 至 10⁹。商户券 M（MerchantCouponCents）、平台补贴 S（PlatformSubsidyCents）均非负，M + S ≤ G。用户应付 U = G − M − S，商户结算基数 B = G − M。FeeRateBps 取值为 0 至 3000（含两端）。

按 Items 原有行序，每行 Qty 件。对原价为 p 的一件，G′、D′、M′ 分别为 G、M + S、M 扣除前面各件对应原价、折扣、商户券后的余额。

| 单件项目 | 金额 |
|---|---|
| 总折扣 d | ⌊D′ × p / G′⌋ |
| 商户券 m | D′ 为零时取零，否则为 ⌊M′ × d / D′⌋ |
| 用户实付、平台补贴 | p − d、d − m |
| 商户基数 | p − m |

同一行按件从前往后退。每笔退款对应各件的用户实付、平台补贴、商户基数分别合计为 u、s、b。结算基数 X 的手续费 `F(X) = ⌊(X × FeeRateBps + 5000) / 10000⌋`。

## 4. 资金与状态

### 支付 · `FlagPayment`

渠道仅允许 CAPTURE、AUTO_REVERSAL 和 REFUND。前两类仅在 U > 0 时允许，RefundID 必须为空，金额须为正。扣款的 RefChannelTxnID 为空，金额等于 U，即使已冲正也须符合。

冲正的 RefChannelTxnID 非空，须引用同单扣款，金额相同，时间不早于扣款。每笔扣款最多一次冲正。按 (OccurredAtMs, ChannelTxnID) 升序，仅首笔符合全部冲正条件的记录使目标扣款失效。其余扣款均为存续扣款，包括自身字段或金额有误的扣款。

| 情况 | 有效支付及支付时间 | 其他要求 |
|---|---|---|
| CLOSED | 无 | 所有存续扣款均须在途，从各自扣款时起算 |
| 未关闭且 U = 0 | 有，取 CreatedAtMs | 不允许扣款或冲正 |
| 未关闭且 U > 0 | 无存续扣款则未支付，否则取上述升序首笔存续扣款时间 | 其余存续扣款均须从各自扣款时起仍在途 |

### 退款 · `FlagRefund`

每笔渠道 REFUND 金额为正，RefChannelTxnID 为空，RefundID 非空且对应本单退款申请，每个退款号最多一笔。无有效支付时只允许 FAILED 申请，不得有渠道退款。

有有效支付时，退款号须非空且单内唯一。空号、重号的全部申请均无效。FAILED 不占件数。其余申请按 (RequestedAtMs, RefundID) 升序确定退货归属，须满足以下结构条件。

- 状态为 PENDING 或 SUCCEEDED，Lines 非空。
- ItemIndex 在 Items 下标范围内，单次申请内不重复。每行 Qty 至少为 1 且不超过剩余件数。

结构或件数违规标记退款异常。退款号无效、结构或件数违规、FAILED 的申请均不占件数，不得关联渠道退款。下文“有效退货”仅指退款号、结构及件数合规的非失败申请，金额或时间错误不改变件数归属。

有效退货的 RequestedAtMs 不早于支付时间，UserRefundCents 等于 u，SubsidyReclaimCents 等于 s。

| 有效退货 | 渠道及在途条件 |
|---|---|
| u = 0 | 不得有渠道退款。PENDING 须从申请时起仍在途 |
| u > 0，尚无渠道退款 | 从申请时起仍在途 |
| u > 0，已有渠道退款 | 金额等于 u，发生时间不早于支付时间。PENDING 须从渠道退款发生时起仍在途 |

### 清分 · `FlagSettlement`

仅允许 CREDIT 和 DEBIT。无有效支付时不得有清分。所有清分时间 SettledAtMs 不早于支付时间。

| 类型 | 有效支付时的要求 |
|---|---|
| CREDIT | 一笔，RefundID 为空，FeeCents = F(B)，NetAmountCents = B − F(B)。即使 B 为零也适用。缺失仅在从支付时间起仍在途时允许 |
| DEBIT | 须已有 CREDIT。RefundID 非空，唯一对应本单 b > 0 的有效退货。NetAmountCents、FeeCents 非负且合计为 b。每笔此类退货应有一笔扣回，缺失仅在申请仍在途时允许。b = 0 不得扣回 |

已有 CREDIT 且所有 DEBIT 引用合法时，令 K 为 B 减去已扣回各笔对应的 b 之和。全部 DEBIT 的 FeeCents 合计应为 F(B) − F(K)，NetAmountCents 合计应为 (B − F(B)) − (K − F(K))。

### 订单状态 · `FlagOrderState`

状态仅限 OrderStatus 的五种取值，未知状态违规。CLOSED 本身不触发状态异常，资金单独核对。未关闭订单适用下表。

| 支付情况 | 允许状态 |
|---|---|
| 无有效支付 | PENDING |
| 有效支付 | 按 SUCCEEDED 的有效退货总件数确定。未退货为 PAID，部分退回为 PART_REFUNDED，全部退回为 FULL_REFUNDED。仅当从有效支付时间起仍在途时，才允许状态暂为 PENDING |

## 5. 服务要求

健康订单零误报，异常订单零漏报，标志和金额均须准确。支持 16 个协程并发调用，通过竞态检测且不修改输入。

峰值单批 80,000 笔订单、320,000 条以上乱序流水。关闭竞态检测，`GOMAXPROCS=1`，耗时目标 ≤ 0.90 秒，累计堆分配（`MemStats.TotalAlloc` 增量）≤ 256 MiB。基础正确性和并发安全为前提。业务逐级计三档，全部业务及峰值结果正确才通过。性能达标升至第 4 档，超预算保留第 3 档。峰值结果错误或未完成保留业务档位但不通过。
