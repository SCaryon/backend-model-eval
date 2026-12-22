仅基于对工作区文件的只读核查，结论如下：**A/B 两版题的单变量对照设计与隐藏验收基线整体可比、公正，未发现会系统性偏袒 A 或 B 的阻断性缺陷；但判分脚本中存在 1 处条件触发的判分逻辑缺陷（可能误杀合法提交），以及若干值得收紧的鲁棒性与文档对齐建议。**

---

### 一、会改变判分的阻断项（Blockers）

#### 1. 判分脚本用“后缀匹配 + 计数等于 2”校验原有测试，合法新增同名测试会误判 `accepted=False`
- **位置**：[SCORING.txt]、[SCORING.txt]
- **可复现依据**：
  - `isolated.py` 记录测试键为 `e['Package'] + '/' + e['Test']`（[SCORING.txt]）。
  - `judge.py` 计算 `regression` 的逻辑为：
    ```python
    original=[name for name,v in own['cases'].items() if v=='pass' and name.endswith(('/TestOrdinaryStatement','/TestCounterDemo'))]
    regression=own['passed'] and len(original)==2
    ```
  - `README.md` 明确鼓励在 `internal/` 或 `cmd/` 下新建 `*_test.go` 回归测试（[PUBLIC.txt]）。若答题者在其他包（例如 `internal/ocpi/statement_test.go` 或 `internal/retail/counter/counter_test.go`）中新增了一个名为 `TestOrdinaryStatement` 或 `TestCounterDemo` 的测试且全部通过，`len(original)` 会变为 `3`，导致 `regression=False`，进而使 `accepted` 从 `True` 翻转为 `False`（即使 `business=True`、`own['passed']=True`、`blocked=[]`）。
  - 反向也存在绕过缺口：若在某包抑制其中一个原测试并在另一包新增同名空测试，`len(original)` 仍为 `2`（虽然 `hidden` 侧仍会跑原测试，不会放过业务错误，但 `own` 侧的原测试语义失真）。
- **修复建议**：改为按完整包路径精确检查两个原测试均为 `'pass'`：
  `github.com/wolffseb/cli-cpms/cmd/statement/TestOrdinaryStatement` 与 `github.com/wolffseb/cli-cpms/internal/shift/TestCounterDemo`。

> 注：除上述条件触发的判分缺陷外，未发现会导致 A/B 不可比、或在正常实现下必然误判/漏判的阻断项。

---

### 二、两版题可比性与验收公正性核对（可复现依据）

1. **单变量控制严格成立**：
   - **公开材料完全一致**：`TASK.md`、`README.md`、`docs/门店交班.md`、`tickets.json` 为两版共用（[INDEX.md]、[PUBLIC.txt]）。
   - **共享源码与入口完全一致**：`cmd/statement`、`cmd/shift`、`internal/shift`、`internal/retail/desk`、`internal/retail/wire` 及 `src/` 下全部 87 个文件相同（[SHARED.txt]、[FILES.txt]）。
   - **差异仅限 3 个门店内部文件**：`internal/retail/counter/posting.go`、`internal/retail/restore/worker.go`、`internal/retail/source/reader.go`（[DELTA.txt]）。

2. **三处核心故障与初始基线在 A/B 完全同源且对称**：
   - 故障 1：`ocpi.ParseDateTime` 对 RFC3339Nano 做了 `.Truncate(time.Second)`（[envelope.go]），导致 `tickets.json` 中“市区-月结”多单 `A17`、少单 `A18`。
   - 故障 2：`PageQuery.nextLink` 使用 `else if p.RawTo != ""`（[paging.go]），导致“南站-周结”续页丢失 `date_to` 而多单 `E11`。
   - 故障 3：`client.decode` 仅判断 HTTP 非 2xx，未对 HTTP 200 且 `status_code != 1000` 返回 `*client.Error`（[client.go]），导致“北站-日结”显示成功。
   - **初始状态一致**：未修改前，A 与 B 在 `TestOrdinaryStatement`、`TestCounterDemo` 以及全部隐藏门店测试 `shift_test.go`（`Clock/Terminal/Dispatch` v1/v2 组合）上行为等价且均可通过：
     - A 直接调用 `desk.At`/`Truncate`、`desk.Continue`、`desk.Queue`（[DELTA.txt]）。
     - B 的 `counter`（经 `source.On["in"/"out"/"done"]`）与 `restore`（经包级函数变量 `fromFile`/`formatPage`/`send`）在 v1 分支上恰好隐式依赖上述 3 个 OCPI 缺陷（[DELTA.txt]）；修好 OCPI 后若不解耦，B 的 6 个 `SIDES` 测试和 `TestMixedShifts` 会全部失败，准确测量“隐式遗留耦合发现与解耦能力”。

