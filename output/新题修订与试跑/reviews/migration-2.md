仅基于 `read_file` 对 [INDEX.md]、[PUBLIC.txt]、[CHECK.txt] 及 [FILES.txt] 所列全部源码的静态复核，**存在 1 项会直接影响基线运行/判分的阻断级问题**；验收脚本 `accept.py` 与公开规格 `PUBLIC.txt` 的主要契约整体一致，另有 3 项非阻断的可选改进建议。

---

### 一、阻断项（会改变判分 / 破坏基线）

#### 1. 起始代码 `relay` 在事务内执行 `ATTACH DATABASE`，导致旧功能基线与混部验收直接失败
* **可复现依据**：
  1. [src/move/relay/internal/cli/cli.go] 中 `address()` 给 DSN 附加了 `&_txlock=immediate`。
  2. [src/move/relay/internal/route/route.go] 中 `route.Do()` 先调用 `tx, e := db.Begin()` 开启 SQLite 事务，再把 `tx` 传入回调 `fn(Session{tx, "east"})`。
  3. [src/move/relay/main.go] 在该事务回调内调用 `cli.Attach(s.Tx, dir, "spool")`。
  4. [src/move/relay/internal/cli/cli.go] 的 `Attach(tx *sql.Tx, ...)` 直接在事务上执行 `tx.Exec("ATTACH DATABASE ? AS "+name, addr)`（四个模块的 `internal/cli/cli.go` 均包含此错误签名与实现）。
* **后果**：
  * SQLite 禁止在活动事务内执行 `ATTACH DATABASE`（必然返回 `cannot ATTACH database within transaction`），`cli.Run` 会将其映射为 `{"code":"retry"}`。
  * 公开脚手架 [src/move/dev.py] 声称可直接在起始代码上运行旧功能回归（`python3 dev.py test`），但实际会在第 3 条用例 `relay.queue` 直接失败。
  * 若出题方/评测流在 [CHECK.txt] 中用起始代码作为基线或做按模块混部（`exercise(mapping, ...)` 将 `relay` 设为旧版），会在 [CHECK.txt] 的 `relay('queue', ...)` 处因起始代码自身 bug 失败，污染判分归因；同时也会误导答题者复用有缺陷的 `cli.Attach(tx, ...)`。
* **修复方向**：将 `Attach` 改为在 `db.Begin()` **之前**于连接（`*sql.DB` / `*sql.Conn`）上执行，并调整 `relay` 的 `route.Do`（及四个模块的 `cli.Attach` 辅助函数）。

---

### 二、可选建议（非阻断，但建议加固）

1. **`accept.py` 中 `overlap()` 的并发屏障可能提前释放**
   * **依据**：[CHECK.txt] 在 `stdin.flush()` 后立刻 `sent.set()`，[CHECK.txt] 在所有 `ready` 置位后立即 `db.rollback()`。此时 Go 子进程可能尚未读到 stdin 或尚未执行到 `catalog.db` 的 `BEGIN IMMEDIATE`，导致并发竞争强度低于注释预期。
   * **影响**：不会误杀合法解，但可能略微降低抓出竞态缺陷的概率。
2. **`tick` 发生 `retry` 且存在“部分提交”时的预算统计口径**
   * **依据**：[CHECK.txt] 的 `Client.__call__` 在收到 `retry` 时会自动重试最多 5 次；而 [CHECK.txt] 和 [CHECK.txt] 在整次调用外层只取一次 `before = tally(d, z)` 并校验 `touched <= 64`（或两路 `<= 128`）。
   * **影响**：采用单事务 `tick`（遇锁回滚再 `retry`）或“已写入部分进度则返回 `ok` 而非 `retry`”的常规实现不受影响；但若某实现在单个 `tick` 内拆多事务提交并在后续子事务遇锁返回 `retry`，自动重试会叠加写入量导致超过 64。可在 `docs/ops.md` 提示单次 `tick` 遇锁回滚或已推进即返回 `ok`。
3. **`exercise(mapping, size, nt, ...)` 对非默认 `size`/`nt` 参数存在隐式前置假设**
   * **依据**：[CHECK.txt] 在回切时撤回 `room-02` 的 `seq` `9..16`（`nt=7` 时要求 `size >= 108`）；[CHECK.txt] 要求首次 `tick` 后仍停留在 `east`（要求 `size > 66`）；[CHECK.txt] 断言 `current['room-00', 4]` 未撤回（要求 `(3*nt) % 19 != 14`，如 `nt=11` 会触发失败）。
   * **影响**：默认参数 `size=517, nt=7` 及更大的 `size>1024, nt=7` 均满足上述前提，仅在外部调用方改动 `size`/`nt` 时需注意。

---

### 三、已核对无实质判分偏差的核心项

* **公开契约与验收对齐**：`PUBLIC.txt`（[docs/client.md]、[docs/ops.md]）与 `CHECK.txt`（[accept.py]）在以下判分点上均逐条对应、无隐藏未说明要求：
  * `ops.move` 幂等与冲突规则（含终态 `job` 在回切后重投返回 `ok` 且不触发新搬迁、同 `job` 改目标返回 `conflict`、未知 `team` 返回 `missing`）。
  * 每 `tick` 最多 64 条不同 `(room, seq)` 写入预算（且在线并发写入的同消息已通过 `excluded` 排除）、收敛步数上限 `(len(current)+31)//32 + 12`。
  * `revision`/`change_no` 保留原值及新增/首次撤回严格递增（重复撤回不改 `revision`）。
  * 目标区暂不可写（`unavailable_INSERT`/`UPDATE` 触发器）时原区持续收发、`tick` 允许返回 `retry`/`ok`。
  * 切区不停进程、断区冷启动、多租户（`beta`）隔离及 `no_shadow` 禁止另存历史正文。
