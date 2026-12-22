我将按照要求仅使用 `read_file` 复核 `INDEX.md` 及其所列的评测题与验收材料。首先读取 `INDEX.md`。
已读取 `INDEX.md`，接下来并行读取 `PUBLIC.txt`、`CHECK.txt` 和 `FILES.txt`。
已读完 `PUBLIC.txt`、`CHECK.txt` 和 `FILES.txt`。接下来读取 `src/move/` 下的源码（先读 `chat` 和 `ops` 模块），检查初始实现与文档、验收脚本之间是否存在不一致或隐藏约束。
接下来读取 `relay` 和 `views` 模块的源码。
再快速核对剩余的 `go.mod` 及 `relay`/`views` 的 `cli.go`，确保没有遗漏。
接下来核对 `src/move/` 中的文档、脚本与 schema 文件是否与 `PUBLIC.txt` 完全一致。
我发现了回切阶段（`move('east','undo')` 附近）存在疑似会改变判分的实质问题，先重新读取 `CHECK.txt` 相关行号进行精确核对。
继续读取 `CHECK.txt` 末尾行以确认精确行号。
继续逐行核对 `CHECK.txt` 第 160-245 行，确认是否还有其他会改变判分的问题。
基于仅通过 `read_file` 对 [INDEX.md]、[PUBLIC.txt]、[CHECK.txt] 及 `src/move/` 源码的复核，**仍存在 1 个会直接改变判分（误杀合规且更优实现）的实质性阻断问题**，另有若干不直接误杀合规解的可选改进项。

---

### 一、阻断项（会改变判分）

#### 1. 回切阶段首轮 `tick` 后硬假设尚未切主，误杀增量/差量同步实现

**可复现依据（行级追踪）：**
1. **公开文档未禁止单次 `tick` 完成差量回切**：
   - [PUBLIC.txt] 与 [PUBLIC.txt] 规定：每次 `tick` 最多向目标区写入 64 条不同消息（目标写入预算），并明确“已有进展要能继续利用”“旧副本和历史项目可能有不同进度”。文档**并未要求**回切时必须重扫/重写全部未变更的历史记录，也**未禁止**在最后一批 `<= 64` 条差异写完的同一次 `tick` 中直接完成切主（`zone` 与 `epoch` 更新）。
2. **回切开始前 `east.db` 与 `west.db` 的实际差异远小于 64 条**：
   - [CHECK.txt] 在 `converge('west', 1)` 完成后立刻 `detach(d, 'east', clients)`，此时 `east.db` 已保留切换前几乎全部历史消息。
   - `east.db` 离线期间（[CHECK.txt]），`west.db` 上仅新增/变更了极少量记录：`after`（1 条）、`later` 发送及撤回（1 条）、`room-01 seq=2` 撤回（1 条），外加 `converge('west', 1)` 最后一轮 `overlap` 中可能落在切主之后的至多 2 条（`jobs` 1 条 + `room-02` 撤回 1 条）——**总计仅 3～5 条差异**，远低于单次 `tick` 的 64 条写入预算。
3. **验收脚本在单次 `tick` 后无条件断言新写入仍在 `west.db`**：
   - [CHECK.txt]：
     ```python
     restore(d,'east',clients,stash)
     guard()
     relay('queue',room=room,key='backLater',body='hello backLater')
     move('east','undo');mark=tally(d,'east');ops('tick');budget(mark,'east')
     sent=say(alt,'return');note(room,'return',sent);read(room)
     chat('recall',room=room,seq=3);retract(room,3)
     current.update(mirror(d,'west',current))
     converge('east',2)
     ```
   - **必现失败路径**：任何采用增量/差量同步（例如按 `change_no > east_max_rev` 或左右连接只补写差异行，或跳过目标区已完全一致的旧行而不消耗 64 条写入预算）并在差量归零当次 `tick` 即刻切主的合规实现：
     1. 在第 290 行 `ops('tick')` 内写完 3～5 条差异后，判定已追平，**立即将 `tenants` 切换为 `('east', 2)`**；
     2. 第 291 行 `say(alt, 'return')` 路由到当前主区 **`east.db`**，正常写入 `'return'`（不会写入已降级的 `west.db`）；
     3. 第 293 行 `mirror(d, 'west', current)` 强行核对 `west.db` 是否包含 `'return'`，**直接抛出 `Wrong: west message count`** 判失败；
     4. 即使删掉第 293 行，第 294 行 `converge('east', 2)` 也会因 `ops('status')['zone'] == 'east'` 立即退出，导致回切方向的并发切主 `overlap` 测试完全未执行。

**修复方向：**
- 若希望必测“回切进行中伴随在线写入 + 并发切主 `overlap`”，需在 `east` 离线期间（[CHECK.txt]）于 `west` 上制造超过单次预算（> 64 条，例如 70+ 条）的新增/撤回增量，使任何受 64 条预算约束的合规实现都无法在第 290 行的单次 `tick` 内完成回切；
- 或者在 [CHECK.txt] 中，将 `say(alt, 'return')` 与 `mirror(d, 'west', current)` 移至第 290 行 `ops('tick')` 之前（或根据 `ops('status')['zone']` 判断当前主区），避免误杀单次 `tick` 追平并切主的实现。

---

### 二、可选建议（不误杀合规实现，属测试覆盖/防作弊加固）

1. **`no_shadow` 未递归检查子目录**（[CHECK.txt]）
   - `for f in d.iterdir(): ... if not f.is_file(): continue` 会跳过数据目录下的子目录；若答题代码在 `d/subdir/` 中建立影子库或正文副本，将绕过检查。建议改为 `d.rglob('*')`。
2. **回切前的撤回用例命中了初始已撤回消息**（[CHECK.txt]、[CHECK.txt]）
   - `setup` 中 `room-00` 第 3 条对应 `j = 14`，满足 `14 % 19 == 14`，初始 `recalled` 已为 `1`。因此第 292 行 `chat('recall', room=room, seq=3)` 实际只测了重复撤回的幂等性，未在回切窗口中产生新的撤回版本变更（此前第 284 行 `room-01 seq=2` 已测过 `west` 上的首次撤回，故不影响主流程，但若原意是在回切窗口内测首次撤回，可换成未撤回的序号如 `seq=4`）。
3. **部分公开约束未被 `accept.py` 覆盖**
   - [PUBLIC.txt] 要求“不存在的公司返回 missing，非法目标返回 conflict”，[PUBLIC.txt] 要求 `limit` 超出 `1..100` 返回 `conflict`；当前 `accept.py` 仅测了 `limit=101`（[CHECK.txt]），未测不存在的 `team`、非法 `to` 值（如 `north`）或 `limit<=0`。
4. **`parallel=True` 路径下第 262 行跳过 `east.db` 的 `original revision` 核验**（[CHECK.txt]）
   - 因 `visible('east')` 在 `parallel=True` 时会查尚未创建的 `jobs` 房间，第 262 行退回调用 `mirror(d, 'east', current)` 并紧接着用 `records(d, 'east', 'alpha')` 覆盖 `current`，若被测代码在切主前意外改写了 `east.db` 存量消息的 `revision`，此路径不会在切主前报错。可考虑仅在 `'jobs'` 存在时调用 `read('jobs')`，从而在 `parallel=True` 下也复用 `visible('east')` 的版本核验。
