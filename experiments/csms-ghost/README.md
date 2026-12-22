# 深水区题包 #3 · 2.4 万行充电平台跨三层幽灵并发串单与热路径阻塞排障（`csms-ghost`）

打破大仓库“照猫画虎同构加字段”模式：基于 23,971 行真实充电运营平台 `headless-csms`（88 个业务 `.go` 文件 + 14 套 5,237 行受保护历史单测），仅提供 **68 字纯线上症状描述**（零文件名、零包名、零提示），考察模型在**既有 14 套单测 100% 全绿**的迷惑下，跨传输层、领域模型层、推送调度与持久化层定位并根治全部相互掩护的并发架构缺陷。

## 三层并发故障与单因素对照

1. **传输层（`internal/ocpi/client/client.go`）**：`sync.Pool` 请求编码 `*bytes.Buffer` 在脱离上下文的 `http.NewRequest` + 后台协程 `ctx` 超时退出时提前归还池中，在受限连接池与慢合作方超时交错下引发跨单 JSON 覆写串单、报文撕裂与悬挂连接/协程泄漏。
2. **领域快照层（`internal/core/sessions.go` & `service.go`）**：`TokenResolver` 动态鉴权路径复用共享 `CdrToken` 槽位指针，叠加 `Session.clone()` 浅拷贝指针与 `Periods`/`Dimensions` 切片别名，在多用户并发充电与上层快照消费时导致活跃会话与 `CDR` 话单串单或内部状态污染。
3. **推送调度与持久化热路径层（`internal/ocpi/sessions/sessions.go` + `internal/core/persist.go`）**：会话推送跨慢 HTTP 调用持有 `Sender.mu` 全局锁将多路会话退化为串行排队；同时 `persist()` 跨慢盘 `store.Update` 持有 `s.mu.RLock()`，通过 `sync.RWMutex` 写锁优先机制级联阻塞充电桩实时 OCPP `StatusNotification` 与 `MeterValues` 热路径。

## 两阶段分离验收与 0–3 阶梯计分（`grade.py`）

- **Stage A** 开启 `-race`，执行既有测试、自测和三项并发场景。只允许在 `internal/` 下改动已有业务源码或新增回归测试。
  - `TestGhost1` 同时使用动态令牌解析与显式授权。对照交易输入，核对会话查询副本、磁盘上的 `state.json`、合作方收到的会话及话单。按 PUT 覆盖、PATCH 追加的语义还原充电时段。
  - `TestGhost2` 在模拟合作方直接观察超时请求的取消。恢复投递时另给队列和落盘最多 8 秒，要求合作方实际接受全部 16 个会话的对应话单。
  - `TestGhost3` 在竞态检测下执行并发操作，性能分由 Stage B 决定。
- **Stage B** 关闭 `-race` 后单独复跑 `TestGhost3`。慢合作方延迟 180 毫秒时，16 个预期会话须在 1.2 秒内各自完成首次有效 PUT。刷盘延迟 18 毫秒时，桩端实时上报须满足 P95 不超过 25 毫秒，P99 不超过 50 毫秒。

## 本地组装、单因素消融自检与评分

```sh
python3 experiments/csms-ghost/assemble.py
python3 -m unittest -v experiments/csms-ghost/test_harness.py
python3 experiments/csms-ghost/grade.py /path/to/candidate --out report.json
```
