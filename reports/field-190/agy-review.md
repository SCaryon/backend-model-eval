# agy 独立只读评审 · 原始答复

评审快照 `7fb2b14`，客户端 agy 1.6.1，初始化回报 `gemini-4-neon-high`。有效评审共一份。两个先前的启动没有产生有效评语，也消耗了额度。三次均校验了评审目录前后的内容摘要。[读取与用量记录](review-record.json) · [意见复核](assessment.md)

最终提示只有一句。

> 请用 read_file 只读评审 INDEX.md 所列的方案和代码。

输入为方案、评测源文件及复核所需的固定输入与校准数据。原文件另按九组顺序拼接，保留各文件路径。不附聊天记录、本次模型成绩或结论。下文为客户端返回文本，去除行末空白，临时文件链接已改为[本地同字节副本](review-inputs/INDEX.md)。

---

I'll start by reading [INDEX.md](review-inputs/INDEX.md) to see the list of design documents and code files to review.
[INDEX.md](review-inputs/INDEX.md) organizes the evaluation plan and codebase into 9 bundled files (`01-plan.txt` through `09-page.txt`). I'll start by reading the first three bundles covering the overall plan, protocol, and task definitions.
I've finished reading the overall plan, protocol, and task assembly scripts. Next, I'll examine the test fixtures, observation checks, control probes, and runner orchestration code (`04-checks.txt`, `05-controls.txt`, `06-runner.txt`).
I've reviewed the observation checks, control probes, and runner pipeline. Next, I'll read the final three bundles covering scoring, auditing, replay, report generation, and the web presentation layer (`07-evidence.txt`, `08-report.txt`, `09-page.txt`).
已使用 `read_file` 只读完成 [INDEX.md](review-inputs/INDEX.md) 所列全部 9 组方案文档与代码的评审（未执行任何修改或命令）。

---

## 一、总体评价

整套方案与工程实现在**实验纪律、可复算性与反作弊意识**上非常扎实：
- **指标与口径清晰**：采用同题配对四格表（`both/gain/lost/neither/missing`），严格拆分换代、同代升档与旧 High 对新 Medium，区分主判与事后诊断，不把 `n=6` 试点外推为普遍提升率。
- **证据链完整**：`inputs.json` 冻结任务/对照/CLI/脚本摘要，`anonymous.json` 先盲判后关联模型，`controls` 做四路校准（`before/after/variant/mutant`），评测在断网只读 scratch Docker 中跑 3 轮普通 + 1 轮 `-race`。

以下按优先级列出发现的**代码缺陷**与**方案/验收器问题**。

---

## 二、代码缺陷与实现隐患

### P0（会导致判题中断、误判或核心口径失真）

