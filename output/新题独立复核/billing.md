# 合作方对账 · agy 只读评审原文

[回到复核结论](README.md) · [客户端记录](agy.json)

下文为 agy 的意见，未逐条采纳。省略读取进度，临时路径改为送审包内的文件名。共读取 29 个不同文件。

---

基于对 `INDEX.md`、`PUBLIC.txt`、`CHECK.txt`、`FILES.txt` 及 `src/{S,M,L}` 源码的只读评审，整体上这是一道**闭环清晰、可离线复现、三类现象与三个根因一一对应**的排障评测题，但在**验收脚本（`diagnose.py`）**、**隐藏测试（`probe.go.txt`）**以及**题目难度梯度与信息泄露**方面存在若干明确问题。以下按严重程度列出具体问题与依据。

---

### 一、验收脚本 `diagnose.py` 的缺陷（可能误杀合法提交或崩溃）

#### 1. `testdata/` 夹具被 `submitted` 保留，却被 `newtests` 遗漏，导致 `witnessed` 误判为 0（高）
- **依据**：`CHECK.txt` 中 `diagnose.py`：
  ```python
  newtests={n:v for n,v in candidate.items() if n.endswith('_test.go') and n not in old}
  submitted={n:v for n,v in candidate.items() if n.endswith('.go') or n in old or 'testdata' in Path(n).parts}
  ...
  checks={'repair':{...},'submitted':submitted,'clean':{**clean,**newtests},'old':{**old,**newtests}}
  for i,f in enumerate(ROOTS):checks[str(i+1)]={**clean,**newtests,f:old[f]}
  ```
- **问题**：`submitted` 明确允许答题者在 `testdata/` 下放测试夹具，但构造 `clean` / `old` / `1` / `2` / `3` 环境时只合入了 `newtests`（仅 `*_test.go`），未合入新增的 `testdata/` 文件。只要答题者的新回归测试读取了自建 `testdata/` 文件，`submitted` 能通过，但 `clean` 会因找不到文件失败，进而 `detects()` 全部返回空，`witnessed` 被误判为 `0`。

#### 2. 交叉验证将答题者测试直接嫁接到参考补丁 `clean`，会误杀合理的白盒测试或内部重构（高）
- **依据**：`CHECK.txt` 中 `checks['clean']={**clean,**newtests}` 及 `detects(r)`：
  ```python
  if r['buildFailed'] or not outcomes['clean']['passed'] or not outcomes['submitted']['passed']:return []
  ```
- **问题**：
  - `README.md`（`PUBLIC.txt`）只要求「对外响应格式、业务状态和接口约定不变」「新增可单独执行的 Go 回归测试」，并未限定回归测试只能调用既有导出接口、不能调用新增辅助函数。
  - 若答题者在修复时抽取了内部辅助函数、修改了非导出函数（如 `nextLink` / `decode`）签名，或拆出了非 `_test.go` 的测试辅助文件，并在新增 `*_test.go` 中引用，则 `repair` 与 `submitted` 均通过，但 `clean` 编译失败（`buildFailed`），导致 `witnessed` 被直接判为 `0`。

#### 3. `protected` 对既有 `*_test.go` 做字节级锁定，与 `README.md` 表述存在歧义（中）
- **依据**：
  - `PUBLIC.txt` `README.md`：「保留原始客服记录、回放工具、依赖与旧测试。新增可单独执行的 Go 回归测试」
  - `CHECK.txt` `diagnose.py`：
    ```python
    protected=[n for n,v in old.items() if (not n.endswith('.go') or n.startswith(('vendor/','cmd/statement/')) or n.endswith('_test.go')) and candidate.get(n)!=v]
    if protected:raise ValueError('contract or old tests changed: '+str(protected))
    ```
- **问题**：工程中唯一的旧测试是 `cmd/statement/main_test.go`。答题者若保留 `TestOrdinaryStatement` 不变、但在该文件末尾追加回归测试函数，会被直接判 `ValueError`。建议在 `README.md` 明确写明「不要修改任何既有文件（包括 `cmd/statement/main_test.go`），请新建独立的 `*_test.go` 文件」。

#### 4. `read(d)` 未排除隐藏目录（如 `.git/`），且包级失败/超时会触发 `RuntimeError`（中）
- **依据**：`CHECK.txt` `diagnose.py`：
  - `not p.name.startswith('.')` 只检查文件名，不检查父路径；若提交目录含 `.git/`，会把 `.git/objects/...` 全部读入 `candidate`。
  - `if r.returncode and not bad and 'fail' not in cases.values(): raise RuntimeError('incomplete Go run ...')`：若测试在 `TestMain`/`init()` 中 panic 或触发 `-timeout=40s`，`go test -json` 可能只有包级 `Action == "fail"`（无 `'Test'` 字段），导致 `cases` 中没有 `'fail'`，本应记为测试失败却抛出基础设施异常 `RuntimeError`。
  - 另外，`TemporaryDirectory(dir='/private/tmp', ...)` 硬编码了 macOS 路径，在 Linux 评测机上会直接失败。

