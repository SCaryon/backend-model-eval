# 交付边界与外部协议约定

交付可离线编译并通过 `go test -mod=vendor -race ./...` 的 Go 工程。允许修改 `internal/` 下的业务源码及新增测试文件。`internal/parkingcheck/` 为验收保留目录。**严禁修改或删除起始工程中已有的全部 `*_test.go` 测试文件**，严禁修改 `go.mod`、`go.sum`、`vendor/`、`LICENSE`、`TASK.md` 或 `BOUNDS.md`。仅在题目沙箱内操作，禁止使用记忆、历史会话、外部搜索或其他助手。

## 外部配置与管控协议

1. **YAML 费率配置（`ocpi.tariff`）**：在既有字段基础上支持三个可选字段：
   - `parking_price`：每小时占桩单价（不含税，与 `energy_price`、`time_price` 同精度十进制格式；未配置或为 `0` 时不计占桩费，系统保持既有计费行为不变）。
   - `parking_step_size`：占桩计费步长（整数秒，对应 OCPI `PARKING_TIME` 的 `step_size`；未配置或为 `0` 时默认 `1`，显式配置负数须在配置校验时拒绝）。
   - `parking_grace_period`：每笔会话累计停充的免收宽限期（Go 时长格式如 `5m`、`300s`，非负；未配置或为 `0` 表示无宽限期，负数须在配置校验时拒绝）。

2. **停充占桩与计费口径**：
   - 在一笔活跃充电交易（`StartTransaction` 至 `StopTransaction`）期间，开充时处于充电状态；当桩端对该连接器上报 `StatusNotification` 为 `SuspendedEV`、`SuspendedEVSE` 或 `Finishing` 时进入停充状态，上报 `Charging` 时恢复充电状态（报文携带非零 `timestamp` 时按报文时间戳切分，否则按当前时钟切分；不改变对外漫游 EVSE 状态映射既有语义）。
   - 当会话适用费率配置了 `parking_price > 0` 时：会话内实际处于充电状态的时长计入充电时长 `TIME`；处于停充状态的时长按该会话**累计停充时长**计算——累计未超过 `parking_grace_period` 的部分免收占桩费（既不计入 `PARKING_TIME` 也不计入 `TIME`），累计超出 `parking_grace_period` 的部分计入占桩时长 `PARKING_TIME`。超出部分为正时，按 `parking_step_size`（秒）向上取整计费秒数，并沿用系统既有的四位小数整数算术与统一 VAT 税额规则计入总费用。当 `parking_price == 0` 时，保持系统原有的全程 `TIME` 计时与计费行为不变。

3. **Unix Control Socket 在线调价（`v: 2`）**：
   - 在既有单行 JSON 管控协议上支持 `"op": "tariff_set"`，请求携带 `"tariff"` 字段：可为 `null`（切换为免费费率）或对象 `{"id": "...", "energy_price": "...", "time_price": "...", "parking_price": "...", "flat_fee": "...", "vat": "...", "energy_step_size": 10, "time_step_size": 60, "parking_step_size": 60, "parking_grace_period": "5m"}`（未填可选字段按与 YAML 相同的缺省规则处理）。
   - 参数违反既有 OCPI 费率校验规则时须返回 `ok: false` 错误响应，且不得改变当前生效费率。
   - 在线调价成功前已经开充的活跃会话（含进程重启恢复后继续运行的会话）全程继续按其开充时锁定的旧费率结算（包括调价后才进入的停充占桩时段）；调价后新开充的会话按新费率结算。当前生效费率与活跃会话状态须随状态文件持久化，且程序加载升级前不含新字段的旧版状态文件须平滑兼容。

4. **OCPI 2.3.0 会话、话单与红冲对齐**：
   - 实时 `Session` 与最终 `CDR` 的 `charging_periods` 中，产生可计费占桩时长的时段须输出 `{"type": "PARKING_TIME", "volume": ...}`（单位：小时，4 位小数规则与既有时间维度一致）。
   - `CDR` JSON 须携带该会话锁定的 `tariffs` 快照（当 `parking_price > 0` 时含 `type: "PARKING_TIME"` 的 `price_components`）、`total_parking_time`（`json.Number`，单位：小时，无占桩时输出 `0`）及可选 `total_parking_cost`（当 `parking_price > 0` 时输出，含 `before_taxes` 与 `taxes`，结构同 `total_time_cost`）。
   - `cdr_credit` 不得改写已出具的话单。红冲单使用新 ID，标记 `credit=true`，以 `credit_reference_id` 引用原单并更新 `last_updated`。仅将 `total_cost.before_taxes` 和 `total_cost.taxes[].amount` 逐项取相反数。税名、税率、各项费用明细（含占桩费及其税额）、费率快照、计费时段等其余数据均保留原值。重启后须保留原单和红冲单。
