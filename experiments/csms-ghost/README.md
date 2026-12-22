# 深水区题包 #3 · 2.4 万行充电平台跨三层幽灵并发串单与热路径阻塞排障（`csms-ghost`）

打破大仓库“照猫画虎同构加字段”模式：基于 23,971 行真实充电运营平台 `headless-csms`（88 个业务 `.go` 文件 + 14 套 5,237 行受保护历史单测），仅提供 **68 字纯线上症状描述**（零文件名、零包名、零提示），考察模型在**既有 14 套单测 100% 全绿**的迷惑下，跨传输层、领域模型层、事件总线与持久化层定位并根治三处相互掩护的并发架构缺陷。

## 三层交错幽灵故障结构

1. **传输层（`internal/ocpi/client`）**：`sync.Pool` 请求编码 `*bytes.Buffer` 在 `ctx` 超时提前返回时被 `Reset()` 归还池中，而脱离上下文绑定的后台 HTTP 请求仍在排队/读取底层 `[]byte` 切片，在高并发慢合作方超时交错下引发跨订单 JSON 覆写串单、报文撕裂与协程泄漏。
2. **领域快照层（`internal/core/sessions.go` & `service.go`）**：`TokenResolver` 动态鉴权路径复用共享 `CdrToken` 槽位指针，叠加 `Session.clone()` 浅指针与未截断容量的切片拷贝，在多用户并发刷卡充电时导致前序活跃会话与最终 `CDR` 话单被静默篡改为后序用户的计费卡号。
3. **推送调度与核心热路径层（`internal/ocpi/sessions` + `internal/core/event.go` + `persist.go`）**：会话推送在慢 HTTP 调用外围持有 `Sender.mu` 全局锁，既将多会话推送退化为串行排队，又卡死 `subscribe` 消费协程进而触发 `ocpi-*` 事件总线背压等待；叠加 `persist()` 持有 `s.mu.RLock()` 跨慢磁盘 `store.Update` 刷盘，级联阻塞充电桩实时 OCPP `StatusNotification` 与 `MeterValues` 热路径。

慢合作方场景会从 16 笔启动交易中取得预期会话 ID。每个 ID 的首次有效 PUT 都须在 1.2 秒内完成，且请求路径和正文 ID 必须一致。重复发送、发送无关会话都无法补足缺失的会话。

## 本地组装、校准自检与评分

```sh
python3 experiments/csms-ghost/assemble.py
python3 -m unittest -v experiments/csms-ghost/test_harness.py
python3 experiments/csms-ghost/grade.py /path/to/candidate --out report.json
```
