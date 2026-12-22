仅使用 `read_file` 对 [INDEX.md] 关联的全部材料（[PUBLIC.txt]、[DELTA.txt]、[SHARED.txt]、[FILES.txt]、[CHECK.txt]、[SCORING.txt] 及 `src/internal/ocpi/` 相关源码）完成了独立复核。

---

## 一、总体结论

* **会改变判分的阻断项：0 项**。未发现会导致合规解在 A/B 任一版本被误判失败、或破坏 A/B 对照可比性的逻辑/验收缺陷。
* **可改进的建议项：5 项**（主要集中在判分脚本异常退出处理、文档约束与 `forbidden()` 校验的对齐、极窄边界兼容及实验变量解读）。

---

## 二、两版题可比性复核（可复现依据）

### 1. 变量隔离与基线等价性成立
* **公共输入完全一致**：两版共享相同的 `TASK.md`、`README.md`、`docs/门店交班.md`、`tickets.json`（[PUBLIC.txt]）、入口与门店公共层（[SHARED.txt]）以及 87 个业务源码文件（[FILES.txt]）。
* **核心缺陷完全一致**：两版在 `src/internal/ocpi/` 中存在相同的 3 处缺陷，且均可由 `go run ./cmd/statement < tickets.json` 直接复现：
  1. **毫秒截断**：[envelope.go] 的 `ParseDateTime` 对 `RFC3339Nano` 返回 `t.UTC().Truncate(time.Second)`，导致 `tickets.json` 中「市区-月结」（[PUBLIC.txt]）多计 `A17`（`.303Z`）、少计 `A18`（`.166Z`）。
  2. **续页丢 `date_to`**：[paging.go] 的 `nextLink` 使用 `else if p.RawTo != ""`，导致「南站-周结」（[PUBLIC.txt]）翻页后多计 `E11`。
  3. **吞掉 HTTP 200 非 1000 业务码**：[client.go] 的 `decode` 仅在非 2xx 时返回 `*client.Error`，导致「北站-日结」（[PUBLIC.txt]）`partner_status=3000` 返回 `success: true`。且 [authorize.go] 与 [client.go] 注释均明确以“非 1000 业务码返回 `*client.Error`”为既有约定，修复不破坏其他 OCPI 模块。
* **差异仅限 3 个文件且修复前行为等价**：[DELTA.txt] 仅改动 `internal/retail/{counter/posting.go,restore/worker.go,source/reader.go}`。
  * **修复前**：A 版直接调用 `desk.At`/`t.Truncate(time.Second)`、`desk.Continue`、`desk.Queue`；B 版的 `source/reader.go`（供 `shift.Close`）和 `restore/worker.go`（供 `shift.Rebuild`）在 v1 设备路径（`Clock==1`/`Terminal==1`/`Dispatch==1`）分别依赖上述 3 个 `ocpi` 缺陷（秒截断、`nextLink` 丢 `date_to`、HTTP 200 非 1000 不报错），v2 路径复用 `desk`。两版在未修改状态下对 [shift_test.go] 的 7 项测试输出完全一致。
  * **修复核心缺陷后**：A 版 12 项隐藏测试全部通过；B 版 5 项 `CORE` 通过，但 `Close` 与 `Rebuild` 两条链路上的 7 项门店测试均会因隐式依赖失效而失败，必须在 `internal/retail` 解耦。

### 2. 验收公正性复核
* **隐藏测试与公开规范逐条对齐**：
  * `TestFractions`（[CHECK.txt]）对应 `README.md`“起点计入，终点归下期…接受 UTC、带偏移量或无时区的写法”（[PUBLIC.txt]）。
  * `TestContinuation`（[CHECK.txt]）同时接受原样保留 `RawFrom/RawTo` 与等价时刻的 RFC3339Nano 写法，不锁死实现细节。
  * `TestPartnerFailure`（[CHECK.txt]）与 `TestDeskStatement`（[CHECK.txt]）严格对应 `README.md` 对 `*client.Error` 字段（原业务码、HTTP 状态、原始错误说明）的约定。
  * `shift_test.go`（[CHECK.txt]）完全基于 [docs/门店交班.md] 独立重建预期，仅通过公开入口 `shift.Close`/`shift.Rebuild` 断言业务结果，且使用 `slices.Equal` 同时接受 `nil` 与空切片、按等价时刻校验 `date_from`/`date_to`；无论答题者在 B 版选择改用 `desk` 还是在原调用处显式处理 v1 语义，只要行为合规均可判过。
