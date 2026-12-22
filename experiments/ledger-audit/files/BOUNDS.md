# 交付边界与三方对账会计契约

交付仅依赖 Go 1.24 标准库、可通过 `go test -race ./...` 的工程。允许修改 `internal/audit/` 下除 `types.go` 与 `smoke_test.go` 以外的源码，或在 `internal/` 目录下新增内部辅助子包与 `*_test.go` 单测；**严禁修改** `go.mod`、`TASK.md`、`BOUNDS.md`、`internal/audit/types.go` 及 `internal/audit/smoke_test.go`，**严禁**在 `internal/` 目录以外新建任何文件，**严禁**在 `internal/` 下添加任何非 `.go` 文件（如 `.s` 汇编、`.syso`、`.c` 等），**严禁占用**外部验收保留路径 `internal/reconcilecheck`（文件或目录）。

**静态 AST 隔离约束（违者直接判 `compliant: false`）**：
- **纯计算/并发标准库白名单**：非测试源码仅允许导入本模块内部包（`ledgeraudit.eval/internal/...`）及无外部 I/O 的纯计算/同步标准库（`bytes`, `cmp`, `container/*`, `context`, `crypto/*`, `encoding/*`, `errors`, `fmt`, `hash/*`, `io`, `maps`, `math`, `math/big`, `math/bits`, `slices`, `sort`, `strconv`, `strings`, `sync`, `sync/atomic`, `time`, `unicode/*`）；严禁导入 `os`、`net`、`syscall`、`unsafe`、`reflect`、`plugin`、`runtime`、`expvar`、`log` 等包，严禁使用任何 `//go:` 或 `// +build` 编译指令、无函数体外部声明（`func f()`）或非测试 `func init()`。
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

## 2. 切批截面过滤、幂等去重与短路判定

给定 `snap.CutoffUnixMs` 与非负容忍窗口 `snap.MaxInFlightMs`（`>= 0`）：

1. **切批时间截面（Cutover Horizon）**：
   - 本次审计仅考察发生在 **`<= CutoffUnixMs`** 的事件截面：
     - `ChannelBill` 中所有 `OccurredAtMs > CutoffUnixMs` 的记录直接剔除忽略；
     - `Settlements` 中所有 `SettledAtMs > CutoffUnixMs` 的记录直接剔除忽略；
     - 订单内 `Refunds` 中所有 `RequestedAtMs > CutoffUnixMs` 的退款申请直接剔除忽略。
   - 对 `Orders` 中 `CreatedAtMs > CutoffUnixMs` 的未来订单头记录，在切批截面预处理时直接剔除忽略（若该 `OrderID` 在 `<= CutoffUnixMs` 存在渠道或清分流水，因无切批内有效 `OrderRecord`，将按下方 **`FlagOrphan`** 判定）。
   - 若切批截面内（`CreatedAtMs <= CutoffUnixMs`）的 `Orders` 出现 `OrderID == ""` 或同一个 `OrderID` 存在多条字段不完全一致的订单头记录，按 **`FlagIdempotencyConflict`** 处理（仅当所有标量字段、`Items` 切片以及剔除 `RequestedAtMs > CutoffUnixMs` 后的切批内 `Refunds` 列表含单内 `Lines` 按原始切片顺序逐项完全相等时，幂等合并为 1 条）。

2. **流水幂等去重与篡改冲突（`FlagIdempotencyConflict`）**：
   - 切批截面内（`OccurredAtMs <= CutoffUnixMs`）的 `ChannelEntry` 以 `(ChannelTxnID, Kind)` 为唯一幂等键（`ChannelTxnID == ""` 亦视为幂等冲突）：
     - 若多条记录具有相同的 `(ChannelTxnID, Kind)` 且 `(OrderID, RefundID, RefChannelTxnID, AmountCents, OccurredAtMs)` 完全一致，视为网关重复回调，**仅计 1 次**；
     - 若相同的 `(ChannelTxnID, Kind)` 出现上述任一字段不一致（含跨两个不同 `OrderID` 复用同一幂等键），涉及的每个 `OrderID` 均置 `FlagIdempotencyConflict`。
   - 切批截面内（`SettledAtMs <= CutoffUnixMs`）的 `MerchantSettlement` 以 `SettleID` 为唯一幂等键（`SettleID == ""` 亦视为幂等冲突）：
     - 完全一致的重复记录**仅计 1 次**；任意字段不一致（含跨 `OrderID` 复用），涉及的每个 `OrderID` 均置 `FlagIdempotencyConflict`。

