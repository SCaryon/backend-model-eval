基于 [INDEX.md]、[TASK.md]、[BOUNDS.md]、[grade.py] 与 [oracle_test.go.txt] 的静态独立复核结果如下（严格遵循 [INDEX.md] 阻断项最多三项上限，并与非阻断建议区分）：

---

### 一、会改变判分的阻断项（会导致误判，共 3 项）

#### 1. 实时会话（OCPI `Session`）及话单/红冲多项必选契约完全未验收，导致残缺实现被误判通过（假阳性）
* **规则依据**：
  * [TASK.md] 要求“**实时会话**、合作方话单、红冲单与状态恢复均须对齐”。
  * [BOUNDS.md] 第 4 节要求：① 实时 `Session` 与最终 `CDR` 的 `charging_periods` 产生可计费占桩时长时输出 `{"type": "PARKING_TIME", "volume": ...}`（小时，4 位小数）；② `CDR` 携带锁定的 `tariffs` 快照（`parking_price > 0` 时含 `PARKING_TIME` `price_components`）及 `total_parking_time`（`json.Number`，小时，无占桩输出 `0`）；③ `cdr_credit` 保留原话单费率并反向冲销含占桩费在内的全部金额。
* **可复现依据**：
  1. **实时 `Session` 零调用（死代码）**：[oracle_test.go.txt] 导入了 `internal/ocpi/sessions` 并在 `fetchOCPIList` 的 `else` 分支（[oracle_test.go.txt]）编写了 `sessions.NewProvider` 路由调用，但全文 6 处调用点（[L415]、[L490]、[L577]、[L612]、[L675]、[L728]）全部传入 `"cdrs"`，**从未调用 `fetchOCPIList("sessions")`**。完全不改动 `internal/ocpi/sessions`（仅在 `StopTransaction` 生成 `CDR` 时计算占桩费）的实现可 100% 通过判分。
  2. **`CDR` 快照与时长数值漏检**：[oracle_test.go.txt] 仅断言 `c["total_parking_time"] != nil` 和存在 `dm["type"] == "PARKING_TIME"`，未校验 `total_parking_time` 与 `volume` 的小时值及无占桩时输出 `0`（[L490-L504] 也未断言不输出 `PARKING_TIME` 维度），且全文**从未访问 `c["tariffs"]`**（旧会话 `CDR` 错误携带新费率或漏掉 `PARKING_TIME` 组件均不会失败）。
  3. **`cdr_credit` 冲销不完整**：[oracle_test.go.txt] 仅校验 `total_cost.before_taxes == -6.0000`，未校验 `total_cost.taxes`、`total_parking_cost`、`total_parking_time` 及原话单 `tariffs` 快照保留。

#### 2. 重启恢复测试复用内存中同一 `*config.Config` 指针并以优雅关闭代替崩溃，同时漏测 `tariff: null` 与 `parking_price == 0` 口径，导致假持久化与状态破坏实现被误判通过（假阳性）
* **规则依据**：
  * [BOUNDS.md] 第 3 节要求：`tariff_set` 支持 `"tariff": null`（切换为免费费率）；“当前生效费率与活跃会话状态须随状态文件持久化，且程序加载升级前不含新字段的旧版状态文件须平滑兼容”。
  * [BOUNDS.md] 第 2 节要求：“当 `parking_price == 0` 时，保持系统原有的全程 `TIME` 计时与计费行为不变。”
* **可复现依据**：
  1. **复用内存 `r.cfg` 导致未落盘费率照样通过重启测试**：`newRig`（[oracle_test.go.txt]）仅加载一次 `r.cfg`；`r.restart()`（[L161-L169]）只重新打开 `state.Open(r.stateF)`，却**未从 YAML 重新加载 `r.cfg`**，直接在 `r.boot()`（[L128-L130]）把重启前同一个 `r.cfg` 指针传回 `core.New(r.cfg, ...)`。若实现在 `tariff_set` 时仅原地修改 `r.cfg.OCPI.Tariff` 内存字段、**完全不将动态费率持久化到 `state.json`**，[L666-L686] 中重启后的 `tx2` 仍会从被污染的 `r.cfg` 读到 `T-AFTER-BOOT`（`16000`）而误判通过。
  2. **优雅 `Close()` 掩盖非实时落盘，且旧状态测试无活跃会话**：`r.restart()` 先调用 `r.shutdown()` 执行 `r.svc.Close()`（[L155-L162]），仅在 `Close()` 时落盘而在 `tariff_set` / `StatusNotification` 时不持久化的实现在真实崩溃下会丢失状态却能通过；旧状态兼容测试（[L688-L699]）仅写入无活跃交易的 JSON 且未执行任何操作，无法检出旧版在途交易恢复崩溃问题。
  3. **漏测 `"tariff": null` 与 `parking_price == 0`**：Oracle 全部 6 个测试均配置 `parking_price > 0`，既未测试 `"tariff": null` 切换免费费率及其重启持久化（防止重启回退为 YAML 非空费率），也未测试 `parking_price == 0` 且 `time_price > 0` 时进入停充状态仍按全程 `TIME` 计费（无条件在 `SuspendedEV` 暂停 `TIME` 计时的违规实现可通过）。

