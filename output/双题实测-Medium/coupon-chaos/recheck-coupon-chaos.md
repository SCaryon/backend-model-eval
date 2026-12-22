基于仅使用 `read_file` 对 [INDEX.md]、[TASK.md]、[BOUNDS.md]、[PRD.md]、[driver.py] 与 [run.py] 的独立复核结论如下：

## 总体结论

* **会改变判分的阻断项**：**无**。针对 [INDEX.md] 指定的 5 个定向复核点，题面约束、测试驱动与判分逻辑均一致，未发现会导致合规实现被误判失败的阻断项。

---

## 定向复核依据

### 1. 每组库存范围（无阻断项）
* **混沌 5 组随机种子**：在 `chaos` 中（[driver.py]），种子 `(101, 102, 103, 104, 105)` 各自使用独立 SKU `s{seed}_{0..3}`，每件初始库存 `n = 18`、价格 `90 + i * 35`；每组 24 笔订单、每单选 1–3 个 SKU 且每项数量 1–2，用于自然触发余量竞争与 `OUT_OF_STOCK`。
* **其他阶段库存**：`basic` 使用 `apple=30`、`pear=1`、`zero=0`（[driver.py]）；`chaos` 前置边界测试使用 `last1=1`、`reuse_sku=4`、`fo_sku=10`（[driver.py]）；`performance` 每轮 `perf{j}` 初始化 `100`、发送 40 笔各 1 件订单后核对剩余 `60`（[driver.py]）。
* **对账口径一致**：`audit_order_invariants` 仅对 `state != "closed"` 计入 `consumed_stock[s] += q`（[driver.py]），与 [PRD.md] 中取消/`closed` 返库、退货与拒单不返库的规则完全一致。

### 2. 收敛时限（无阻断项）
* **冷启动就绪**：[BOUNDS.md] 要求 6 秒内双就绪，`main` 中 `wait(..., 6.0)` 对齐（[driver.py]）。
* **余量查询收敛**：[BOUNDS.md] 与 [PRD.md] 要求停止写入 1 秒内收敛；`driver.py` 实际等待窗口为 `1.2` 秒（[driver.py]、[driver.py]）和 `1.5` 秒（[driver.py]），均宽松于约定阈值。
* **混沌与压测收敛**：`BOUNDS.md` 规定 `ORDER_TTL_MS=4000`（[run.py]）与 8 秒收敛窗口；`driver.py` 在故障恢复与 `dropped_debits` 回调后均使用 `8.0` 秒窗口（[driver.py]、[driver.py]、[driver.py]、[driver.py]），而 `5.0` 秒的 `BeforeRecovery` 仅记录在 `metrics` 中不参与判分（[driver.py]）。

### 3. 断连后回调（无阻断项）
* `Receiver.do_POST` 在命中 `drop_once` 时，若 `kind == "debit"` 且未处于 `pending_debits` 阻断状态，会将 `oid` 加入 `dropped_debits`，写入 `ledger` 后不回包直接关闭连接（[driver.py]）。
* 在每组种子并发波次结束后，测试驱动会将 `dropped_debits.intersection(seed_orders)` 对应的订单补发 `POST /payment-events` 并重新计时 `deadline = clock() + 8.0`（[driver.py]）。
* 无论服务端通过自身的 `event_key` 重试拿到 `200 {}`，还是等待 `/payment-events` 推进状态（含对已 `closed` 订单的迟到扣款执行自动退款），均符合 [PRD.md] 约定，不会引发误判。

### 4. 领券配额（无阻断项）
* [PRD.md] 规定单用户对同一 `code` 至多持有一张、同用户重复领取幂等返回 `200`、配额领完返回 `409 COUPON_UNAVAILABLE`。
* `L1.couponQuota` 验证超配额返回 `409 COUPON_UNAVAILABLE`（[driver.py]）；`L2.claimQuota` 验证 `quota=3` 时 16 个不同用户并发领取得到 3 个 `200` 与 13 个 `409`（[driver.py]）；`L2.concurrentClaim` 验证 `quota=1` 时同一用户 `ub` 并发 30 次领取全部返回 `200`（[driver.py]）。
* `chaos` 5 组种子中 `quota=3` 由 5 个用户并发领取，未领到券的订单在下单时失败，`audit_order_invariants` 会跳过 `404` 且无下游记录的订单（[driver.py]）。

### 5. 退货重放（无阻断项）
* `L2.remainderReturns` 验证了 3 件商品并发 4 次退货（不同 `Idempotency-Key`）仅 3 次成功、1 次 `409`，以及同一 `Idempotency-Key` 同参重放返回 `200/202`、异参返回 `409`（[driver.py]），`L0.remainderExact` 验证分摊退款金额排序为 `[66, 67, 67]`（[driver.py]）。
* `chaos` 5 组种子中对同单同 `r{r_idx}` 生成成对的同参退货请求并随机打乱执行（[driver.py]）；`exec_step` 不校验单步 HTTP 状态码，最终仅由 `audit_order_invariants` 核对订单 `returned` 件数、钱包净扣款及 `refunded` 商家事件金额集合，不存在因并发乱序导致的重放误判。

---

## 非阻断建议（不影响判分公正性）

1. **P99 统计口径表述**：`performance` 中每轮健康下单样本为 20 笔（`b`），`p99 = max(v for _, v, _ in b)` 取的是 20 个样本的最大值（[driver.py]）。在 20 样本量下最近秩即第 20 个，但如后续调整样本量，建议改用按分位数索引计算以避免与 [BOUNDS.md] 的 `P99` 表述产生歧义。
2. **乱序 `pay` 丢包标记残留**：`chaos` 5 组种子中因 `rng.shuffle(ops)` 可能出现 `pay` 先于 `create` 执行并返回 `404` 的情况，此时 `(oid, "debit")` 会留在 `drop_once` 中不被消耗，但同一订单只有一次 `pay`，不会进入 `dropped_debits` 也不影响 `audit_order_invariants`。如需保持测试状态干净，可在每组种子结束后清空 `drop_once`。
