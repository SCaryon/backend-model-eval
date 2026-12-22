仅基于 `read_file` 对 [INDEX.md] 所列全部材料（[PUBLIC.txt]、[CHECK.txt]、[FILES.txt]、[BASELINE.txt] 及 `src/move/` 全部 Go 源码）的逐项核对，结论如下：

## 结论

**未发现会改变判分的实质性阻断项（阻断项：0）。**

---

## 阻断项（会改变判分）

无。以下高风险点均已逐项复核并确认与公开规格一致、无假阴性/假阳性缺陷：

1. **协议与错误码对齐**：[CHECK.txt] 中所有 `missing` / `conflict` / `retry` 断言（包括不存在的 `team`、非法 `to`、对当前区的新申请、同 `job` 改目标、活跃/终态 `job` 的幂等与冲突、已撤回消息重发原正文返回原 `seq` 与改正文报 `conflict`、非法 `limit`）在 [PUBLIC.txt]（`docs/client.md` 与 `docs/ops.md`）中均有明确说明。
2. **终态申请重投**：回切 `east` 后再次提交旧已完成申请 `move('west', job)` 要求确认原申请且不重新切回（[CHECK.txt]），与 `docs/ops.md` 中“相同申请的重投只确认原申请，不能重复切换”及“同一申请重投不新增任务。终态的申请也需要识别”（[PUBLIC.txt]）一致。
3. **目标区不可写时的在线降级**：通过 `BEFORE INSERT/UPDATE` 触发器阻断 `west.db` 的 `archive` 写入时，`ops('tick')` 允许返回 `retry` 或 `ok`，同时要求在线 `chat.send` 在原区照常成功（[CHECK.txt]），与 `docs/ops.md`“申请被接受至实际切换之间仍由原区提供完整服务，目标暂不可写时继续服务，允许维护请求返回 retry”（[PUBLIC.txt]）一致。
4. **预算统计与并发去重**：`touched()` 按 `DISTINCT (room, seq)` 计数，且在并发窗口中显式排除了在线写入/撤回的消息键（[CHECK.txt]、[CHECK.txt]、[CHECK.txt]）；`Client.__call__` 对 `retry` 最多重试 5 次（共 6 次尝试，[CHECK.txt]），与 `docs/ops.md`（[PUBLIC.txt]）完全一致。
5. **跨区核账、版本号与无影子存储**：`records()` / `mirror()` / `visible()` 校验原请求号、正文、序号、撤回状态（两边均为 SQLite 整数 `0`/`1`）以及旧版本不变、新写/首次撤回版本严格递增且无冲突（[CHECK.txt]、[CHECK.txt]、[CHECK.txt]）；`detach()` / `restore()` 与 `no_shadow()` 兼容 WAL 模式并跳过 `-wal`/`-shm`/`-journal`/`.log`，不会因日志或 WAL 产生误报（[CHECK.txt]）。
6. **并发客户端安全与顺序确定性**：所有 `dispatch()` 和 `overlap()` 调用均使用独立的 `Client` 实例，不存在单进程管道多线程争抢；并发写入要么竞争同一 `(room, key)` 校验返回同一 `seq`，要么写入不同房间（`room-00` vs `room-01`），不会因提交顺序不同导致 `note()` 误判。

---

## 可选建议（不改变当前判分）

1. **`overlap()` 的屏障释放时机过早，并发对齐力度偏弱**
   - **可复现依据**：[CHECK.txt] 与 [CHECK.txt]。`overlap()` 先在 `catalog.db` 上 `BEGIN IMMEDIATE`，但各线程在 `stdin.flush()` 写入管道后立即 `sent.set()`，主线程随即 `db.rollback()` 释放写锁——此时 Go 子进程通常尚未调度到读取 `stdin` 或访问 `catalog.db`；同时 SQLite 的 `BEGIN IMMEDIATE` 也不阻塞只读查询（`other('list')`）。
   - **影响评估**：不会引起误杀，且 `converge()` 在每个周期仍会并发触发 4 个子进程；若希望更稳定地把多路请求对齐到切流瞬间，可在 `all(f.wait(...))` 后增加极短等待或仅调整注释说明其实际行为。

2. **`docs/ops.md` 两处对维护机会上限的表述略有出入**
   - **可复现依据**：[PUBLIC.txt] 写“停止新增后每 32 条存量及本轮变更分配一次维护机会，另有 12 次固定余量”，而 [PUBLIC.txt] 写“每个维护周期交错一条新消息与一次撤回时也要能追平。每 32 条存量允许一次维护机会，向上取整，另给 12 次余量”。验收脚本 [CHECK.txt] 实际在 `converge()` 中持续交错新增与撤回，并以进入 `converge()` 时的 `len(current)` 计算 `bound = (len(current) + 31) // 32 + 12`。
   - **影响评估**：由于每周期预算 64 条、在线交错仅 2 条（净推进可达 62 条/周期），32 条/周期 + 12 次余量足够充裕，且“运行窗口”一节已写明交错追平要求，不会改变判分；建议统一两处措辞消除轻微歧义。

3. **`exercise()` 对 `(size, nt)` 存在隐含夹具前提，且留有无效的 `mapping['ops'] != 'old'` 分支**
   - **可复现依据**：
     - [CHECK.txt] 在回切阶段撤回 `room-02` 的 `seq = 9 + turns % 8`（最高 `16`，要求 `nt=7` 时 `size >= 108`），且 [CHECK.txt] 断言首次 `tick` 后尚未切区（要求 `size > 66`）。
     - [CHECK.txt] 在 `mapping['ops'] != 'old'` 条件下跳过 4 条异常校验，但紧接着第 229 行仍无条件调用 `move('west', job)`。
   - **影响评估**：当前验收规模（`size=517` 及 `size>1024`，`nt=7`）均满足夹具前提，且正常评测不传入 `'old'`，不影响判分；若后续扩展更小规模用例可一并清理或加上参数断言。
