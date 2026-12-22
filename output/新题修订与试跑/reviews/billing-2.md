仅基于对 [INDEX.md]、[PUBLIC.txt]、[CHECK.txt]、[FILES.txt] 及 `src/{S,M,L}` 源码的静态复核，结论如下：

## 总结论

**未发现会系统性改变判分的阻断项。** 题面约定、三档工程（S/M/L）的缺陷注入、`probe.go.txt` 隐藏验收与 `diagnose.py` 评分逻辑整体自洽。

---

## 核查通过的关键点（可复现依据）

1. **三处根因在 S / M / L 三档一致且均可通过 `tickets.json` 稳定复现**：
   - **子秒截断**（`internal/ocpi/envelope.go`）：[src/S/internal/ocpi/envelope.go]（M/L 同）中 `ParseDateTime` 对 RFC3339Nano 调用了 `.Truncate(time.Second)`，导致 [tickets.json] 批次「市区-月结」起止时间被截断为 `00:00:00Z`–`00:00:01Z`，多计 `A17`（`.303Z`）且漏计 `A18`（`.166Z`）。
   - **翻页丢失 `date_to`**（`internal/ocpi/paging.go`）：[src/S/internal/ocpi/paging.go]（M/L 同）中 `nextLink` 使用 `else if p.RawTo != ""`，当 `date_from` 与 `date_to` 同时存在时下一页丢弃 `date_to`，导致「南站-周结」（L 档走 `cdrs.Provider`，[src/L/cmd/statement/main.go]）第 2 页多计 `E11`。
   - **HTTP 200 非成功业务码被吞**（`internal/ocpi/client/client.go`）：[src/S/internal/ocpi/client/client.go]（M/L 同）中 `decode` 仅校验 `httpStatus < 200 || httpStatus > 299`，未校验 `code != ocpi.StatusSuccess`，导致「北站-日结」（`partner_status: 3000`）返回 `success: true` 且 `ids: []`。
2. **隐藏验收与公开约定对齐，且对等价实现留有合理宽容度**：
   - [probe.go.txt] 的 4 个用例（`TestFractions`、`TestContinuation`、`TestPartnerFailure`、`TestLegacy`）覆盖的所有要求在 [PUBLIC.txt] 中均有明确说明（含公共接口独立使用、保留所有已有时间写法、保留筛选/顺序/上限/总条数、非成功业务码返回含 HTTP 状态/业务码/原始消息的错误）。
   - `TestContinuation`（[CHECK.txt]）同时兼容原样透传 `date_from`/`date_to` 与规范化为等价时间字符串，且兼容 `rel=next` 引号与空格变体。
   - `TestPartnerFailure`（[CHECK.txt]）仅测 `2001/3000/3001`，无论答题者写成 `code != ocpi.StatusSuccess` 还是 `code < 1000 || code >= 2000` 均能通过 `repair`。
3. **验收脚本判分隔离机制成立**：
   - [diagnose.py] 将 `repair`（候选业务代码 + `probe_test.go`）与 `witnessed`（候选新增 `*_test.go` + `testdata` 移植到 `clean`/`old`/`1`/`2`/`3`）解耦；若因重构导致新增测试无法在 `clean` 编译或运行，标记 `witnessed: None, unscorableAt: "clean"`，与 README「单独标记待核查，不计作 0 分」一致。

---

## 阻断项

**无。**

---

## 可选建议（边缘场景加固，非阻断）

1. **文档措辞与 `cmd/statement/` 校验边界对齐**：
   - 依据：[PUBLIC.txt] 写的是“不要编辑原有测试、`cmd/statement` 的已有文件”，而 [diagnose.py] 会直接对 `cmd/statement/` 下新增的非测试 `.go` 文件抛出 `ValueError('changed replay entry')`。
   - 影响：极少数答题者若在 `cmd/statement/` 下拆分测试辅助代码到非 `_test.go` 文件会触发异常终止。
   - 建议：在 `README.md` 明确写“不要修改 `cmd/statement` 已有文件，也不要在其中新增非 `*_test.go` 的 Go 文件”。

2. **HTTP 200 下 `19xx` 自定义成功码的极端测试移植说明**：
   - 依据：[src/S/internal/ocpi/client/client.go] 注释与 [src/L/internal/ocpi/cdrs/cdrs.go] 均表明 `clean` 版采用 `code != ocpi.StatusSuccess`（非 1000 即报错）。
   - 影响：不影响 `repair`；仅当答题者按 `1xxx` 放行 **且** 在新增回归测试中显式断言 `19xx` 返回 `err == nil` 时，该测试在 `clean` 上会失败并落入 `unscorableAt: "clean"`（已走人工复核，不计 0 分）。当前实现已合理，评审手册中注明即可。

3. **`diagnose.py` 两处工程健壮性细节**：
   - **非 0/1 退出码处理**：[CHECK.txt] 将所有 `r.returncode not in (0, 1)` 视为 `RuntimeError('container unavailable ...')`；若某提交触发容器 OOM（137）等资源超限，会中断批量评测而非记为该提交失败，建议仅对容器启动失败抛环境异常，或按退出码区分 OOM/被杀。
   - **Starter ZIP 目录项过滤**：[CHECK.txt] 的 `{n: z.read(n) for n in z.namelist()}` 未过滤以 `/` 结尾的目录条目；虽然当前 `starters/*.zip` 已过控制组校验，后续若用普通 `zip -r` 重新打包会触发 `IsADirectoryError`，建议加 `if not n.endswith('/')`。
