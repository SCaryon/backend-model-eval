基于只读复核（仅读取 [INDEX.md]、[TASK.md]、[BOUNDS.md]、[grade.py]、[oracle_test.go.txt]），结果如下：

---

### 一、会改变判分的阻断项

1. **`-race` 竞态检测默认关闭，与交付边界不一致**
   - **依据**：
     - [BOUNDS.md] 要求：`交付可离线编译并通过 go test -mod=vendor -race ./... 的 Go 工程`。
     - [grade.py] 中 `grade(..., race: bool = False, ...)` 默认值为 `False`，且 CLI 参数 `--race`（[grade.py]）为 `store_true` 可选开关。
     - 当未显式传入 `--race` 时，[run_go_tests_local] 与 [run_go_tests_docker] 均设置 `CGO_ENABLED=0` 且不带 `-race` 参数。
   - **影响**：若评测调度方直接执行 `python3 grade.py <candidate>`（未加 `--race`），存在 data race 的提交将通过全部检查并被判为 `passed: true`。

---

### 二、定向复核未发现误判阻断项的条目

- **实时 Session 请求**：[fetchOCPIList("sessions")] 与 [TestL1_GracePeriodMultiPauseAndExactVAT] 在 `t0+31m` 先上报 `Charging` 关闭累计 11m 停充时段（扣除 5m 宽限期后为 6m = `0.1` 小时），再请求 `GET /ocpi/2.3.0/cpo/sessions?date_from=2020-01-01T00:00:00Z` 校验 `PARKING_TIME` 为 `6.0/60`（容差 `0.00011`），与 [BOUNDS.md] 一致。
- **CDR 费率与红冲**：[requireTariff] 与 [TestL2_LiveTariffHotUpdateInFlightIsolationAndCredit] 验证了 `cOld`/`cNew` 各自锁定费率快照、`cdr_credit` 保留 `T-NEW` 费率并将 `total_cost`、`total_parking_cost`、`total_energy_cost`（含税前与税额）精确取反，与 [BOUNDS.md] 一致。
- **重启重新载入配置**：[restart] 与 [TestL2_CrashRestartAndLegacyStateBackwardCompat] 会关闭服务、重新加载原始 `T-BOOT` YAML 配置并重新打开 `state.json`，验证重启后在途会话 `tx1` 延续 `T-BOOT`、新会话 `tx2` 沿用持久化的 `T-AFTER-BOOT`，且无新字段的旧版 `state.json` 可正常加载，与 [BOUNDS.md] 一致。
- **目录边界**：[inspect_workspace] 校验 `manifest["protected"]` 哈希、禁止修改或删除 `internal/` 以外的已有文件及 `vendor/`、允许在 `internal/` 下改业务代码及在非 `vendor/` 下新增 `*_test.go`，整体与 [BOUNDS.md] 一致。

---

### 三、建议（不直接导致常见实现误判，但建议对齐）

1. **在 `BOUNDS.md` 中声明保留包路径 `internal/parkingcheck/`**：[grade.py] 将 `internal/parkingcheck/` 视为保留路径并拒绝候选人在该路径下放文件（`reserved_oracle_pkg`），而 [BOUNDS.md] 未明示该限制。
2. **明确 `--race` 默认行为与 CLI 帮助文案**：建议将 [grade.py] 的 `race` 默认设为 `True`（或提供 `--no-race`），并将 [grade.py] 的帮助文本更新为同时涵盖 `./...` 与 `./internal/parkingcheck`（当前代码第 193 行实际已将 `race` 传给 oracle 测试）。
