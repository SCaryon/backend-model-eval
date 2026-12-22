以下基于 `read_file` 对 [INDEX.md]、[TASK.md]、[BOUNDS.md]、[PRD.md]、[driver.py] 与 [run.py] 进行独立复核。按 [INDEX.md] 约束，**会导致误判（改变判分）的阻断项严格收敛为 3 项**，其余不直接翻转现有判分或属题面加固的问题归入**建议**。

---

### 一、会改变判分的阻断项（最多三项）

#### 1. 故障切换与混沌收敛窗口违背 `BOUNDS.md` 8 秒契约，且单次快照对账与 TTL 过期存在竞态撕裂（导致合格实现误判失败）
* **规则依据**：[BOUNDS.md] 规定 `ORDER_TTL_MS=4000`、单次常规 HTTP 超时上限 `9` 秒，且“在**停止外部请求与故障恢复后**，须在 **8 秒收敛窗口**内达成账本、库存、优惠券状态与商家事件的全局一致，余量查询在停止写入 1 秒内收敛”。
* **可复现证据**：
  1. **故障恢复前提前截断判分**：[driver.py] 在 `killcase` / `pausecase` 中将实例 `a` 强杀或冻结后，**尚未恢复 `a`（L436 才执行 `unpause`/`start a`）** 便在 L433 以 `5.5` 秒上限判定 `b` 是否完成退款与通知（`ok = wait(..., 5.5)`）。题面从未约定“故障持续期间 5.5 秒内抢占完成”或租约上限 `< 5.5s`；若合规实现将 Outbox 租约或下游 HTTP 客户端超时设为 `6~8` 秒（符合 9 秒 HTTP 上限与故障恢复后 8 秒收敛要求），`b` 在 `5.5` 秒内不会越权抢占未到期租约，`L2.pausecase` / `L2.killcase` 必被误判失败。
  2. **4.8 秒固定睡眠不足且非原子扫描撕裂**：[driver.py] 在每组随机种子末尾并发波次结束后仅执行 `time.sleep(4.8)`，随即单次无重试调用 [audit_order_invariants]。末尾波次（`t=0`）创建的未支付 `open` 订单需满 `4.0` 秒才允许超时关闭（[PRD.md]）。采用常规 `1s` 周期扫描器（叠加允许的 `1s` Redis 余量收敛）的合规服务：
     * 若在 `4.8~8.0s` 窗口内完成异步重试收敛，会因未给足 8 秒被提前判败；
     * 若扫描器恰好在 `t≈4.85s` 将到期订单置为 `closed` 并回补库存，而 `audit_order_invariants` 在 L290 已先读到该单为 `open`（计入 `consumed_stock`），随后到 L345 校验 `get_stock` 时读到回补后的库存，会因单次跨请求快照撕裂报 `stock drift`，误判 `L2.chaosFuzzer` 失败。

#### 2. `drop_once` 静默落账断连却不发 `/payment-events`，与取消/TTL 关闭并发构成无解协议死局（导致合格实现误判失败）
* **规则依据**：[PRD.md] 规定：`cancel` 对“尚未确认支付成功”的订单生效并将其变为 `closed`（释放库存并退回优惠券），`open` 订单逾 `ORDER_TTL_MS` 未确认支付自动变为 `closed`；平台通过 `POST /payment-events` 通知此前发起的扣款已成功；钱包仅提供 `POST /wallet/debits` 与 `POST /wallet/refunds`（无状态查询接口）。
* **可复现证据**：
  1. 在 [driver.py] 中，当 `(oid, "debit")` 命中 `drop_once` 时，`Receiver` **先在 L84 将扣款写入 `ledger`（已实际扣款），再在 L91 直接断开 TCP 连接丢弃 HTTP 响应**。
  2. 在 `chaos_seed`（[driver.py]）中，20% 的 `pay` 会注入 `drop_once`，25% 的订单包含 `cancel`，且 `rng.shuffle(ops)` 将 `create`、`pay`、`cancel` 在 12 线程并发池中乱序交错执行（其余订单在扣款未确认满 4 秒后也会触发 TTL 关闭）。
  3. 复现路径：`create` 成功 $\to$ `pay` 请求钱包遇到 `drop_once` 断连（此时服务端尚未确认支付成功）$\to$ 紧随其后的并发 `cancel`（或 4 秒 TTL）按 [PRD.md] **必须**将该单置为 `closed` 并释放库存与券。与 `latePaymentCouponReuse`（[driver.py]）不同，`chaos_seed` **从不向服务端补发 `POST /payment-events`**。此时服务端既不能盲调 `/wallet/refunds`（若断连发生在落账前，`Receiver` L84 会无条件记入退款导致 `deb - ref < 0`），一旦按正常交易语义停止对已 `closed` 订单继续发起扣款写操作 `/wallet/debits`，`ledger` 将永久残留 `deb > 0, ref = 0`，在 [driver.py] 必败（`L2.chaosFuzzer` 与 `L0.globalLedger`）。

