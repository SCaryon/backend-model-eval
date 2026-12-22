# 多端未读 · agy 只读评审原文

[回到复核结论](README.md) · [客户端记录](agy.json)

下文为 agy 的意见，未逐条采纳。省略读取进度，临时路径改为送审包内的文件名。共读取 27 个不同文件。

---

已完成对 `INDEX.md`、`PUBLIC.txt`、`CHECK.txt` 及 `IM-B` / `IM-D` 相关源码的只读评审。

整体来看，这道题的业务背景（OpenIM 单聊多端已读未读数漂移 / 归零）真实清晰，但**私有验收 `CHECK.txt` 与公开约定 `PUBLIC.txt` 之间存在多处“白盒强绑定导致误杀合法解”以及“验收漏检”问题**，具体依据如下：

---

### 一、严重问题（会直接误杀符合业务约定的合法实现）

#### 1. 验收强绑定未公开的内存字段 `maxSeqRecorder`，与业务约定及代码现状冲突
* **具体依据**：
  * `PUBLIC.txt#L11`（`BOUNDS.md`）明确承诺“不限定目标目录、包、文件数或具体算法”；`PUBLIC.txt#L20-L23`（`docs/业务约定.md`）全文未提 `maxSeqRecorder`，仅表述为“以当前会话已确认的消息范围为准”、“当前会话的已确认消息上界未知”。
  * `CHECK.txt#L79-L93` 的 `seed()` 将消息 `r.n-2..hi` 写入 SQLite、在 `LatestMsg` 中写入 `Seq: hi`，但将 `LocalConversation.MaxSeq` 留为 `0`，**只**给 `r.c.maxSeqRecorder` 赋值。在 `unknown` 用例（`CHECK.txt#L220-L221`）中，仅调用 `r.c.maxSeqRecorder.Set(r.x, 0)`，而 SQLite 中仍完整存在 `r.n-2..r.n+2` 的消息记录。
  * 在 `IM-B` 中，`maxSeqRecorder` 全仓 **0 调用点**（仅声明于 `src/IM-B/internal/conversation_msg/conversation_msg.go#L30` 与 `src/IM-B/internal/conversation_msg/max_seq_recorder.go#L1-L52`）。
  * 在 `IM-D` 中，同一文件 `src/IM-D/internal/conversation_msg/read_drawing.go#L53`（以及 L80、L133）的其余 3 个已读方法**全部**通过 `c.db.GetConversationNormalMsgSeq(ctx, conversationID)` 从 SQLite 获取会话最大 `seq`，而不是 `maxSeqRecorder`；同时 DB 层还提供 `GetUnreadMessage`（`src/IM-B/pkg/db/chat_log_model.go#L357-L362`），`LocalConversation` 也有 `MaxSeq` 列（`src/IM-B/pkg/db/model_struct/data_model_struct.go#L432`）。
* **影响**：如果答题者用更符合持久化语义的方式计算未读数——例如调 `GetConversationNormalMsgSeq` 查库算上界、用 `GetUnreadMessage` 统计实际未读数，或读 `conversation.MaxSeq`——在 `unknown`（及读取 `conversation.MaxSeq` 时的所有单聊用例）都会**被误判失败**。只有猜中必须读内存 `c.maxSeqRecorder.Get(...)` 才能通过。

#### 2. `write` 失败注入仅拦截 `MarkConversationMessageAsReadBySeqs`，误杀事务/替代写路径实现
* **具体依据**：
  * `CHECK.txt#L222-L223` 与 `CHECK.txt#L252-L256` 的 `refuseMark` 仅重写了 `MarkConversationMessageAsReadBySeqs` 返回错误。
  * `PUBLIC.txt#L11` 允许答题者自由选择算法和实现路径。
* **影响**：若答题者为了避免消息表与会话表部分写入不一致，在 DB 层新增事务方法，或改用 `MarkConversationMessageAsReadDB` / `UpdateMessageBySeq` / `UpdateMessage` 更新消息状态，`refuseMark` 不会被触发，`write` 用例会报 `write: missing error` 而误杀更优实现。

---

### 二、高风险问题（白盒测试强耦合内部结构与入口）

#### 3. 验收测试绕过构造函数并直接依赖未公开的私有字段/方法
* **具体依据**：
  * `CHECK.txt#L2` 位于 `package conversation_msg`，在 `open()`（`CHECK.txt#L48-L54`）直接用结构体字面量构造 `&Conversation{db: d, loginUserID: self, maxSeqRecorder: NewMaxSeqRecorder(), recvCH: ..., ConversationListener: ...}`，绕过了 `IM-D` 的 `NewConversation`（`src/IM-D/internal/conversation_msg/conversation_msg.go#L106-L120`）。
  * `CHECK.txt#L97-L105` 直接调用私有方法 `doNotification`、`doUpdateConversation`，并断言 `recvCH` 中只允许出现 `constant.CmdUpdateConversation`。