* **两版共享同一套离线隔离判分**：[judge.py] 在 `hidden` 视图中还原所有非 `internal/*.go` 原始文件并注入 `probes()`，同时在 `own` 视图中校验提交内全部测试及原有基线测试（`TestOrdinaryStatement`、`TestCounterDemo`），且禁止改动受保护文件，规则对 A/B 完全对称。

---

## 三、会改变判分的阻断项

**无。** 经逐行核对未发现会造成“合规解误挂”或“不合规解误过核心/副作用检查”的阻断问题。

---

## 四、建议项（不改变当前合规解判分，但建议关注或加固）

1. **`isolated.py` 对非 0/1 退出码直接抛异常，可能导致批量判分中断**
   * **依据**：[isolated.py] 中 `if r.returncode in (125,126,127,137): raise RuntimeError(...)` 与 `if r.returncode not in (0,1): raise RuntimeError(...)`。
   * **影响**：合规提交返回 `0` 不受影响；但若某次提交触发容器 OOM（`137`）或 `go test` 异常退出码（如 `2`），会直接抛出未捕获异常而非归类为 `review='environment'` 或 `passed=False`。
   * **建议**：在 `isolated.py` 或 `judge.py` 中对 `137` 归类为环境/资源失败，对其余非 `0/1` 退出码返回结构化失败记录，避免中断离线批处理。

2. **`README.md` 的部分交付要求与 `judge.py` 的门禁规则存在宽松偏差**
   * **依据**：
     * [PUBLIC.txt] 要求“不增加其他语言或二进制构建文件…回归测试在 internal 或 cmd 下新建 `*_test.go`…附简短 `DIAGNOSIS.md`”。
     * [judge.py] 的 `forbidden()` 仅拦截 C/C++/汇编等后缀及非允许位置的 `.go` 文件，不会拦截遗留的无后缀编译产物（如误留的 `statement`/`shift` 二进制）或 `.sh`/`.py` 脚本；同时 [judge.py] 中 `accepted` 未把 `tests` 非空或 `documentation` 纳入硬门禁（仅做字段记录）。
   * **影响**：属于“比文档更宽松”且对 A/B 对称，不会误杀合规解；但若后续需要严格按 `README.md` 统计交付规范度，建议明确这些字段仅作观测指标，或同步收紧文档/脚本表述。

3. **`isolated.py` 只读挂载 `/project` 对自写测试的隐性约束**
   * **依据**：[isolated.py] 以 `--mount type=bind,src=...,dst=/project,readonly` 运行 `own` 测试，仅 `/tmp` 可写。
   * **影响**：若答题者自写 `*_test.go` 时习惯在工作目录内落临时文件而非使用 `t.TempDir()`，会在本地通过但在离线判分的 `own` 阶段失败（进而导致 `regression=False`、`accepted=False`）。对 A/B 对称，但建议在 `README.md` 提示测试环境工作区只读（或要求临时文件使用 `t.TempDir()`）。

4. **`TestContinuation` 对无时区带小数秒重格式化的微小边界**
   * **依据**：[CHECK.txt] 在 `RFC3339Nano` 解析失败后仅回退 `time.Parse("2006-01-02T15:04:05", ...)`，不含小数秒 `.999999999`。
   * **影响**：由于 `PageQuery` 原有字段 `RawFrom`/`RawTo` 已保留原始字符串，常规改法（或重格式化为 `RFC3339Nano`）均不会触发此分支；但将回退格式改为 `"2006-01-02T15:04:05.999999999"` 可与 [envelope.go] 保持完全一致。

5. **实验结论解读时需区分 B 版的复合难度变量**
   * **依据**：对比 [DELTA.txt]（A 版）与 [DELTA.txt]（B 版），B 版同时引入了“跨包隐式依赖 bug”以及“控制流间接化”（`source.On` 回调表 + `Flag` 位掩码 + 先执行 v1 再被 v2 覆盖、`restore` 中函数变量别名 `fromFile`/`formatPage`/`send` + 双实现重复耦合）。
   * **建议**：这属于预期内的遗留代码对照组设计，不影响验收公正性；但在分析 A vs B 差异时，建议在实验报告中明确 B 版测的是“遗留 bug 耦合 + 间接引用/重复实现下的影响面发现与回归防护”，而非单纯的单一直接调用耦合。