1. **Docker BuildKit `--quiet` 吞掉编译报错，导致 `judge.mjs` 崩溃且与 `replay.mjs` 行为不一致**
   - 位置：`v19/runner/box.mjs`（[06-runner.txt](review-inputs/06-runner.txt#L46-L56)）、`v19/runner/judge.mjs`（[06-runner.txt](review-inputs/06-runner.txt#L303-L309)）、`v19/report/backtest.mjs`（[07-evidence.txt](review-inputs/07-evidence.txt#L168-L189)）
   - 问题：`box.mjs` 的 `build()` 使用 `docker build --quiet`，BuildKit 经常只输出 `failed to solve: process ... exit code: 1` 而不含 `.go:\d+` 等编译细节，导致 `build()` 直接 `throw Error` 中断整个 `judge.mjs grade`，而不是返回 `{error}` 记为 `exam-compile`/`self-compile`/`incompatible`。
   - 此外，`artifacts.mjs` 和 `replay.mjs` 对 `backtest` 改用了 `backtest.mjs` 的 `transplant()`，但 `judge.mjs` 仍直接调用 `probe()`（两者实现分叉）；且 `backtest.mjs` 行 183 的报错白名单漏掉了常见的 Go 编译错误（如 `missing method`、`does not implement`、`invalid operation`、`redeclared`、`wrong number of return values`）。

2. **`collect.mjs` 将 `GOCACHE` 设在工作区外，与 Codex `--sandbox workspace-write` 冲突，直接诱发“构建产物残留”导致的 `scope` 误判**
   - 位置：`v19/runner/develop.json`（[05-controls.txt](review-inputs/05-controls.txt#L163-L164)）、`v19/runner/collect.mjs`（[06-runner.txt](review-inputs/06-runner.txt#L229)）
   - 问题：`collect.mjs` 把 `GOCACHE` 指向 `tmpdir()/field-go-*`（工作区外），但在 Codex `workspace-write` 沙箱下模型往往无法写入该目录，被迫在工作区内自建 `.gocache` 或 `go test -c` 测试二进制，进而触发 `inspectFiles()` 的 `protected-file`/`oversize` 违规。

3. **`artifacts.mjs` 另验资格判定逻辑错误，漏掉“仅残留超大 `*.test` 二进制”的提交**
   - 位置：`v19/runner/collect.mjs`（[06-runner.txt](review-inputs/06-runner.txt#L193-L196)）、`v19/report/artifacts.mjs`（[07-evidence.txt](review-inputs/07-evidence.txt#L54-L56)）
   - 问题：Go 测试二进制普遍大于 1 MiB。在 `collect.mjs` 中，文件超限时直接 `problems.push('oversize'); continue`，不会再追加 `'protected-file'`。若模型仅遗留了一个 `*.test` 二进制，其 `m.problems` 为 `['oversize']`；而 `artifacts.mjs` 的 `eligible(r)` 要求 `r.problem.includes('protected-file')`，会直接将其排除在另验之外，与函数本身同时支持 `oversize` 和 `go-test-binary` 的设计意图矛盾。

4. **开发阶段缺乏读隔离，存在跨任务/读参考解泄露风险**
   - 位置：`v19/runner/collect.mjs`（[06-runner.txt](review-inputs/06-runner.txt#L216-L240)）、`v19/runner/develop.json`（[05-controls.txt](review-inputs/05-controls.txt#L163-L164)）
   - 问题：验收在严格断网只读容器中进行，但开发阶段直接在宿主机运行 Codex `--sandbox workspace-write`（仅限制写、通常允许读宿主文件系统），且透传了 `HOME`/`USER`，并发 3 路的 `ticket-go-*` 也在同一 `tmpdir()` 下。模型仅靠提示词约束“不访问父目录”，未在系统层隔离 `.local/real19/work/*/after` 和 `v19/observe/`。

---

### P1（报告错误、统计口径瑕疵或校验漏洞）

5. **`data.mjs` 存在错误码键名不匹配与违规原因遮蔽**
   - 位置：`v19/runner/collect.mjs`（[06-runner.txt](review-inputs/06-runner.txt#L208)）、`v19/report/data.mjs`（[08-report.txt](review-inputs/08-report.txt#L123-L127) & [L144-L149](review-inputs/08-report.txt#L144-L149)）
   - 问题一：`collect.mjs` 写入的删除原文件错误码是 `'missing'`，而 `data.mjs` 中 `issueName['missing']` 映射的是 `'服务或工具异常'`（删文件映射写了未使用的 `'missing-file'`），会导致删原文件在报告中被误报为“服务或工具异常”。
   - 问题二：`explain()` 对 `scope` 写的是 `files || m.problems.map(...)`。只要目录里有任何额外文件（例如 1 个缓存文件），就会把 `no-new-test`、`unsupported-build`、`missing` 等真正违规原因全部掩盖。

6. **`runs.csv` 在构建失败时输出缺列行（5 列 vs 表头 13 列）**
   - 位置：`v19/report/data.mjs`（[08-report.txt](review-inputs/08-report.txt#L184-L191)）
   - 问题：`run.image.error` 分支仅 push 了 5 个字段，而表头有 13 列，导致标准 CSV 解析器（如 DuckDB/Pandas）报错或错列。

7. **`README.md` 与 `index.html` 中均指向未生成的 `review.md`**
   - 位置：`v19/report/build.mjs`（[08-report.txt](review-inputs/08-report.txt#L77) & [L111](review-inputs/08-report.txt#L111)）、`v19/report/page.mjs`（[09-page.txt](review-inputs/09-page.txt#L48)）
   - 问题：两个页面都链接了 `review.md`（“开发者复核”），但 `build.mjs` 生成和校验的产物清单中并无此文件。

8. **`judge.mjs` 对双包任务（`exp3`）的“新增测试”检查不完整，且 `backtest` 依赖 `self` 首轮通过**
   - 位置：`v19/runner/judge.mjs`（[06-runner.txt](review-inputs/06-runner.txt#L334-L347)）
   - 问题：
     - `exp3` 包含 `v1` 和 `v1alpha1` 两个包，但 `no-running-test` 仅检查 `r.newTests.some(...)`，模型只给其中一个包写测试也能过关。
     - `r.newTests` 仅收录 `self` 第 1 轮 `PASS` 的新测试；若新测试在 `self` 失败或 `self` 编译失败，即使 `backtest` 在旧版成功复现失败，也会被误标为 `inconclusive`。

9. **`metadata.mjs` 存在多轮 `usage` 覆盖、`completed` 不回滚与空 `observed` 恒真**
   - 位置：`v19/runner/metadata.mjs`（[06-runner.txt](review-inputs/06-runner.txt#L426-L444)）、`v19/runner/submission.mjs`（[06-runner.txt](review-inputs/06-runner.txt#L480)）
   - 问题：若 CLI 分步上报非累计 `usage`，`m.usage = Object.fromEntries(data)` 会直接覆盖前序消耗；若先出现 `turn.completed` 后出现 `turn.failed`，`m.completed` 仍保持 `true`；当服务端未回传模型名（`m.observed` 为空）时，`every(n=>n===job.model)` 恒为 `true`（文档已披露未回传问题，但代码层应区分“未回传”与“匹配”）。

10. **缺失值归类过宽，可能引入“信息性缺失”偏差**
    - 位置：`v19/runner/judge.mjs`（[06-runner.txt](review-inputs/06-runner.txt#L298-L299)）、`v19/report/score.mjs`（[07-evidence.txt](review-inputs/07-evidence.txt#L295)）
    - 问题：只要 `!m.timedOut` 且 `m.code !== 0 || !m.completed`，就会被标为 `missing`（`delivered = null`，移出分母）。如果失败是由模型自身导致的（如上下文溢出、异常终止而非限流/网络/鉴权故障），这会把模型失败当作基础设施缺失豁免；同时 `score.mjs` 的 `seconds` 中位数会把秒退的 `missing` 样本算进去，拉低等待时长。

---

### P2（可维护性、审计完备性与 UX 细节）

11. **遗留耦合**：`v19` 多处引入 `field/lib.mjs`（[05-controls.txt](review-inputs/05-controls.txt#L8)），其顶层强读与 v1.9 无关的 `compat/plan.json`，在干净环境独立复算时如缺失该文件会直接崩溃。
12. **`audit.mjs` 审计缺口与多 CLI 冲突**（[07-evidence.txt](review-inputs/07-evidence.txt#L134-L152)）：
    - 未校验 `residue.json` 与 `diagnostic/*.json.gz` 的内容/时间戳一致性；
    - 并发峰值检查把所有工具混在一起与 `maxConcurrentPerCLI` 比较（与 `submission.mjs` 按工具分别检查不一致，未来加入第二个 CLI 会误报）；
    - 对 `ready` 强断言 `m.sessionHash`，而 `submission.mjs` 允许其为空。
13. **临时目录与不可复现隐患**：
    - `artifacts.mjs inspect`（[07-evidence.txt](review-inputs/07-evidence.txt#L73)）事后扫描 `tmpdir()/ticket-go-*`，若系统清理 `/tmp` 或重启即不可复查，建议在 `collect.mjs` 退出前即完成残留分类并落盘。
    - `box.mjs`（`v19-box-*`）、`bundle.mjs`（`v19-snapshot-*`）均未清理临时目录及中间 Docker 镜像。
    - `collect.mjs` 遇到任意符号链接即因 `field/lib.mjs` `tree()` 断言失败转为 `invalid-tree`，丢失全部有效 `.go` 改动。
14. **观众页 `page.mjs` 信息完整度**（[09-page.txt](review-inputs/09-page.txt#L37-L39)）：方案第 1 节要求首页回答三个问题（换代、难度、同代升档选型），但 `page.mjs` 虽已内嵌全部 5 组 `d.pairs`，界面仅提供 High/Medium 换代切换，未提供同代升档与“旧 High 对新 Medium”视图切换。

---

## 三、评测方案与 6 题验收器（Oracle）评审

### 1. 方法论与统计设计
- **难度分级与样本代表性偏离方案定义**：
  - [v1.9-后端模型换代评测方案.md](review-inputs/01-plan.txt#L47-L56) 明确规定 L4 须建立在 L3 一致性之上且满足旧版共存/迁移回滚/明确资源上限，且“缺少前一层语义的纯性能题不硬塞进 L4”。
  - 但试点中 **IM-4** 只是单机内存环形缓冲扩容（无恢复/回滚/真实内存峰值验证），**EXP-3** 只是静态切片分页（协议已自认可能仅 L2），**ORD-3 与 ORD-4** 来自同一仓库同一包（`wolffseb/headless-csms/internal/core`，非独立样本）。试点可保留并注明局限，**v2.0 48 题入池前必须按方案收紧准入门槛**。
- **训练污染时间窗不对称**：
  - [pins.json](review-inputs/03-tasks.txt#L295-L338) 混入了 2019 年（`im4`）、2024 年（`im3`）与 2026 年 7–12 月（`ord3/ord4/exp3/exp4`）的公开 PR。若两代模型知识截止期不同，公开 PR 可能给较新模型带来不对称的记忆红利。v2.0 应严格执行 `sampling.md` 的对称截止日或私有未公开工单策略。
- **v2.0 样本量（N=48）与样稿结论强度**：
  - [01-plan.txt](review-inputs/01-plan.txt#L21-L32) 的模拟样稿中，净增 +5 张来自 `A=9` 独过、`B=4` 退步（双侧精确 McNemar `p ≈ 0.267`，95% 区间明显跨 0），按方案第 6 节应写作“尚未分出高下”，而非“净增 5 张、跨过了多端并发与恢复这一关”。建议同步修正样稿措辞以免误导读者预期。
- **开源许可合规提醒**：
  - `exp4`（`jherrma/calcard`）采用 **GPL-3.0**（[pins.json](review-inputs/03-tasks.txt#L334)）。当前仅限私有复核无碍，若 v2.0 公开“复核版”快照包需注意 GPL-3.0 的传染性与修改声明要求。

### 2. 六题验收器（`v19/observe/*.go.txt`）具体盲区

| 题号 | 验收盲区或题面偏差 | 参考位置 |
|---|---|---|
| **EXP-4** | `TestV19Close` 使用每次 `Write` 都失败的 `brokenArchive`，会在写入首个 ZIP 条目头（`Create`）时直接报错，**并未真正测到“写入成功但 `zipWriter.Close()` 失败”的场景**（若模型写 `defer zw.Close()` 忽略关闭错误，该测试仍会通过）。另外未显式测试 `Filename()`。 | [04-checks.txt](review-inputs/04-checks.txt#L241-L246) |
| **ORD-4** | `TestV19Offline` 未测**不同充电桩（ChargePoint）不匹配**；未测**无合作方 Token 的结束预约不应挤占 50 条缓存**；且全部 subtest 串行执行，**未构造并发读写去触发 `-race`**（尽管题面要求“保持并发安全”）。 | [04-checks.txt](review-inputs/04-checks.txt#L460-L516) |
| **IM-3** | `assemble.mjs` 排除了原仓全部 `*_test.go`，历史回归仅剩 1 个 8 行的 `TestReceiptExistingGroup`；`receiptDB.UpdateColumnsConversation` 忽略了 `unread_count` 以外所有字段且不消费 `recvCH`，**未验证题面要求的“保持原有最新消息同步”**。 | [03-tasks.txt](review-inputs/03-tasks.txt#L231-L236)、[04-checks.txt](review-inputs/04-checks.txt#L88-L96) |
| **EXP-3** | `TestV19Preview` 仅覆盖 `ORDERBYFIELD_NAME + ASC`，未测 `ORDERBYFIELD_ID`、`DESC`、空集及非法 token；题面“不含冒号的非数字名称”较明显地暴露了上游 PR 游标解析实现细节。 | [03-tasks.txt](review-inputs/03-tasks.txt#L20-L24)、[04-checks.txt](review-inputs/04-checks.txt#L140-L187) |
| **ORD-3** | 日志检查把 `strings.Contains(logs, tag)` 与 `strings.Contains(logs, "level=WARN")` 分开判断，未要求两者在同一条日志行中。 | [04-checks.txt](review-inputs/04-checks.txt#L431-L434) |
| **IM-4** | `TestV19Readers` 传入零时间戳 `Item{Type: Privmsg}`，隐含依赖 `Add()` 自动补全零时间戳（依赖上游实现细节，题面未明说）。 | [04-checks.txt](review-inputs/04-checks.txt#L389-L391) |

---

## 四、建议修复路线（如进入实施阶段）

考虑到 v1.9 若已有冻结跑数，修改需区分**不破坏已封存证据的报告修复**与**下一轮（v1.9 重跑或 v2.0）执行链改造**：

1. **立即可改（仅涉及 `v19/report/`，不影响 `inputs.json` 冻结的 `programs`）**：
   - 修复 `artifacts.mjs` 的 `eligible(r)`（移除对 `'protected-file'` 的强制要求，允许仅含 `'oversize'` 且全部为可识别构建产物的提交进入另验）。
   - 修复 `data.mjs`：`issueName` 区分 `'missing'`（删原文件）与服务缺失、`scope` 说明同时展示全部 `m.problems` 与额外文件、`runs.csv` 构建失败行补齐至 13 列。
   - 修复 `build.mjs` / `page.mjs` 的 `review.md` 死链（补生成或移除），并在 `page.mjs` 补充同代升档对比切换；在 `audit.mjs` 中把并发检查改为按工具分组并补齐对 `residue.json`/`diagnostic/` 的审计。
2. **下一轮发题前必改（涉及 `v19/runner/`、`v19/observe/` 与方案）**：
   - 统一 `box.mjs` 的编译报错捕获（放弃 `--quiet` 或在失败时自动带 `--progress=plain` 提取编译诊断并区分基建错误），让 `judge.mjs` 与 `replay.mjs` 共享同一构建/移植路径。
   - 解决 `collect.mjs` 中 `GOCACHE` 与 Codex `workspace-write` 沙箱冲突，并为开发环节补齐只读文件系统隔离；在 `collect.mjs` 退出前即记录目录残留，不再事后扫描 `/tmp`。
   - 细化 `judge.mjs` 缺失判定（区分基建异常与模型自身失败）、`exp3` 双包新增测试检查与 `metadata.mjs` `usage` 累计逻辑；解除对 `field/lib.mjs` / `compat/plan.json` 的隐藏依赖。
   - 补强 `exp4`（真 `Close()` 失败）、`ord4`（跨桩 + 并发 `-race` + 非合作方不占 50 槽）、`im3`（最新消息同步）与 `exp3`（多排序/边界）验收断言，并修正主方案样稿的显著性表述。

如需针对其中某一部分展开更细的改动设计，或准备在正式仓库中落实修改，请告知范围。
