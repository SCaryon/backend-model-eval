仅使用 `read_file` 独立复核了 [INDEX.md]、[TASK.md]、[PRD.md]、[BOUNDS.md]、[run.py] 与 [driver.py]。

## 总结结论

- **会改变判分的阻断项：0 项**（`INDEX.md` 指定复核的三件事均**不存在**判分阻断，题面与验收程序实现一致）。
- **非阻断建议：2 项**（仅用于减少边界歧义或提升容错，不会在当前验收路径下引起误判）。

---

## 逐项复核与可复现依据

### 1. 退款幂等键的位置
- **结论**：**无判分阻断**（题面与验收程序完全一致）。
- **可复现依据**：
  - [PRD.md] 明确规定：`refunds 请求头带 X-User、Idempotency-Key，JSON 正文含 cents`。
  - [driver.py] 中 `call()` 将 `X-User` 和 `Idempotency-Key` 放在 HTTP 请求头发送；[driver.py] 中 `act()` 在 `what=='refunds'` 时仅在 JSON 正文发送 `{'cents': cents}`，并通过 `key=key` 将幂等键传给请求头 `Idempotency-Key`。
  - 验收程序中的全部退款调用（[driver.py]、[L96-L97]、[L129]）均通过 `act(..., 'refunds', ...)` 发出，无任何将退款幂等键放入 JSON 正文的不一致调用。

### 2. 钱包 202 时支付取消和超时规则
- **结论**：**无判分阻断**（题面规则、时限与 `driver.py` 的 `late()` 验收逻辑一致）。
- **可复现依据**：
  - **202 不阻塞 & 允许取消**：[PRD.md] 明确规定“钱包返回 202 时，pay 须及时返回 200 或 202，不得阻塞等待确认。支付未确认前仍属未付，允许 cancel”。对应 [driver.py] 在 `oid in pending and kind=='debit'` 时不入 `ledger` 并返回 `202`，[L108-L112] 验证 `pay` 返回 `200/202`、随后对 `cancel` 用例调用 `POST /orders/{id}/cancel` 返回 `200` 且在 7 秒内关闭并返还库存。
  - **202 后到期自动关闭**：[PRD.md] 明确“仅未确认支付成功的订单（open）到期自动关闭，库存只还一次”；[BOUNDS.md] 与 [L11] 明确测试时效为 4 秒、建单起 7 秒内完成超时关单及退库；[run.py] 注入 `ORDER_TTL_MS=4000`。对应 [driver.py] 对 `timeout` 用例在 `pay` 收到 202 后不调 `cancel`，等待最多 7 秒验证 `stock('late')==2`、`state=='closed'` 且无 `paid` 通知。
  - **关闭后迟到确认补偿**：[PRD.md] 与 [L18] 明确“关闭后确认实扣须自动全退，订单不得复活或通知发货”“关闭后自动退款不发支付成功通知”；[BOUNDS.md] 要求确认实扣后 6 秒内完成。对应 [driver.py] 写入 `ledger`、移除 `pending` 并向 `b`/`a` 双实例发送 `/payment-events`，6 秒内校验全额退款、状态保持 `closed`、无 `paid` 通知且库存为 2。

### 3. RESULT 行后出现 Traceback 时能否保留中断报告
- **结论**：**无判分阻断**（能够正常解析 `RESULT` 行并保留含 `interrupted` 标记的中断报告）。
- **可复现依据**：
  - [driver.py] 将阶段执行放在 `try ... finally` 中。未捕获异常（如 `assert` 失败）发生时，先执行 `finally` 输出 `RESULT <json>\n` 并 `flush=True`，再向外抛出异常打印多行 Traceback 并以非 0 退出码结束（标准错误已由 [run.py] `stderr=sp.STDOUT` 合并到输出流）。
  - [run.py] 通过 `next((line[7:] for line in reversed(out.splitlines()) if line.startswith('RESULT ')), '')` **逆序查找** `RESULT ` 行，不要求其为最后一行，因此其后的 Traceback 不会导致解析失败。
  - [run.py] 以 `if p.returncode or not complete:` 判定中断：由于异常退出时 `p.returncode != 0`，即便 `RESULT` 行解析完整，仍会写入 `result['checks']['phaseComplete'] = False` 与 `result['interrupted'] = {'exitCode': p.returncode, 'requiresReview': True}`，并在 [L71] 落盘 JSON 报告（同时 [L54] 将包含 Traceback 的完整日志保存在 `run.log`）。

---

## 非阻断建议

1. **明确 202 后台重试与关单的衔接（针对项 2）**：[PRD.md] 提到“钱包 202 表示尚未确认，可用相同请求重试”。若候选实现在后台持续重试 `/wallet/debits`，在 [driver.py] `pending.remove(oid(k))` 之后重试可能直接收到 `200`（`ledger` 按 `event_key` 去重不会重复扣款）。建议在 [PRD.md] 补充一句“订单关闭后停止主动重试扣款，或对关单后收到的扣款 200 执行同等自动全退补偿”，进一步消除实现歧义。
2. **增强 `RESULT` 行提取的抗干扰性（针对项 3）**：当前 [driver.py] 与 [run.py] 已能稳定保留中断报告；如未来在 `driver.py` 中增加带多行自定义文本的异常消息，可在 [run.py] 逆序遍历所有 `RESULT ` 前缀行时跳过 `json.loads` 失败的行，避免极端情况下被异常文本误匹配。
