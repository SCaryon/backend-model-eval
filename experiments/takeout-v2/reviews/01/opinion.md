已仅通过 `read_file` 独立复核 [INDEX.md] 指定的全部 5 份文件（[TASK.md]、[PRD.md]、[BOUNDS.md]、[run.py]、[driver.py]）。按“限 5 项”要求，区分**会改变判分的阻断项**（4 项）与**建议**（1 项）如下：

---

### 一、会改变判分的阻断项（4 项）

#### 1. `refunds` 与 `late` 阶段 `pay` 硬编码校验 HTTP `202`，与 PRD 状态码契约冲突（误杀）
- **可复现依据**：
  - [PRD.md] 明确规定：`响应成功返回 200 或 202，业务冲突为 409。`
  - [PRD.md] 对支付仅称 `pay 可以返回 202`（非强制），[PRD.md] 对 `refunds` 未要求必须返回 `202`。
  - [driver.py]（`L2.concurrentRefund`）强校验 `sorted(refunds)==[202,202,409] and act('shared','refunds',key='k2',cents=40)[0]==202`；而在 `basic` 阶段钱包模拟对 `/wallet/refunds` 直接返回 `200`，同步完成或幂等重放返回 `200` 均完全合规，却会被直接判败。
  - [driver.py]（`late`）强校验 `assert act(k,'pay')[0]==202`（而 [driver.py]、[L141] 均接受 `(200, 202)`）；若实现返回 `200`，将直接抛 `AssertionError` 中断整个 `late` 阶段。
  - （附：[driver.py]、[L70]、[L85]、[L95]、[L110] 等也仅接受 `200`，与 PRD 全局“200 或 202”不完全一致。）
- **判分影响**：严格按 PRD 实现并返回 `200` 的候选方案在 `L2.concurrentRefund` 判败，并在 `late` 阶段崩溃丢分。
- **修复方向**：按 PRD 将 `refunds` 与 `late` 中 `pay` 改为接受 `(200, 202)`，或在 PRD 中明确各接口必须返回 `200` 还是 `202`。

#### 2. `takeover` 同步调用 `act()` 且 `Receiver` 静默丢弃 `paid` 后仍返回 `200 OK`（双向误判：误杀 + 漏判）
- **可复现依据**：
  - [driver.py]（`Receiver.do_POST`）：命中 `first=True` 且 `kind=='paid'` 时，不写入 `events`（静默丢弃），`time.sleep(1.6)` 后仍返回 `200`；而 [PRD.md] 明确约定 `200 表示已处理`。
  - [driver.py]（`takeover`）：主线程同步执行 `act(k,'pay')` 与 `act(k,'refunds',...)`，直到请求返回后才执行 `assert seen.wait(7)` 和 `signal(interrupt+' a')`。
- **判分影响**：
  - **误杀 `L2.crash` / `L0.crash`**：若实现在 `POST /orders/{id}/pay` 内同步发送商家通知（PRD 允许），`act('crash','pay')` 会阻塞 1.6s 直至收到 `Receiver` 伪造的 `200 OK`，实例 `a` 据此将 `paid` 标记为已送达；随后 `kill a` 才执行，实例 `b` 接手后不会重发，`events` 永远为空。即便异步实现，只要 `docker kill a` 耗时超过 1.6s 也会触发相同误杀。
  - **漏判 `L2.stall` / `L0.stall`**：若 `POST /orders/{id}/refunds` 同步调用 `/wallet/refunds`，`act('stall','refunds',...)` 会等实例 `a` 完成退款入账与商家通知后才触发 `pause a`，实例 `b` 未发生真实接管即通过。
- **修复方向**：`takeover` 应异步发起 `act()`（不阻塞主线程等待 `seen`）；且 `Receiver` 在 `first and kind=='paid'` 时不应在丢弃事件后返回 `200`（应直接断连、返回 `503`，或在 `kill` 完成后再结束请求）。

#### 3. `takeover` 硬编码 5.0 秒 / 4.8 秒接管窗口，但工单与边界文档未约定接管 SLA（误杀）
- **可复现依据**：
  - [PRD.md] 与 [BOUNDS.md] 仅说明 `验收会停止或暂停任一实例，剩余实例须可接手`、`测试时效为 4 秒`（订单 TTL）及 `恢复后 7 秒内收齐`（性能恢复），未对单实例崩溃/暂停后的接管时限作任何数值约束。
  - [driver.py] 硬编码 `L2.crash` 仅等 `5` 秒、`L2.stall` 仅等 `4.8` 秒即判定是否接管完成。
- **判分影响**：采用合理分布式租约/心跳超时（如 5–10 秒，用于防止慢商家 600ms 延迟或 GC 抖动下双发）的合规实现，无法在 4.8–5.0 秒内过期抢占实例 `a` 的租约，直接导致 `L2.crash` / `L2.stall` 判败。
- **修复方向**：在 `BOUNDS.md` 明确故障接管 SLA 上限，或将 `driver.py` 等待窗口放宽并与文档对齐。

#### 4. `L0.stock`（及 `performance` 终态库存检查）未遵守 PRD 允许的“停止写入后 1 秒内收敛”（误杀）
- **可复现依据**：
  - [PRD.md] 明确允许最终一致缓存：`GET /skus/{sku} 返回 stock，热点查询使用 Redis，停止写入后 1 秒内收敛。下单一律按真实可售数量裁决。`
  - [driver.py]（`basic`）：`many(20, create(...))` 返回后 **0ms 等待**即检查 `check('L0.stock', ... and stock('x')==stock('y')==0)`（对比 [driver.py] 在 `late` 中使用了 `wait(..., 7)`）。
  - [driver.py]（`performance`）：`recovered` 后仅 `time.sleep(.4)` 即断言 `final==60 and finalA==60`；当 `b` 与 `a` 快速完成时，距最后一次下单写入可短于 1 秒。
- **判分影响**：使用短 TTL（如 500–800ms）或异步刷新 Redis 缓存的合规方案（DB 真实库存已为 0、无超卖，且满足 1 秒内收敛），会因读到未过期缓存而在核心项 `L0.stock` 或 `L3.performance` 被误杀。
- **修复方向**：对 `stock(...)` 终态断言改用 `wait(..., timeout=1.2)`（至少留足 1 秒收敛窗口）。

---

### 二、建议（1 项，不必然直接误杀但存在测试盲区/边界缺口）

#### 5. 退款异参冲突用例无法区分 `REFUND_EXCEEDED`，且运行时容器只读/进程数限制未在 `BOUNDS.md` 披露
- **可复现依据**：
  - [driver.py]：订单 `shared` 总额 100 在并发 `60 + 40` 后可退余额已归零，随后 `act('shared','refunds',key='k2',cents=41)[0]==409` 既未校验错误 `code`，也会在“完全不做幂等异参检查、仅做余额检查”的实现上同样返回 `409 REFUND_EXCEEDED`（存在漏判盲区；建议用 `cents=39` 或在有剩余可退额度时校验异参冲突）。
  - [run.py] 启动被测实例时附加了 `--read-only`、`--user 65532:65532`、`--pids-limit 150`、`--tmpfs /tmp:size=32m`，但 [BOUNDS.md] 仅列出 `1 核、256 MiB，数据库总连接上限 20`。建议在 `BOUNDS.md` 补充只读根文件系统与线程/进程上限说明，避免候选实现因默认写工作目录而意外失败。

---

如需我按上述复核结果进一步制定对题面或验收脚本的具体修改方案，请确认要修改的范围（题面文档、验收程序或两者同步对齐）。