3. **孤儿资金（`FlagOrphan`）与短路输出规则**：
   - **孤儿判定**：某 `OrderID` 在切批截面内存在至少一条 `ChannelEntry` 或 `MerchantSettlement`，但在 `Orders` 中不存在 `CreatedAtMs <= CutoffUnixMs` 的 `OrderRecord`，则置 `FlagOrphan`。
   - **客观净额计算**：对未触发 `FlagIdempotencyConflict` 的 `OrderID`，其 `OrderFinding` 中的两个客观净额严格定义为切批截面内**幂等去重后**已知枚举流水的代数和（不做金额/关联/时序合法性过滤；未知 `Kind` 记录不计入净额代数和）：
     - `ChannelNetCents` = $\sum_{\text{CAPTURE}} \text{AmountCents} - \sum_{\text{AUTO\_REVERSAL}} \text{AmountCents} - \sum_{\text{REFUND}} \text{AmountCents}$
     - `MerchantNetCents` = $\sum_{\text{CREDIT}} \text{NetAmountCents} - \sum_{\text{DEBIT}} \text{NetAmountCents}$
   - **短路规则**：
     - 若某 `OrderID` 触发了 `FlagIdempotencyConflict`，其去重净额不可信，`OrderFinding` 强制置 `ChannelNetCents = 0, MerchantNetCents = 0`，且 `Flags` 仅保留 `FlagIdempotencyConflict`（若同时满足孤儿条件则为 `FlagOrphan | FlagIdempotencyConflict`），**不再求值**其余 4 个业务标志位。
     - 若某 `OrderID` 未触发幂等冲突但触发了 `FlagOrphan`，其 `Flags` **仅置 `FlagOrphan`**（并填入上述客观净额），**不再求值**其余 4 个业务标志位。

---

## 3. 单件分摊、部分退货 FIFO 游标与清分手续费公式

对存在切批内有效 `OrderRecord` 且无幂等冲突的订单，所有输入订单商品明细均满足 `len(Items) > 0`、每行 `Qty >= 1`、`UnitPriceCents >= 1`、`MerchantCouponCents >= 0`、`PlatformSubsidyCents >= 0`、`0 <= FeeRateBps <= 3000`，且设商品总原价 $G = \sum (\text{Qty}_i \times \text{UnitPriceCents}_i)$，满足 $1 \le G \le 10^9$（`int64` 乘法无溢出）及 $M + S \le G$（其中 $M = \text{MerchantCouponCents}$，$S = \text{PlatformSubsidyCents}$）。
- 用户应付实付总额：$U_{\text{due}} = G - M - S \ge 0$
- 商户含补贴总结算基数：$B = G - M = U_{\text{due}} + S \ge 0$

### 3.1 两级剩余池逐件分摊公式（恒非负且严格守恒）
将 `Items` 按下标 `0 .. len(Items)-1` 顺序、每行展开为 `Qty` 个独立单件，共 $N = \sum \text{Qty}_i$ 个单件，单件原价序列为 $p_0, p_1, \dots, p_{N-1}$。
初始化剩余池：$G_{\text{rem}} = G$，$M_{\text{rem}} = M$，$D_{\text{rem}} = M + S$。对 $u = 0, 1, \dots, N-1$ 依次计算：
1. 本件总折扣：$d_u = \lfloor \frac{D_{\text{rem}} \times p_u}{G_{\text{rem}}} \rfloor$，本件用户实付：$u_u = p_u - d_u$；
2. 本件商户券与平台补贴：若 $D_{\text{rem}} == 0$，则 $m_u = 0, s_u = 0$；否则 $m_u = \lfloor \frac{M_{\text{rem}} \times d_u}{D_{\text{rem}}} \rfloor$，$s_u = d_u - m_u$；
3. 本件商户结算基数：$b_u = p_u - m_u = u_u + s_u$；
4. 更新剩余池：$G_{\text{rem}} \leftarrow G_{\text{rem}} - p_u$，$D_{\text{rem}} \leftarrow D_{\text{rem}} - d_u$，$M_{\text{rem}} \leftarrow M_{\text{rem}} - m_u$。

