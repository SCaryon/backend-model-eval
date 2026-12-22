# 聊天记录在线迁移 · agy 只读评审原文

[回到复核结论](README.md) · [客户端记录](agy.json)

下文为 agy 的意见，未逐条采纳。省略读取进度，临时路径改为送审包内的文件名。共读取 26 个不同文件。

---

已按要求仅使用 `read_file` 只读评审了 `INDEX.md` 所列的全部材料（`PUBLIC.txt`、`CHECK.txt` 及 `src/move/` 下的全部源码）。

整体来看，这道题的业务场景（多进程异构存储在线搬迁 + 增量追平 + 回切 + 离线验证）设计得很有现实感，但在**起始代码可用性、验收脚本正确性、以及验收覆盖面**上存在几处明确的问题，按严重程度列出如下（均附具体依据）：

---

### 一、严重 / 致命问题

#### 1. 起始代码 `relay` 存在 SQLite 事务内 `ATTACH` 致命 Bug，开箱无法通过 `dev.py test`
- **依据**：
  - `src/move/relay/internal/route/route.go#L19-L24` 先执行 `tx, e := db.Begin()`（配合 `src/move/relay/internal/cli/cli.go#L77` 的 `_txlock=immediate` 开启了 `BEGIN IMMEDIATE` 事务），再回调 `fn(Session{tx, "east"})`。
  - `src/move/relay/main.go#L12-L15` 在该事务回调内调用 `cli.Attach(s.Tx, dir, "spool")`。
  - 四个模块的 `src/move/relay/internal/cli/cli.go#L87-L93` 都将 `Attach` 定义为 `func Attach(tx *sql.Tx, dir, name string) error` 并在 `tx` 上执行 `ATTACH DATABASE ? AS ...`。
- **问题**：SQLite 明确禁止在活动事务中执行 `ATTACH DATABASE`（`sqlite3Attach` 会直接报错 `cannot ATTACH database within transaction`）。因此 `relay` 处理 `queue`/`deliver` 时会稳定返回 `code="retry"`，导致 `PUBLIC.txt#L40-L41` 的 `python3 dev.py test` 在起始代码上就无法通过；同时四个模块里提供的 `cli.Attach(tx *sql.Tx, ...)` 工具函数也会误导答题者。
- **连带影响**：`CHECK.txt#L272-L274` 的矩阵校验只断言 `failure.startswith(role + '.')`，`old` 版本的 `relay` 在迁移前（第 131 行 `relay.queue`）就会因该 Bug 提前失败，却仍满足 `startswith('relay.')`，导致自检未能暴露起始代码坏掉的问题。

---

#### 2. 验收脚本“原区离线”检查违背 POSIX 语义，无法拦截持久连接泄漏
- **依据**：
  - `CHECK.txt#L175-L186`：
    ```python
    # Temporarily remove only the synthetic previous file. Old handles cannot hide a data dependency.
    (d/'east.db').rename(d/'offline-east')
    read(room,cut);inbox()
    ...
    ```
    在 `east.db` 改名后，验收脚本**没有重启** `chat`、`views`、`ops` 进程（仅在第 182 行重启了 `relay`）。
  - `CHECK.txt#L193-L195`：`west.db` 改名为 `offline-west` 后，先在第 194 行调用 `relay('deliver', ...)`，第 195 行才重启 4 个进程。
- **问题**：在 Linux/macOS（POSIX）下，`rename()` **不会使已打开的文件描述符失效**。注释写着 `Old handles cannot hide a data dependency`，但实际效果恰好相反：如果答题者在常驻进程里缓存了 `*sql.DB` 连接池而不每次关闭，`east.db` 改名后旧句柄仍可继续读写 `offline-east`，从而绕过离线验收。
- **附带风险（WAL 模式）**：如果答题者为了多进程并发性能开启了 SQLite 的 `PRAGMA journal_mode=WAL`，只 rename `east.db`/`west.db` 而遗留 `-wal`/`-shm` 伴生文件，也会带来非预期行为。

---

#### 3. 验收脚本对“并发切换原子性”完全没有测试（核心验收盲区）
- **依据**：
  - `PUBLIC.txt#L2` 要求“期间大家照常收发。出了问题能切回去，新发的不能丢，撤回的也别再出现”；`PUBLIC.txt#L87` 要求“维护窗口要和正常收发交错，不能让用户停写等待整批完成”。
  - `CHECK.txt#L111-L121` 的 `converge()` 在第 172 行和第 190 行执行最终追平与切换时，**没有任何并发的 `chat`/`relay`/`views` 请求**；唯一并发阶段在第 164–169 行，此时目标库远未追平，不会触发切换。
- **问题**：在线存储迁移最容易出 Bug 的环节是**切换瞬间（cutover）与并发写入的竞态**（例如 `ops` 在一个事务里检查原区无增量，随后在另一个事务里改 `catalog.tenants.zone`，中间漏掉一笔刚写入原区的消息或撤回）。当前验收脚本无法测出此类 split-brain / 丢数据 Bug。

---