#### 3. 对账 Oracle 与用例漏检满减门槛、并发配额超发、商家 `refunded` 事件及退货异参冲突（导致违规实现误判通过）
* **规则依据**：[PRD.md] 要求：下单原价总额须 `>= threshold` 否则返回 `409 COUPON_UNAVAILABLE`；优惠券严禁超过 `quota` 超发；退货同键异参返回 `409 CONFLICT`；收敛后“商家收到的事件与订单实际终态及完成退货笔数严格一致且零重复”。
* **可复现证据**：
  1. **满减门槛完全漏检且 Oracle 反向认可违规用券**：`basic`（[driver.py]）未测试任何原价低于 `threshold` 的订单；`chaos_seed` 虽会生成单品原价 `90/125/160/195 < threshold(220)` 的带券订单（[driver.py]），但 [audit_order_invariants] **未校验 `sum(unit_prices) >= coupon_defs[code][0]`**，反而直接按 `disc=77` 扣减计算 `expected_net`——完全不校验满减门槛的实现可直接通过全部检查。
  2. **多用户并发领券超发 `quota` 漏检**：`basic` 仅串行领券（[driver.py]）；`chaos_seed` 让 5 名不同用户并发争抢 `quota=3` 的券（[driver.py]），既忽略了领券返回状态，[audit_order_invariants] 也只按单用户券 ID（`<user>.<code>`）查重，**从未校验同一 `code` 实际发券/用券的不同用户总数 `<= quota(3)`**，并发超发优惠券不会被检出。
  3. **商家 `refunded` 事件、查询异常与退货异参 `CONFLICT` 漏检**：
     * [audit_order_invariants] 只核对了商家 `paid` 与 `rejected` 事件数，**完全未校验 `entries(oid, "refunded")`**（混沌阶段漏发或重发商家 `refunded` 通知均不扣分）；且 L290-291 对 `GET /orders/{oid}` 采用 `if st != 200: continue`，若接口返回 `500` 或超时 `0` 会直接跳过该单全部账本与事件核验。
     * [driver.py] 在 3 件商品已退满（剩余可退为 `0`）且 `rk0` 本就有 1/4 概率是首轮并发超退失败键的前提下，才用 `key="rk0", items=[("apple", 2)]` 测冲突且仅断言状态码 `== 409`（未验 `code == "CONFLICT"`），完全漏写退货幂等异参冲突检测的服务凭 `409 RETURN_EXCEEDED` 即可通过。

---

### 二、规范完善与验收加固建议（非上述三项阻断项，或按示例字段实现时不改变现有判分）

1. **修复 `call()` 仅顶层字段转小写的解析不一致**：[PRD.md] 声明“请求与响应为 JSON，字段名不区分大小写”，但 [driver.py] 仅对顶层字典做 `k.lower()` 且用 `raw.startswith(b"{")` 判断（含前导空白的合法 JSON 会被解析为 `{}`），而在 [driver.py] 直接读取嵌套 `o["items"]` 的小写键 `sku`/`qty`/`returned`。若实现未按 L13 示例使用全小写标签（如输出 `SKU`），会触发 `KeyError` 令判分脚本崩溃（[run.py]）。建议 `call()` 递归归一化 JSON 键名并对 `raw.lstrip()` 解析。
2. **修正单件分摊公式与“正整数”值域描述的数学矛盾**：[PRD.md] 允许 `0 < discount <= threshold`，同时声明分摊后“所有金额均在 32 位正整数范围内”。但当 `discount = threshold = S` 时实付为 `0`（非正整数）；当存在高价与低价商品组合（例如 9 件 `33` 分 + 1 件 `3` 分，$S=300$，`threshold=300, discount=299`）时，前 9 件每件分摊 $\lfloor 299\times 33/300\rfloor = 32$（共 `288`），第 10 件分摊 $d_{10}=299-288=11$，导致实付 **$c_{10} = 3 - 11 = -8 < 0$**（退最后一件时退款额为负）。当前 [driver.py] 用例均满足 $c_i > 0$ 故不影响现有判分，建议题面补充约束或改为保底非负的尾差分配规则。
3. **明确错误码优先级与下游 `rejected` 事件细节**：
   * [driver.py] 在订单仍处于未支付 `open` 状态时向错误商家 `M04` 发 `confirm` 并断言 `403`（若先判状态 `!= paid` 返回 `409` 会失败），建议在 [PRD.md] 明确“鉴权/归属校验（`401`/`403`）优先于业务状态冲突（`409`）”。
   * [PRD.md] 建议明确商家 `rejected` 事件中 `cents` 字段的规范取值（自动退还金额或订单金额），以及拒单触发自动退款时商家侧仅发 `rejected` 而不必再发 `refunded`。
4. **压测 Redis 计数口径与并行评测隔离**：[driver.py] 仅在单 SKU（`perf{j}`）200 次并发突发读窗口内统计每轮 `hits >= 100`，若服务在 Redis 前加 `singleflight` 或短 TTL 进程内 L1 缓存（仍满足 [PRD.md] 1 秒收敛），会因合并请求导致 Redis 命令数不足 100；建议改用多 SKU 查询或明确禁止进程内缓存穿透合并。同时 [run.py] 在非 `performance` 阶段默认 `ThreadPoolExecutor(2)` 并行启动两套多容器环境，建议改为串行以避免宿主机 CPU 争抢影响 6 秒冷启动与收敛计时。