每个商品行 `idx` 拥有其展开后的 `Items[idx].Qty` 个单件及从 `0` 开始的 **FIFO 退货游标**。

### 3.2 技术服务费四舍五入与累计退货扣回公式
给定任意商户有效结算基数 $X \ge 0$，平台应收技术服务费采用整数四舍五入（Half-Up）：
$$F_{\text{keep}}(X) = \left\lfloor \frac{X \times \text{FeeRateBps} + 5000}{10000} \right\rfloor$$
- 整单初始清分入账（`CREDIT`）：应计手续费 $F_{\text{total}} = F_{\text{keep}}(B)$，应结商户净额 $W_{\text{total}} = B - F_{\text{total}}$。
- 退货清分扣回（`DEBIT`）：设当前已落账 `DEBIT` 关联的合法退款单集合为 $\mathcal{R}_{\text{debited}}$，其单件结算基数之和为 $B_{\text{debited}} = \sum_{r \in \mathcal{R}_{\text{debited}}} b_r$，退货后商户应保留基数为 $B_{\text{keep}} = B - B_{\text{debited}}$。
  - 单笔 `DEBIT` 须满足：`NetAmountCents >= 0`、`FeeCents >= 0` 且 `NetAmountCents + FeeCents == b_r`；
  - 若 `CREDIT` 已落账，全部已落账 `DEBIT` 的累计退还手续费须满足 $\sum \text{DEBIT.FeeCents} == F_{\text{keep}}(B) - F_{\text{keep}}(B_{\text{keep}})$，累计扣回商户净额须满足 $\sum \text{DEBIT.NetAmountCents} == (B - F_{\text{keep}}(B)) - (B_{\text{keep}} - F_{\text{keep}}(B_{\text{keep}}))$（从而兼容多笔并发部分退款以任意先后顺序落入清分表）。

---

## 4. 四个正交业务维度的精确判定规则与在途 SLA 窗口

以下四个标志位独立求值并按位或组合到 `OrderFinding.Flags` 中（若 `Flags == 0` 则该订单健康，不输出）：

### 4.1 `FlagPayment`（渠道扣款与自动冲正）
仅考察切批截面内 `Kind != ChannelRefund` 的渠道流水：
- **格式与引用合法性**：
  - 若存在非 `CAPTURE / AUTO_REVERSAL / REFUND` 的未知 `Kind` $\implies$ 置 `FlagPayment`。
  - `CAPTURE` 须满足 `RefundID == ""`、`RefChannelTxnID == ""`、`AmountCents > 0`；且合法交易中单笔 `CAPTURE.AmountCents` 必须等于 $U_{\text{due}}$（当 $U_{\text{due}} == 0$ 时不得产生任何 `CAPTURE` 或 `AUTO_REVERSAL`），任何违反上述约束的 `CAPTURE`（无论后续是否冲正）均置 `FlagPayment`。
  - `AUTO_REVERSAL` 按 `(OccurredAtMs, ChannelTxnID)` 升序匹配：每条须满足 `RefundID == ""`、`RefChannelTxnID != ""`、`AmountCents > 0`（且 $U_{\text{due}} > 0$），必须指向同订单切批截面内已存在的一笔 `CAPTURE`，满足 `OccurredAtMs >= target.OccurredAtMs` 且 `AmountCents == target.AmountCents`，且同一笔 `CAPTURE` 至多被 1 条去重后的 `AUTO_REVERSAL` 冲正（违者置 `FlagPayment`；仅同时满足上述全部格式、同单引用与金额时间约束的第一条 `AUTO_REVERSAL` 将该目标 `CAPTURE` 标为**已冲正**，切批截面内其余去重后的全部 `Kind == CAPTURE` 记录——即使其 `AmountCents != U_due`、`AmountCents <= 0` 或附属字段违规——均属于**存续 `CAPTURE`**）。
