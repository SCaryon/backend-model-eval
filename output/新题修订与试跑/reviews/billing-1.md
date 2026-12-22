### 结论

基于 [INDEX.md] 所列材料（[PUBLIC.txt]、[CHECK.txt]、[FILES.txt] 及 `src/S`、`src/M`、`src/L` 源码）的静态复核，**未发现会改变判分的实质性阻断问题**。

> 核查范围说明：`diagnose.py` 引用的 `starters/{S,M,L}.zip`、`controls/{S,M,L}.json`、`repair.diff`、`witness.go.txt` 及 `vendor/` 目录未附在本复核包中，以上结论仅覆盖当前可见的题目文档、源码与验收逻辑本身。

---

### 核心一致性复核依据

1. **三处缺陷与 `ROOTS`、`tickets.json` 一一对应，且在 S / M / L 三套源码中完全一致**
   - 缺陷 1（时间亚秒截断）：[src/S/internal/ocpi/envelope.go]（M/L 同）中 `ParseDateTime` 对 `time.RFC3339Nano` 返回 `t.UTC().Truncate(time.Second)`；对应 [PUBLIC.txt] 的 `市区-月结`（起止 `.400Z` 被截断为 `.000Z`，导致 `A17` 多出、`A18` 漏出），对应 `ROOTS[0]`。
   - 缺陷 2（分页续页丢失 `date_to`）：[src/S/internal/ocpi/paging.go]（M/L 同）中 `nextLink` 使用 `if p.RawFrom != "" ... else if p.RawTo != ""`；对应 [PUBLIC.txt] 的 `南站-周结`（第 2 页丢失 `date_to`，多出窗口外记录 `E11`），对应 `ROOTS[1]`。
   - 缺陷 3（HTTP 200 非 1000 业务码未报错）：[src/S/internal/ocpi/client/client.go]（M/L 同）中 `decode` 仅检查 `httpStatus < 200 || httpStatus > 299`，未检查 `code != ocpi.StatusSuccess`；对应 [PUBLIC.txt] 的 `北站-日结`（`partner_status: 3000` 返回 `success: true` 且 `ids: []`），对应 `ROOTS[2]`。

2. **隐藏验收 `probe.go.txt` 与公开约定 `README.md` 契约一致**
   - [CHECK.txt] `TestFractions` 验证 `ParseDateTime`（UTC、带时区偏移、无时区）及 `ParsePageQuery` / `Contains` 的左闭右开毫秒窗口，与 [PUBLIC.txt] 的“起点计入，终点归下期”“所有已有时间写法继续可用，同一秒内不同时间的变化分别计入”“公共接口独立使用时也要保持约定”一致。
   - [CHECK.txt] `TestContinuation` 验证 `limit`、4 种 `date_from`/`date_to` 组合、顺序、`X-Total-Count`、`X-Limit` 与 `Link` 续页，与公开约定一致。
   - [CHECK.txt] `TestPartnerFailure` 验证 HTTP 200/503 + OCPI 2001/3000/3001 返回 `*client.Error` 并保留 `HTTPStatus`/`StatusCode`/`Message`，与公开约定逐条匹配。
   - [CHECK.txt] `TestLegacy` 验证原有 `limit=0`、`limit>maxLimit` 截断及正常 `WriteOK` 解码逻辑。

3. **判分脚本 `diagnose.py` 关键逻辑自洽**
   - 受保护文件校验（[CHECK.txt]）与新增入口限制（[CHECK.txt]）与 `README.md` 交付约束一致。
   - `repair` 将提交的业务代码与新增测试隔离（`isolated`）后注入 `internal/replaycheck/probe_test.go`，要求 `passed` 且 4 个隐藏用例全部 `pass`（[CHECK.txt]）。
   - `witnessed` 逐一将 `ROOTS` 回退为原版并嫁接提交方 `*_test.go` + `testdata`；对依赖新增内部实现而无法移植到 `clean` 的情况，通过 `unscorableAt` 标记为 `None`（待核查）而非计 0 分，与 `README.md` 声明一致。

---

### 阻断项

无。

---

### 可选建议（不改变正常作答的判分，属于健壮性/细节优化）

1. **`diagnose.py` 故障分类依赖子串匹配，存在极低概率误判为 `unscorableAt`**
   - 依据：[CHECK.txt] 中 `failed` 对 `logs=(r.stderr+'\n'+r.stdout)` 直接做 `'test timed out' in logs` 和 `'panic:' in logs` 子串检查；随后 [CHECK.txt] 只要 `old`/`1`/`2`/`3` 的 `failure` 不是 `None` 或 `'assertion'`，就会将 `witnessed` 置为 `None`。
   - 影响：如果答题者编写的回归测试在正常断言失败日志中恰巧输出了 `"panic:"` 或 `"test timed out"` 字样，会被误判为异常并转人工核查。
   - 建议：结合 `go test -json` 事件结构或仅检查标准 panic/timeout 特征行，避免被测试自定义日志误触发。

2. **`TestContinuation` 对 `Link` 中的时间筛选参数做原始字符串精确比对**
   - 依据：[CHECK.txt] 传入 `lo := "2030-10-01T03:00:00.245+03:00"`，并断言下一页 URL 的 `params.Get("date_from") == base.Get("date_from")`；而 [PUBLIC.txt] 允许“业务代码可以重构”。
   - 影响：虽然原代码 [src/S/internal/ocpi/paging.go] 已有 `RawFrom`/`RawTo` 字段及注释说明原样保留，正常修复不会改动此行为；但若答题者大改 `PageQuery` 并把 `Link` 中的 `date_from` 规范化为 UTC 字符串（`2030-10-01T00:00:00.245Z`），语义等价却会触发 `filter date_from changed`。
   - 建议：在 `TestContinuation` 中允许时间参数按 `ocpi.ParseDateTime` 语义相等，或在 `README.md` 中明确“续页链接原样保留查询参数值”。

3. **M 版本回放入口存在未使用的 `feed.cdrs` 字段**
   - 依据：[src/M/cmd/statement/main.go] 构造了 `feed.cdrs`，但因 M 版本不含 `internal/ocpi/cdrs` 模块，所有批次（含 `tickets.json` 中 `"stream": "cdr"` 的 `南站-周结`）均固定路由至 `sessions.NewProvider`。
   - 影响：不影响回放结果与判分（`sessions.Provider` 与 `cdrs.Provider` 共用 `ocpi.ParsePageQuery`/`Contains`/`WritePage`，且 `南站-周结` 带有 `start` 满足 `date_from` 必填校验），但可能让阅读 M 版 `cmd/statement/main.go` 的答题者短暂疑惑。
   - 建议：后续迭代时可清理 M 版中未使用的 `feed.cdrs` 及 `CDRs()` 方法（如不影响现有打包哈希约定）。
