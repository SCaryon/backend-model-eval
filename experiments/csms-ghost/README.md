# 深水区题包 #3 · 2.4 万行充电平台跨三层幽灵并发串单与热路径阻塞排障（`csms-ghost`）

打破大仓库“照猫画虎同构加字段”模式：基于 23,971 行真实充电运营平台 `headless-csms`（88 个业务 `.go` 文件 + 14 套 5,237 行受保护历史单测），仅提供 **68 字纯线上症状描述**（零文件名、零包名、零提示），考察模型在**既有 14 套单测 100% 全绿**的迷惑下，跨传输层、领域模型层、推送调度与持久化层定位并根治全部相互掩护的并发架构缺陷。

## 三层交错幽灵故障结构（经单因素消融 100% 必检校准）

1. **传输层（`internal/ocpi/client/client.go`）**：`sync.Pool` 请求编码 `*bytes.Buffer` 在脱离上下文的 `http.NewRequest` + 后台协程 `ctx` 超时退出时提前归还池中，在受限连接池与慢合作方超时交错下引发跨单 JSON 覆写串单、报文撕裂与悬挂连接/协程泄漏。
2. **领域快照层（`internal/core/sessions.go` & `service.go`）**：`TokenResolver` 动态鉴权路径复用共享 `CdrToken` 槽位指针，叠加 `Session.clone()` 浅拷贝指针与 `Periods`/`Dimensions` 切片别名，在多用户并发充电与上层快照消费时导致活跃会话与 `CDR` 话单串单或内部状态污染。
3. **推送调度与持久化热路径层（`internal/ocpi/sessions/sessions.go` + `internal/core/persist.go`）**：会话推送跨慢 HTTP 调用持有 `Sender.mu` 全局锁将多路会话退化为串行排队；同时 `persist()` 跨慢盘 `store.Update` 持有 `s.mu.RLock()`，通过 `sync.RWMutex` 写锁优先机制级联阻塞充电桩实时 OCPP `StatusNotification` 与 `MeterValues` 热路径。

## 两阶段分离验收与 0–3 阶梯计分（`grade.py`）

- **Stage A（开启 `-race`）**：验证全部 14 套既有测试与新增自测，以及 `TestGhost1`（多用户归属与快照副本深隔离）、`TestGhost2`（超时缓冲防串单与连接/协程回收）、`TestGhost3`（并发安全）。
- **Stage B（关闭 `-race`）**：单独复跑 `TestGhost3` 验证纯净无仪器化开销下的墙钟隔离指标（`180ms` 慢合作方下 16 路首次 `PUT <= 1.2s`，`18ms` 磁盘延迟下实时桩端上报 `P95 <= 25ms, P99 <= 50ms`），按达标关卡输出 `level` `0..3`。

## 本地组装、单因素消融自检与评分

```sh
python3 experiments/csms-ghost/assemble.py
python3 -m unittest -v experiments/csms-ghost/test_harness.py
python3 experiments/csms-ghost/grade.py /path/to/candidate --out report.json
```