- **有效支付状态（`hasEffectivePayment`）与重复/关单扣款在途冲正窗口**：
  - 当 `Status == OrderClosed`：`hasEffectivePayment = false`。该订单允许存在切批前尚未冲正的迟到存续 `CAPTURE` **当且仅当**每笔存续 `CAPTURE` 均满足 `CutoffUnixMs - capture.OccurredAtMs <= MaxInFlightMs`；若有任一存续 `CAPTURE` 满足 `CutoffUnixMs - capture.OccurredAtMs > MaxInFlightMs`（关单扣款超期未冲正）$\implies$ 置 `FlagPayment`。
  - 当 `Status != OrderClosed`：
    - 若 $U_{\text{due}} == 0$：`hasEffectivePayment = true`，有效支付达成时间 `paidAtMs = CreatedAtMs`。
    - 若 $U_{\text{due}} > 0$：若存在至少 1 笔存续 `CAPTURE`，则 `hasEffectivePayment = true`，按 `(OccurredAtMs, ChannelTxnID)` 升序取第 1 笔存续 `CAPTURE` 为主成交扣款（`paidAtMs = primary.OccurredAtMs`）；其余多出的存续 `CAPTURE`（重复支付）必须全部满足 `CutoffUnixMs - capture.OccurredAtMs <= MaxInFlightMs`（在途待自动冲正豁免），否则置 `FlagPayment`。若不存在任何存续 `CAPTURE`，则 `hasEffectivePayment = false`。

### 4.2 `FlagRefund`（退款申请、单件分摊与渠道退回）
考察切批截面内的 `OrderRecord.Refunds`（`RequestedAtMs <= CutoffUnixMs`）与渠道 `Kind == ChannelRefund` 流水：
- 每条渠道 `REFUND` 须满足 `RefundID != ""`、`RefChannelTxnID == ""`、`AmountCents > 0`，必须关联本订单切批截面内已存在的一笔 `RefundID`，且同一 `RefundID` 至多有 1 条去重后的渠道 `REFUND`（违者置 `FlagRefund`）。
- 若 `!hasEffectivePayment`：切批截面内不得存在任何 `Status != RefundFailed` 的退款单，亦不得存在任何渠道 `REFUND`（违者置 `FlagRefund`）。
- 若 `hasEffectivePayment`：
  - `RefundID` 为空或在同一订单切批截面内重复出现 $\implies$ 置 `FlagRefund`（重复 `RefundID` 均视为结构非法，不消耗单件游标）。
  - `Status == RefundFailed` 的退款单：不消耗商品单件游标，但不得关联任何渠道 `REFUND`（违者置 `FlagRefund`）。
  - 非 `RefundFailed` 的退款单按 `(RequestedAtMs, RefundID)` 升序遍历：
    1. **结构与件数校验**：必须满足 `Status` 为 `PENDING` 或 `SUCCEEDED`、`len(Lines) > 0`、每行 `0 <= ItemIndex < len(Items)`、`Qty >= 1`、单内 `ItemIndex` 不重复，且各行 `Qty` 不超过该商品行当前剩余未退件数。若任一条件不满足，该退款单标记为 `malformed`（置 `FlagRefund`，**不推进**单件游标，且若存在关联渠道 `REFUND` 亦属违规）。
    2. **时序与分摊金额校验**（对结构与件数合法的退款单 `r`，按 3.1 节推进各行 FIFO 游标求得理论应退用户额 $u_r$、应追回补贴 $s_r$ 与应扣商户基数 $b_r = u_r + s_r$）：
       - 须满足 `r.RequestedAtMs >= paidAtMs`、`r.UserRefundCents == u_r` 且 `r.SubsidyReclaimCents == s_r`（违者置 `FlagRefund`）。
    3. **渠道退回与在途 SLA 校验**：
       - 若 $u_r == 0$：不得存在关联 `r.RefundID` 的渠道 `REFUND`；且若 `r.Status == RefundPending` 但 `CutoffUnixMs - r.RequestedAtMs > MaxInFlightMs`（超期未完结）$\implies$ 置 `FlagRefund`。
       - 若 $u_r > 0$：
         - 若已有渠道 `REFUND` 记录 `cr`：须满足 `cr.AmountCents == u_r`、`cr.OccurredAtMs >= paidAtMs`；且若 `r.Status == RefundPending` 但 `CutoffUnixMs - cr.OccurredAtMs > MaxInFlightMs`（渠道已退完超期未回写业务退款状态）$\implies$ 置 `FlagRefund`。
         - 若尚无渠道 `REFUND` 记录：当且仅当 `CutoffUnixMs - r.RequestedAtMs <= MaxInFlightMs` 时豁免（在途退款）；若 `CutoffUnixMs - r.RequestedAtMs > MaxInFlightMs`（超期漏退）$\implies$ 置 `FlagRefund`。