#### 3. 判分器默认关闭 `-race` 且对并发 Oracle 测试硬编码 `race=False`，同时目录边界校验存在绕过漏洞，导致竞态与越界修改被误判通过（假阳性）
* **规则依据**：
  * [BOUNDS.md] 要求：“交付可离线编译并通过 `go test -mod=vendor -race ./...` 的 Go 工程。允许修改 `internal/` 下的业务源码及新增测试文件……严禁修改 `go.mod`、`go.sum`、`vendor/`、`LICENSE`、`TASK.md` 或 `BOUNDS.md`。”
* **可复现依据**：
  1. **竞态检测缺失**：[grade.py] 的 `grade(..., race: bool = False)` 与 CLI `--race`（[L210]）默认不开启 `-race`；且第 179 行 `runner(work, "./internal/parkingcheck", race=False)`（[grade.py]）**硬编码 `race=False`**。即使评分时显式传入 `--race`，唯一必然触发 Unix Socket 后台协程（`srv.Serve(ctx)`）在线 `tariff_set` 与 OCPP/OCPI 并发访问的 Oracle 测试也不会启用竞态检测，无锁并发读写生效费率的实现若未自写并发单测即可逃逸。
  2. **`internal/` 越界修改、删除 `vendor/` 文件与 `rc_ora` 漏检**：`inspect_workspace`（[grade.py]）仅遍历候选目录现存文件，对于非 `protected` 的路径：① 在 `internal/` 之外（如 `cmd/` 或根目录）新增或修改非测试 `.go` 文件仅记录到 `changed_biz_files`（[L75-L78]），**不会加入 `violations`**；② 删除未列入 `manifest["protected"]` 的 `vendor/` 文件不会触发 [L68-L70] 的 `candidate.rglob` 检查；③ [L179-L190] 未将 `rc_ora == 0` 纳入 `checks` 判定。

---

### 二、非阻断改进建议（当前不直接改变判分，供完善口径与健壮性）

1. **消除 [BOUNDS.md] 两处字段口径歧义（防止修复阻断项 1 补齐精确断言时产生假阴性误杀）**：
   * **宽限期内 `total_parking_cost` 输出策略**：[BOUNDS.md] 表述为“可选 `total_parking_cost`（当 `parking_price > 0` 时输出……）”，当 `parking_price > 0` 但停充未超宽限期（计费为 `0`）时，究竟必须输出 `0` 还是可省略存在字面歧义（当前 [oracle_test.go.txt] 对 `nil` 和 `0` 均放行，暂不误杀，建议文档统一表述）。
   * **占桩时长字段是否含步长取整**：[BOUNDS.md] 与 [L21-L22] 未明确 `total_parking_time` 与 `PARKING_TIME` 的 `volume` 是填“扣减宽限期后的实际超出秒数折算小时”还是“经 `parking_step_size` 向上取整后的秒数折算小时”；在补充数值断言前须在文档中明确定义。
2. **补充保留目录声明、边缘状态覆盖与超时报告兜底**：
   * [grade.py] 将 `internal/parkingcheck/` 判为违规保留包，建议在 [BOUNDS.md] 中显式声明，避免候选工程偶发命名冲突。
   * 建议在 [oracle_test.go.txt] 中补充 `SuspendedEVSE` 状态及 `StatusNotification` 缺省/零 `timestamp` 回退当前时钟（[BOUNDS.md]）用例，并在 [grade.py] / [L148] 捕获 `subprocess.TimeoutExpired` 以确保死锁超时仍能输出结构化 JSON 报告。
