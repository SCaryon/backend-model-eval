已仅通过 `read_file` 独立复核 [INDEX.md] 指向的 5 个文件（[TASK.md]、[PRD.md]、[BOUNDS.md]、[run.py]、[driver.py]）。

按 [INDEX.md] 要求聚焦会引起误判的关键问题（共 5 项），区分**会直接改变判分的阻断项**与**建议项**如下：

---

### 一、阻断项（会直接改变判分或导致验收程序异常）

#### 1. `POST /orders/{id}/refunds` 的 `Idempotency-Key` 传参位置未在 PRD 中明确区分 Header / Body，与 `driver.py` 强耦合
- **依据**：
  - [PRD.md] 对下单明确区分了请求头和正文：`POST /orders 请求带 X-User、Idempotency-Key，正文含 merchant 与 items 数组`。
  - [PRD.md] 对退款却将两者并列，未说明位置：`refunds 携带 Idempotency-Key 和 cents，每单独立，多笔退款可并发。`
  - [driver.py] 与 [driver.py] 中，`act(..., 'refunds', key=..., cents=...)` 仅将 `Idempotency-Key` 放在 HTTP Header，JSON Body 仅传 `{"cents": cents}`。
- **可复现误判路径**：若答题方按字面将 `Idempotency-Key` 与 `cents` 一并从 JSON Body 解析，`basic` 中的 `L2.concurrentRefund`、`L0.refunds`、`L1.refundConflict`、`L1.refundExceeded` 及 `takeover` 中的 `L2.stall`、`L0.stall` 会全部失败。
- **修复方向**：在 [PRD.md] 明确写出 `refunds 请求头带 X-User、Idempotency-Key，正文含 cents`。

#### 2. `late()` 对“钱包 202 时 `pay` 必须非阻塞返回”及“202 在途订单允许 `cancel`”存在隐性强制要求，与 PRD 宽松表述冲突
- **依据**：
  - [PRD.md] 使用允许性措辞 `pay 可以返回 202，重试不得二次扣款。cancel 只对未付订单生效，可重复。`；[PRD.md] 写明 `钱包 202 表示尚未确认，可用相同请求重试`。
  - [driver.py] 的 `late()` 在调用 `act(k, 'pay')` 前先将订单加入 `pending`（使 `/wallet/debits` 持续返回 `202`），且**只有在 `act(k, 'pay')` 返回、并且订单经 `cancel` 或超时进入 `closed` 后**，才执行 `pending.remove(oid(k))` 并推送 `/payment-events`。
  - 对 `k='cancel'`，[driver.py] 在确认已发出扣款请求（202 在途）后立即执行 `assert act(k,'cancel','b')[0]==200`。
- **可复现误判路径**：
  1. 若答题方将“可以返回 202”理解为可选、在 `POST /orders/{id}/pay` 内同步重试钱包直至 200 确认，将与测试桩死锁直至 [driver.py] 9 秒超时返回 `0`（或 4 秒超时关单返回 `409`），触发 `assert act(k,'pay')[0] in (200,202)` 失败；
  2. 若答题方将已发起扣款（202 在途）的订单视为不可取消而返回 `409`，会触发 `assert act(k,'cancel','b')[0]==200` 失败，直接中断 `late` 阶段。
- **修复方向**：在 [PRD.md] 明确“钱包返回 202 时 `pay` 须及时返回（200/202）而不阻塞等待确认；支付未确认前仍属未付状态，允许 `cancel`”。

#### 3. `driver.py` 发生断言失败时，`run.py` 的 `RESULT` 解析会因尾部堆栈抛 `JSONDecodeError` 崩溃，吞掉 `interrupted` 兜底报告
- **依据**：
  - [run.py] 以 `stdout=sp.PIPE, stderr=sp.STDOUT` 将标准输出与错误输出合并为 `out`。
  - [driver.py] 将 `print('RESULT '+json.dumps(...))` 放在 `finally:` 中；当阶段内任意 `assert`（如 [driver.py]、[driver.py]）失败时，Python 先执行 `finally` 打印 `RESULT {...}`，再将 `Traceback ...` 输出到 `stderr`（紧随其后）。
  - [run.py] 直接执行 `json.loads(out.split('RESULT ')[-1])`，未截断至行尾。
- **可复现误判路径**：任意阶段触发 `assert` 失败时，`out.split('RESULT ')[-1]` 包含后续 `Traceback`，`json.loads` 必抛 `json.JSONDecodeError`，导致 [run.py] 原本设计的 `phaseComplete=False`、`interrupted` 标记及结果 JSON 写入全部失效，并在批量执行时中断整个进程。
- **修复方向**：在 [run.py] 仅解析 `RESULT ` 所在单行（例如 `out.split('RESULT ')[-1].splitlines()[0]`）。

---

### 二、建议项（术语歧义或验收覆盖缺口）

#### 4. “未确认成功的订单到期自动关闭”存在“支付确认”与“商家 `confirm` 接单”的术语重载风险
- **依据**：
  - [PRD.md] 写明 `未确认成功的订单到期自动关闭，库存只还一次`，而 [PRD.md] 同时使用 `confirm` 表示商家确认接单。
  - [driver.py] 的 `takeover(stall)` 订单在已支付但未 `confirm` 状态下暂停超过 5 秒（大于 `ORDER_TTL_MS=4000`）；[driver.py] 的 `performance` 订单均仅 `pay` 不 `confirm`。
- **建议**：将 [PRD.md] 改为“未确认支付成功的订单（`open` 状态）到期自动关闭”，避免误将 `paid` 未接单订单纳入 TTL 关单导致 `takeover`/`performance` 误败。

#### 5. 题面部分显式要求在验收中未被检验（存在漏判/放水而非误杀）
- **依据**：
  - [BOUNDS.md] 要求 `支持 SIGTERM 停止接单和排空`，但 [run.py] 与 [driver.py] 仅使用 `kill`（SIGKILL）与 `pause`，未覆盖 `SIGTERM`。
  - [PRD.md] 要求 `字段名不区分大小写`、[PRD.md] 要求 `菜品顺序不影响内容`，而 [driver.py] 与 [driver.py] 仅发送小写字段与固定顺序菜品。
- **建议**：按需在 `basic`/`takeover` 中补齐对应断言，或在题面中降级/移除未测要求，保持题面与判分口径一致。

---

当前未做任何文件修改。如需按上述方案修改 [PRD.md]、[run.py] 或 [driver.py]，请确认需要落地的条目。