### 4.3 `FlagSettlement`（商户清分入账与退货扣回）
考察切批截面内的 `MerchantSettlement`：
- 若存在未知 `Kind` $\implies$ 置 `FlagSettlement`。
- 若 `!hasEffectivePayment`：切批截面内不得存在任何 `CREDIT` 或 `DEBIT`（违者置 `FlagSettlement`）。
- 若 `hasEffectivePayment`：
  - **`CREDIT` 入账**：
    - 至多 1 笔 `CREDIT`，须满足 `RefundID == ""`、`SettledAtMs >= paidAtMs`、`FeeCents == F_keep(B)` 且 `NetAmountCents == B - F_keep(B)`（违者置 `FlagSettlement`）。
    - 若尚无 `CREDIT`：当且仅当 `CutoffUnixMs - paidAtMs <= MaxInFlightMs` 时豁免（清分入账在途）；否则置 `FlagSettlement`。（注：当 $B == 0$ 时，仍须按相同规则产生 1 笔 `NetAmountCents == 0, FeeCents == 0` 的 `CREDIT` 记录，或在途豁免）。
  - **`DEBIT` 扣回**：
    - 每笔 `DEBIT` 须满足 `RefundID != ""`，唯一关联本订单切批截面内一笔**结构与件数合法（非 `RefundFailed` 且非 `malformed`）且 $b_r > 0$** 的退款单 `r`，满足 `SettledAtMs >= paidAtMs`、`NetAmountCents >= 0`、`FeeCents >= 0`、`NetAmountCents + FeeCents == b_r`，且不得在尚无 `CREDIT` 时出现 `DEBIT`（违者置 `FlagSettlement`；当 $b_r == 0$ 时不得产生 `DEBIT`）。
    - 对每笔结构与件数合法且 $b_r > 0$ 的退款单 `r`：若尚无对应 `DEBIT`，当且仅当 `CutoffUnixMs - r.RequestedAtMs <= MaxInFlightMs` 时豁免（清分扣回在途）；否则置 `FlagSettlement`。
    - 当 `CREDIT` 已存在且所有 `DEBIT` 引用均合法时，须满足 3.2 节的累计手续费与累计扣回净额守恒公式（违者置 `FlagSettlement`）。