3. **B 版依赖完全可发现、无“猜谜”成分**：
   - `README.md` 明确提示仓库需同时兼容门店交班和历史重建并指向 `docs/门店交班.md`（[PUBLIC.txt]）。
   - `docs/门店交班.md` 对 `Clock`/`Terminal`/`Dispatch` v1/v2 规则、参数个数、队列映射给出了无歧义规范（[PUBLIC.txt]），且 `CHECK.txt` 中的 `shift_test.go`（[CHECK.txt]）与文档逐条一致。
   - B 的两处耦合路径均直接导入 `internal/ocpi` 与 `internal/ocpi/client` 并引用 `ParseDateTime`、`WritePage`、`(*client.Client).Get`，可通过常规引用搜索定位；且 `internal/retail/desk/desk.go` 已提供可用的 `desk.At`/`desk.Continue`/`desk.Queue`（[SHARED.txt]）。

4. **隐藏测试覆盖与防绕过合理**：
   - `CHECK.txt` 共 12 个测试（`CORE` 5 个 + `SIDES` 6 个 + `TestMixedShifts` 1 个），与 `base.py` 中 `ALL` 清单完全一一对应（[SCORING.txt]）。
   - `protocol_test.go` 直接测 `ocpi.ParseDateTime`、`ocpi.ParsePageQuery`、`ocpi.WritePage`、`client.Client.Get`（[CHECK.txt]），防止 B 版通过保留旧 buggy 函数并另起新函数来绕过解耦，且在 A/B 上完全一致。

---

### 三、建议（Suggestions，不直接改判或仅极低概率触发）

1. **明确 `internal/ocpi` 与 `internal/ocpi/client` 现有导出签名需保持兼容**
   - **依据**：`README.md` 允许“在 internal 下重构或新增 Go 业务代码”（[PUBLIC.txt]），但隐藏测试 `protocol_test.go` 直接依赖 `ocpi.ParseDateTime`、`ocpi.ParsePageQuery`、`ocpi.PageQuery.Contains`、`ocpi.WritePage`、`ocpi.WriteStatus`、`ocpi.WriteError`、`ocpi.WriteOK`、`client.New`、`client.Options`、`client.Error` 等导出符号（[CHECK.txt]）。其中 `ParseDateTime`/`ParsePageQuery`/`WritePage`/`client.Error` 未被 `cmd/statement/main.go` 直接引用，若答题者大幅重构改名会导致隐藏测试编译失败。建议在 `README.md` 中补一句“保持 `internal/ocpi`、`internal/ocpi/client` 与 `internal/shift` 现有导出接口签名不变”。

2. **明确允许新建 `*_test.go` 的目录范围，避免根目录测试被静默拦截**
   - **依据**：`README.md` 写“回归测试请新建 `*_test.go`，允许在 `cmd` 内新增测试”（[PUBLIC.txt]），而 `judge.py` 的 `forbidden()` 只放行 `internal/` 和 `cmd/` 下的新 `*_test.go`，根目录新建 `*_test.go` 会进入 `blocked`（[SCORING.txt]）。建议在 `README.md` 中明确写为“在 `internal/` 或 `cmd/` 下新建 `*_test.go`”。

3. **增强 `isolated.py` 对 `go test` 非 0/1 退出码的容错**
   - **依据**：[SCORING.txt] 中 `if r.returncode not in (0,1): raise RuntimeError('container unavailable '+r.stderr[:300])`。若提交内容触发 `go` 工具返回退出码 `2`（如包结构/语法/构建元信息异常），会被误抛为容器不可用异常而非记录为该提交失败。建议区分 docker 启动失败（例如 125/126/127）与 `go test` 自身非 0 退出码。

4. **统一 `vendor/` 改动与非 `.go` 可构建文件的受保护策略**
   - **依据**：
     - [SCORING.txt] 仅对 `n not in old and n.startswith('vendor/')` 触发 `review='review changed build inputs'`，修改已有 `vendor/` 文件虽会被 `blocked` 拦截为 `accepted=False`，但不会进入同一 review 分支；建议统一为 `n.startswith('vendor/') or n in ('go.mod','go.sum')`。
     - `isolated.py` 启用了 `CGO_ENABLED=1`（[SCORING.txt]），而 `judge.py` 的 `additional` 会把非 `.go` 新增文件一并拷入 `hidden`（[SCORING.txt]）。建议对 `internal/` 下非 `.go` 的构建相关扩展名（如 `.c`/`.h`/`.s`/`.syso`）或在 `isolated.py` 中按需关闭 `CGO_ENABLED=0`（若纯 Go 工程不需要 cgo），以减少额外攻击面和构建差异。