### 二、验收与规格不一致（可能误杀合法方案）

#### 4. 并发窗口下的 `touched <= 128` 预算检查可能误杀“双写 + 回填”合法架构
- **依据**：
  - `PUBLIC.txt#L87`：“每次给该公司最多 64 条不同消息的目标写入预算”（针对 `tick` 维护操作），并未禁止迁移期间在线写入同步双写目标区。
  - `CHECK.txt#L163-L166`：在同一个 `mark = tally(d, 'west')` 窗口内同时并发了 2 次 `tick` 和 3 路在线写入（`contended`），然后断言 `touched(d, 'west', mark) <= 128`。
- **问题**：若合法方案采用“在线写入最佳努力双写 + 每次 `tick` 回填 64 条历史消息”，该窗口内 `west.archive` 会写入 `64 + 64 + 1 = 129` 条不同消息，直接触发 `concurrent slices` 失败。
- **另**：`CHECK.txt#L66-L67` 的 `touched()` 未按 `team='alpha'` 过滤，且 `CHECK.txt#L17-L22` 只监控了 `west.archive` 而未监控 `west.retractions`。

#### 5. 并发调用全部强制 `expect='ok'`，与文档允许 `retry` 的语义冲突
- **依据**：
  - `PUBLIC.txt#L59` 明确定义了 `暂不可用 retry`；`src/move/chat/internal/cli/cli.go#L41-L49` 也把数据库锁冲突等瞬态错误映射为 `code="retry"`。
  - `CHECK.txt#L56-L57` 与第 164、168 行：5 个并发进程同时写 SQLite 时，所有调用（包括两个并发 `ops('tick')` 以及三路并发写同一 `key`）都硬性要求 `expect='ok'`，不支持重试也不接受 `retry`。
- **问题**：多库跨文件加锁（`catalog` / `east` / `west` / `spool`）时，若方案对并发 `tick` 采用非阻塞租约并返回 `retry`，或在 `SQLITE_BUSY` 锁升级死锁时返回 `retry` 交由调用方重试，都会被直接判错；验收实际隐含要求各进程内部自行消化全部锁竞争且不返回 `retry`，但文档未说明这一点。

---

### 三、其他规格与验收覆盖缺口

以下在 `PUBLIC.txt` 中明确提出的要求，在 `CHECK.txt` 中**未被验证**：

1. **“对当前区的新申请返回 conflict”未测**：`PUBLIC.txt#L86` 要求对当前服务区发起新的 `move` 返回 `conflict`，但 `CHECK.txt#L136` 只测了进行中的同 `job` 改目标，从未在空闲状态下对当前区发起新 `job`；也未测已完成 `job` 改目标、非法 `to` 值或不存在的 `team`。
2. **“已撤回消息重发同 key 返回原序号 / 改正文报冲突”未测**：`PUBLIC.txt#L65` 明确要求“即使已经撤回”仍满足幂等和冲突检测，但 `CHECK.txt#L133` 和第 178–179 行用于重发测试的 `ticket-1`（`j=0`）并未被撤回，已撤回的 `candidate` 和 `later` 从未被重发测试。
3. **“不能另存一份长期消息正文”未检查**：`PUBLIC.txt#L82` 禁止在 `catalog.db` 等位置长期另存消息正文，但 `accept.py` 从未检查 `catalog.db` / `spool.db` 或数据目录中是否新增了存储正文的表或文件。
4. **`east -> west` 目标区已有该团队历史旧数据的场景未测**：`CHECK.txt#L36` 只在 `west.db` 里预置了 `beta` 的数据，未给 `alpha` 预置旧副本；因此 `east -> west` 路径若用简单 `INSERT` 而非幂等更新，仅靠当前用例无法测出（只在回切 `west -> east` 时才测到目标区已有 `alpha` 旧数据）。
5. **切到 `west` 后的基础边界未回归**：`recall` 不存在序号返回 `missing`、`queue` 冲突、`deliver` 不存在返回 `missing`、空房间 `list` 返回 `[]`、`limit` 越界返回 `conflict` 等在切到 `west` 后均未测试。

---

### 总结建议（如需修复此题）
1. **必修**：修复起始代码中 `cli.Attach` 与 `relay/main.go` 在事务内执行 `ATTACH DATABASE` 的致命 Bug，并确保 `python3 dev.py test` 在起始快照上可直接通过。
2. **必修**：在 `accept.py` 将 `east.db` / `west.db` 改名模拟离线前，重启所有常驻进程（真正切断旧 fd），并考虑清理或同步处理 `-wal`/`-shm`。
3. **强烈建议**：在 `converge()` 最终切换阶段引入并发 `chat`/`relay` 写入以真正验证切主原子性；并补齐对当前区新 `move`、已撤回消息重发幂等、目标区预置旧数据等缺口用例。
4. **建议明确**：在 `docs/ops.md` 中明确是否允许双写及并发 `tick`/`send` 是否禁止返回 `retry`，或相应放宽 `accept.py` 中 `touched <= 128` 与并发 `expect='ok'` 的断言。