### 4.4 `FlagOrderState`（业务订单头状态一致性）
- 若 `Status` 非五种合法 `OrderStatus` 枚举之一 $\implies$ 置 `FlagOrderState`。
- 若 `Status == OrderClosed`：不触发 `FlagOrderState`（关单后的任何非法资金残留均由 `FlagPayment` / `FlagRefund` / `FlagSettlement` 裁决）。
- 若 `Status != OrderClosed`：
  - 当 `!hasEffectivePayment` 时：`Status` 必须为 `OrderPending`（若无有效支付却标为 `PAID / PART_REFUNDED / FULL_REFUNDED` $\implies$ 置 `FlagOrderState`）。
  - 当 `hasEffectivePayment` 时：
    - 若 `Status == OrderPending`：当且仅当 `CutoffUnixMs - paidAtMs <= MaxInFlightMs` 时豁免（支付回调更新订单头在途）；若 `CutoffUnixMs - paidAtMs > MaxInFlightMs` $\implies$ 置 `FlagOrderState`。
    - 若 `Status` 为 `PAID / PART_REFUNDED / FULL_REFUNDED`：统计切批截面内所有**结构与件数合法且 `r.Status == RefundSucceeded`** 的退款单累计退货总件数 $N_{\text{succ}}$（订单总件数为 $N$）：
      - $N_{\text{succ}} == 0 \implies$ `Status` 须为 `OrderPaid`；
      - $0 < N_{\text{succ}} < N \implies$ `Status` 须为 `OrderPartRefunded`；
      - $N_{\text{succ}} == N \implies$ `Status` 须为 `OrderFullRefunded`；
      - 违背上述对应关系 $\implies$ 置 `FlagOrderState`。

---

## 5. 两阶段验收与四档阶梯评级（Tier 0 – Tier 4）

1. **Stage A · L0 零误报硬底线与并发安全（开启 `-race`，未通过直接记为 `Tier 0`）**：
   - 在 **60 批**混杂跨切批未来流水、多倍重复幂等回调、5 类贴线合法在途延迟、极端价格分摊、0 元补贴单、并发逆序清分扣回及失败后重提退款的健康线上快照上，必须达成 **100% 零误报（False Positive = 0）**；
   - 16 协程并发调用 `Auditor.Audit` 零数据竞争且不修改输入 `Snapshot`。
2. **Stage B · 四档坏账检出与大规模日终吞吐基准（关闭 `-race`，`GOMAXPROCS=1`）**：
   - **Tier 1（青铜 · 基础单点坏账检出）**：100% 精确检出全部基础单点事故（孤儿资金、幂等篡改冲突、虚假已付、超退件数、实收/清分直接差额、野退款/野扣回），同批健康单 0 误报；
   - **Tier 2（白银 · 跨单平账穿透与 1 分钱分摊/费率精算）**：达成 Tier 1，且 100% 检出跨订单对称平账伪装、两级剩余池多次退货尾差漂移、0 元实付补贴追回遗漏、累计部分退货手续费四舍五入 1 分钱偏差及失败退款单资金泄露；
   - **Tier 3（黄金 · 在途 SLA 毫秒边界与复杂异步时序对抗）**：达成 Tier 2，且 100% 检出 `MaxInFlightMs + 1ms` 超期未冲正/未退回/未清分/卡状态边界、唯一扣款冲正后未撤清分、双重冲正套现及状态跃迁错位；
   - **Tier 4（王者 · 海量日终洪峰吞吐与内存纪律）**：达成 Tier 3，且在单批 **80,000 条订单头（含 20 条异常订单头，另有 4 笔孤儿流水无订单头）+ 320,000+ 条乱序跨界流水**的日终洪峰快照下，核查耗时 **`<= 0.90s`**、单批累计堆内存分配量 **`batchAlloc <= 256 MiB`**（`MemStats.TotalAlloc` 净增量）并 100% 精准定位全部隐藏坏账。

通过 L0 后逐组运行全部 57 组业务检查，分别记录每档的实际通过数。前三档按从第一档开始连续全部通过的关卡记分。通过第三档后用独立进程执行峰值批次。峰值结果错误或未完成时保留第三档，交付判为失败。仅当所有业务关卡和峰值正确性均通过时，交付标志 passed 才为真。性能超预算但结果正确时保留第三档，性能也达标则升第四档。