* **影响**：
  * 在 `IM-D` 中，若答题者在 `NewConversation` 中初始化新字段或复用 `c.cache` 等已有字段，验收会因 `nil` 指针直接 panic。
  * 若答题者调整了 `Conversation` 的私有字段类型或私有方法签名（`BOUNDS.md` 仅要求“保留已有接口”），验收代码将直接编译失败。

---

### 三、中等问题（验收漏检与两版本评测不对称）

#### 4. `unknown` 用例未校验目标会话消息的 `IsRead`，会放过“半写入不一致”漏洞
* **具体依据**：
  * 在 `unknown` 用例（`CHECK.txt#L210-L228`）中，`seqs = [r.n]` 对应一条真实存在的未读消息。
  * 若答题者沿用原 `src/IM-B/internal/conversation_msg/read_drawing.go#L34-L45` 的顺序，先执行 `MarkConversationMessageAsReadBySeqs` 把消息 `r.n` 标为已读，再检查 `maxSeq == 0` 返回错误，则 SQLite 中消息已变为 `is_read = true`，但 `unread_count` 仍为 `7`、`has_read_seq` 仍为 `0`。
  * `observe()`（`CHECK.txt#L137-L141`）只检查了另一会话 `r.y` 的消息 `r.n`，**未检查 `r.x` 的消息 `r.n` 仍为未读**，导致该不一致能通过验收。

#### 5. 回调一致性与边界覆盖不足
* **UI 回调脏数据漏检**：`CHECK.txt#L155-L159` 只检查 `r.s.changed` 的最后一条回调，且不校验回调里的 `LatestMsg.IsRead`。原代码（`src/IM-B/internal/conversation_msg/read_drawing.go#L61-L72`）先把 `AddConOrUpLatMsg` 放进异步 `recvCH`、再同步发 `ConChange`，导致首次 `OnConversationChanged` 推给 UI 的仍是 `LatestMsg.IsRead == false` 的旧值，验收未能检出。
* **部分缺失 seq 漏检**：`missing` 用例（`CHECK.txt#L217-L219`）只传单条不存在的 `[r.n+40]`，仅靠 `RowsAffected == 0` 触发报错；未覆盖 `[r.n, r.n+40]` 这类部分存在的列表。
* **群聊类型覆盖单一**：`group` 用例（`CHECK.txt#L229-L235`）仅测 `GroupChatType`，未覆盖 `IM-D` 中实际使用的 `SuperGroupChatType`（`src/IM-D/internal/conversation_msg/read_drawing.go#L108`）。

#### 6. `IM-B` 与 `IM-D` 存在明显提示不对称，且文档部分表述隐晦
* **具体依据**：`INDEX.md#L2` 说明两份工程共用同一任务和验收。但 `IM-B` 在 `internal/conversation_msg/` 下只保留了 4 个文件，其中 0 引用的 `src/IM-B/internal/conversation_msg/max_seq_recorder.go` 构成了强烈的结构暗示；而 `IM-D` 有 16 个文件且 `src/IM-D/internal/conversation_msg/read_drawing.go#L53` 自身多处使用 `GetConversationNormalMsgSeq`，导致 `IM-D` 答题者更容易因未选 `maxSeqRecorder` 而踩坑。
* 此外，`PUBLIC.txt#L23` 中“应在同步处理边界报告错误”对应的实际是私有方法 `doNotification` / `doReadDrawing` 返回 `error`（原代码 `src/IM-B/internal/conversation_msg/read_drawing.go#L133` 吞掉了 `doUnreadCount` 的错误，而公开方法 `DoNotification` 无返回值），措辞略显隐晦；`PUBLIC.txt#L15-L16` 要求的 `DIAGNOSIS.md` 在 `CHECK.txt` 中无对应检查。

---

### 四、修改建议摘要

1. **对齐“消息上界”的契约**：要么在 `docs/业务约定.md` 中明确会话已确认消息上界的权威来源（或明确约定同步入口/只读字段），要么在 `CHECK.txt` 的 `unknown` / `floor` 用例中同步构造数据库状态，不再仅靠修改未声明的 `maxSeqRecorder` 区分场景。
2. **解耦写失败注入**：将 `write` 用例改为在 SQLite 层面（如只读 DB / trigger / 拦截底层写）制造写入失败，而不是只拦截单个方法 `MarkConversationMessageAsReadBySeqs`。
3. **补强验收断言**：在 `empty`/`missing`/`unknown`/`write` 中补充检查目标会话 `r.x` 的消息 `IsRead` 未被半写入；在 `observe()` 中校验回调里的 `LatestMsg.IsRead` 与中间回调一致性；补充部分缺失 `seqs`（如 `[r.n, r.n+40]`）用例。
