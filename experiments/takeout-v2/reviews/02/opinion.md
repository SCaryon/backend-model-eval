基于对 [INDEX.md]、[TASK.md]、[PRD.md]、[BOUNDS.md]、[run.py] 与 [driver.py] 的独立只读复核，按 `INDEX.md` 要求聚焦可能引起误判的关键问题（共 5 项，其中 4 项为会改变判分的阻断项，1 项为建议）。

---

### 一、会改变判分的阻断项（4 项）

#### 1. `L0.auth` 在未支付（`open`）订单上测 `confirm` 越权，未约定 `403` 与 `409` 优先级（可能误杀合格实现）
- **可复现依据**：
  - [driver.py]：L71 创建订单 `shared`（状态为 `open`），L74 才执行 `pay`；但 L73 已调用 `act('shared','confirm',m='M04')[0]==403` 作为 `L0.auth` 的判定条件。
  - [PRD.md]、[PRD.md]、[PRD.md]：分别规定“业务冲突为 409”“确认或拒单校验 X-Merchant，非归属 403”“`confirm` 仅作用于已支付待处理订单”，但未规定同时违反归属（403）与状态（409）时的返回优先级。
- **判分影响**：先检订单状态（`open != paid` → 返回 `409`）再检商户归属的合规实现，会在 L73 返回 `409`，直接导致核心项 `L0.auth` 判负。
- **修正方案**：将 `confirm` 的 `403` 越权用例移至 `pay` 完成后执行，或在 `PRD.md` 中明确“身份与归属校验（401/403）必须先于业务状态校验（409）”。

#### 2. `L1.atomic` 跨实例读库存未给 1 秒收敛窗口，与题面承诺冲突（可能误杀合格实现）
- **可复现依据**：
  - [PRD.md] 与 [BOUNDS.md]：明确规定 `GET /skus/{sku}` 使用 Redis，“停止写入后 1 秒内收敛”“余量以最后一次变更后 1 秒内收敛为准”。
  - [driver.py]：L68 向实例 `a` 初始化 `sku('one', 1)`，L70 无等待直接调用 `stock('one')==1`（读实例 `b`）；对比同文件 `L0.stock`（[driver.py]）与 `performance`（[driver.py]）均使用了 `wait(..., 1.15)`。
- **判分影响**：采用异步刷新 Redis（1 秒内收敛）而非写穿/同步失效的实现，在 `PUT /admin/skus/one` 后立即跨实例查询可能未收敛，导致 `L1.atomic` 误判失败。
- **修正方案**：[driver.py] 改为 `wait(lambda: stock('one') == 1, 1.15)`。

#### 3. `run.py` CLI 无法运行 `candidate` 模式，且 `driver.py` 硬 `assert` 会导致整阶段丢失判分结果
- **可复现依据**：
  - [run.py] 通过 `tuple(x.split(':'))` 将命令行参数中的 `binary` 以 `str` 传入 `trial()`，而 [run.py] 调用 `binary.read_bytes()`、[run.py] 调用 `binary.parent`，命令行执行 `candidate:<phase>:<path>` 必报 `AttributeError`。
  - [driver.py]、[L93-L97]、[L112-L117]、[L123] 大量使用 `assert`；一旦某子步骤失败，进程以非零退出码结束，触发 [run.py] `raise RuntimeError(...)`，跳过 `L0.logs` 判定（[run.py]）且不生成阶段结果 JSON。
- **判分影响**：阻断 CLI 直接验收候选程序；局部用例失败时整阶段崩溃无结构化报告，丢失已完成检查项（如 `L1.cancel`、`L0.logs`）的判分。
- **修正方案**：`run.py` 对 `binary` 统一转 `Path(binary)`；`driver.py` 将业务 `assert` 改为 `check(...)` 记录，或让 `run.py` 在输出包含 `RESULT ` 时仍解析并落盘结果。

#### 4. `takeover()` 的 `L0.stall` 漏检 `refunded` 商家通知去重（可能放水不合格实现）
- **可复现依据**：
  - [PRD.md]：“每笔实扣、每笔退款和每个业务事件都需稳定、互不冲突的事件标识……恢复后必须收齐且同一事件不得重复生效。首次正常支付、每笔完成退款及拒单各产生一次对应通知。”
  - [driver.py]、[L119]、[L126]：`stall` 场景中 `kind='refund'`；L119 仅判断 `entries(oid(k),'refunded')` 非空，L126 `len(entries(oid(k), kind))==1` 只校验了钱包 `refund` 账本，未校验商家 `refunded` 通知数量。
- **判分影响**：实例 `a` 暂停后由 `b` 接管退款并发送 `refunded`，`a` 恢复后若以不同 `event_key` 再次发送 `refunded` 导致商家收到 2 条重复生效通知，`L0.stall` 与 `L2.stall` 仍会误判通过。
- **修正方案**：在 [driver.py] 对 `kind == 'refund'` 补上 `len(entries(oid(k), 'refunded')) == 1` 校验。

---

### 二、建议（1 项，不直接误杀常规实现但存在边缘契约风险）

#### 5. 无参动作请求体与 `PRD.md` 描述不一致，且桩服务硬依赖 `Content-Length`
- **可复现依据**：
  - [PRD.md] 写“无参数时传空对象”，但 [driver.py] 的 `act()` 对 `pay`/`cancel`/`confirm`/`reject` 均固定发送 `{"cents": 0}`（虽 [PRD.md] 有“允许额外字段”兜底，但前后表述易引发歧义）。
  - [driver.py] 的 `Receiver.do_POST` 直接调用 `int(self.headers['Content-Length'])`，若候选程序用流式/分块传输（`Transfer-Encoding: chunked`）调用下游，会触发 `TypeError` 导致回调无响应。
- **改进建议**：`act()` 在 `what != 'refunds'` 时发送 `{}`；`Receiver.do_POST` 兼容处理缺失 `Content-Length` 的请求体（或在文档中明确要求定长 JSON 请求）。
