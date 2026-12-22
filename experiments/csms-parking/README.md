# 2.4 万行充电运营平台：充满超时占桩计费与在线热调价

对应 [Issue #7](https://github.com/SCaryon/backend-model-eval/issues/7) 的可执行存量大仓跨层演进题包与端到端黑盒验收器。专门填补“**2 万行级存量代码库 × 极短产品工单 × 横跨 6 层 12+ 文件架构演进**”的评测空白。

[产品工单](TASK.md) · [外部协议约定](BOUNDS.md) · [2.4 万行起始包](starter.zip) · [清单与保护指纹](manifest.json) · [6 层黑盒验收测试](oracle_test.go.txt) · [离线评分器](grade.py)

## 起始工程规模

- **业务 Go 源码**（不含 `vendor/` 与测试）：**88 个文件 · 23,971 行物理代码（~16.3k 有效行）· 23 个包**（完整包含 `config`、`ocpp/v16`、`core`、`state`、`control`、`control/socket`、`ocpi/{sessions,cdrs,tokens,commands,locations,push,credentials}`）。
- **受字节保护的既有历史单测**：**14 个 `*_test.go` 文件 · ~5,237 行**（涵盖 `cost_test.go` 四位小数无浮点算术、`cdr_test.go` 话单封存与红冲、`v16/handler_test.go` 状态机映射等核心隐性契约）。

## 全链路跨层验收覆盖（`oracle_test.go.txt`）

黑盒验收器不依赖候选实现的任何新增内部结构体或私有方法，完全通过既有系统的外部协议边界驱动全部 6 层子系统：

1. `TestL1_YAMLConfigValidation`：通过 `config.Load` 验证 `parking_price`、`parking_step_size`、`parking_grace_period` 解析及非法负值拒绝。
2. `TestL1_GracePeriodMultiPauseAndExactVAT`：通过 OCPP 1.6 `HandleCall` 模拟“充电 → `SuspendedEV` 短暂停充（未超宽限期）→ 恢复充电 → 再次停充超宽限期 → `StopTransaction`”，同时核验 `SuspendedEV` 期间对外漫游 EVSE 状态保持 `CHARGING` 不变、60 秒步长进位、OCPI `GET /cdrs` 中的 `PARKING_TIME` 维度、`total_parking_cost` 与 19% VAT 单次求和四位小数算术。
3. `TestL1_WithinGraceNoParkingCharge`：验证累计停充未超宽限期免收占桩费。
4. `TestL2_LiveTariffHotUpdateInFlightIsolationAndCredit`：通过真实 Unix Control Socket 发送 `{"v":2,"op":"tariff_set",...}` 在线调价与非法参数原子拦截，验证调价前开充的在途会话（含调价后才发生的占桩阶段）严格锁定旧费率、新开会话适用新费率，并按下述规则对照红冲前后的话单。
5. `TestL2_CrashRestartAndLegacyStateBackwardCompat`：验证“已在线调价 + 在途会话处于停充中途”时重启服务后的状态与动态费率持久化恢复，以及挂载升级前旧版 `state.json` 的零损向后兼容。
6. `TestL2_OfflineBackfillHistoricalTimestamps`：验证充电桩离线断网期间停充占桩、2 小时后按历史时间戳补报时按桩端真实事件时间计费。

六项计分保持不变。多次停充用例中，恢复充电与再次停充间隔 1 秒，避免依赖同刻消息的处理顺序。子测试覆盖未配置或显式关闭占桩费时的全程 TIME、`SuspendedEVSE`、缺少时间戳时的服务时钟，以及非法调价、切换免费和重启后立即新开的订单。

## 红冲验收依据

按 [OCPI 2.3.0 Credit CDRs](https://github.com/ocpi/ocpi/blob/2.3.0/release/core/mod_cdrs.asciidoc#mod_cdrs_credit_cdrs) 和起始工程 `internal/core/cdr_test.go` 的既有约定，只有总额中的税前金额和各笔税额变号。红冲单使用新 ID，引用原单，设置红冲标记和新的更新时间，其他业务数据照录。已出具的话单不能被修改。

| 样例金额（欧元） | 原单税前 / 税额 | 红冲单税前 / 税额 |
|---|---:|---:|
| 总额 | 6.00 / 1.14 | −6.00 / −1.14 |
| 能源费 | 5.00 / 0.95 | 5.00 / 0.95 |
| 占桩费 | 1.00 / 0.19 | 1.00 / 0.19 |

验收先独立核对新旧两张原单的时长、金额和 19% VAT。切换为免费费率后，分别红冲两张收费单，重启后核对全部四张话单。旧费率样例另含非零时长费和固定费。维护者可用 [正反对照](credit_controls.go.txt) 复查判分。对照仅随自检运行，不放入起始包，也不额外计分。新规则适用于按修订后协议发出的工单，旧提交回放仅用于验证裁判。

## 运行命令

1. **重新组装起始包并运行验收器自检（无需 Docker，直接使用本地 Go 工具链）**：
   ```sh
   python3 experiments/csms-parking/assemble.py
   python3 -m unittest experiments/csms-parking/test_harness.py
   ```
2. **验收候选提交**（默认本地离线 Go，生产评测加 `--docker --race` 走断网只读容器）：
   ```sh
   python3 experiments/csms-parking/grade.py /path/to/submission --out grade.json
   python3 experiments/csms-parking/grade.py /path/to/submission --docker --race --out grade.json
   ```