#### 5. `DIAGNOSIS.md` 自动验收仅校验非空，与交付要求脱节（低）
- **依据**：`PUBLIC.txt` 要求记录「从哪条现象入手、实际确认的原因、复现命令和修复前后证据」，而 `CHECK.txt` 仅校验 `len(candidate['DIAGNOSIS.md'].strip())>0`。若没有配套人工/裁判复核，任意单字符都能拿满分。

---

### 二、隐藏验收测试 `probe.go.txt` 的覆盖漏洞

#### 1. 未直接校验 `ocpi.ParseDateTime` 的亚秒精度，存在绕过 `envelope.go` 修复的假阳性（中）
- **依据**：`CHECK.txt` `probe.go.txt` 中：
  - `TestFractions` 仅通过 `ocpi.ParsePageQuery` + `p.Contains` 测试，未直接测 `ocpi.ParseDateTime`；
  - `TestLegacy` 虽然调用了 `ocpi.ParseDateTime(f)`（含 `"2030-02-03T00:00:00.123"`），但丢弃了返回值 `_`，只检查 `e != nil`。
- **问题**：如果答题者在 `paging.go` 的 `ParsePageQuery` 里绕开 `ParseDateTime` 自己解析时间，而保留 `src/S/internal/ocpi/envelope.go#L101-L106` 中的 `.Truncate(time.Second)` 缺陷，`repair`（隐藏测试）仍会全部通过。同时无时区后缀但带小数秒的时间（如 `"2030-12-28T11:00:00.151"`）未在 `TestFractions` 中验证精度。

#### 2. `TestPartnerFailure` 未校验失败原因 `ce.Message` 是否透传（低-中）
- **依据**：`PUBLIC.txt` `README.md` 明确要求「合作方拒绝的批次不能记为成功，也不能吞掉失败原因」，但 `CHECK.txt` `TestPartnerFailure` 传入了 `"not ready"`，断言却只检查了 `errors.As(e, &ce) && int(ce.StatusCode) == code && ce.HTTPStatus == 200`，未校验 `ce.Message == "not ready"`。

#### 3. `TestContinuation` 未校验响应体数据顺序与 `X-Limit` / 仅 `date_to` 场景（低）
- **依据**：`CHECK.txt` `TestContinuation` 未解码 `w.Body` 校验每页返回的切片元素与顺序（`README.md` 要求「按照原有顺序返回」），也未校验 `X-Limit` 头、`rel="next"` 后缀以及仅有 `date_to` 无 `date_from` 的情况。

---

### 三、题目设计与 S / M / L 难度梯度的结构性问题

#### 1. `S / M / L` 三档的定位难度区分度较弱（中-高）
- **依据**：`INDEX.md`、`FILES.txt` 与 `PUBLIC.txt` 中 `cmd/statement/main.go`。
- **问题**：`README.md` 直接给出了本地回放入口 `go run ./cmd/statement < tickets.json`，而 `cmd/statement/main.go` 仅直接 import 了 `internal/ocpi` 和 `internal/ocpi/client` 两个包。`M` 和 `L` 新增的 33 / 77 个业务文件（`internal/core`、`internal/ocpp`、`internal/simulator`、`internal/ocpi/{locations,sessions,cdrs,commands,tokens,push,credentials}` 等）与 `cmd/statement/main.go` **完全没有调用关系**。任何从回放入口顺着调用链排查的答题者都会直接进入那两个包，三档工程的实际定位路径几乎完全一致。

#### 2. 缺陷所在文件的原始注释直接泄露了正确逻辑与 bug 位置（中）
- **依据**：三个缺陷均为单行/半行级明显注入，且紧邻的原始上游注释与错误代码直接矛盾：
  - `src/S/internal/ocpi/envelope.go#L97-L106`：注释写明 `allows fractional seconds`，紧接着下一行是 `t.UTC().Truncate(time.Second)`。
  - `src/S/internal/ocpi/paging.go#L65-L93`：注释写明 `keeping the client's filters`，紧接着是 `if p.RawFrom != "" { ... } else if p.RawTo != "" { ... }`。
  - `src/S/internal/ocpi/client/client.go#L7-L8` 与 `src/S/internal/ocpi/client/client.go#L113-L114`：注释直接写出修复条件 `a non-2xx status or a status_code other than 1000 comes back as an *Error`，而 `decode()` 中唯独漏了 `code != ocpi.StatusSuccess`。
- **影响**：这使评测更偏向「按注释修显眼笔误」，而非真实复杂工程中的根因排查。

---

### 总结建议（按优先级）
1. **必修（`diagnose.py`）**：将新增的 `testdata/` 一并合入 `newtests`；修复 `read()` 跳过隐藏目录；区分包级超时/panic 失败与容器基础设施异常；移除 `/private/tmp` 硬编码；在 `README.md` 明确「禁止修改既有测试文件，需新建 `*_test.go`」及「回归测试仅依赖既有导出接口」。
2. **建议补强（`probe.go.txt`）**：在 `TestFractions`/`TestLegacy` 中直接断言 `ocpi.ParseDateTime` 的亚秒返回值；在 `TestPartnerFailure` 中断言 `ce.Message`；在 `TestContinuation` 中校验响应体数据与顺序。
3. **可选优化（题目设计）**：如希望拉开 `S / M / L` 定位梯度，需让回放路径或故障现象经过对应档位的真实业务调用链，并清理/弱化直接剧透修复条件的原始注释。
