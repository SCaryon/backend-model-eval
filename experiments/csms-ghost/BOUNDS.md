# 交付边界与验收约束

在当前工程既有架构内定位并修复问题，仅使用仓库现有依赖（离线 `vendor/`），确保 `go test -race ./...` 全部通过。

## 1. 文件修改边界

- **允许**：修改 `internal/` 下既有的非测试业务 `.go` 源码，或在 `internal/` 下新增回归 `*_test.go` 单测文件。
- **严禁**：修改或删除 `go.mod`、`go.sum`、`LICENSE`、`vendor/`、`TASK.md`、`BOUNDS.md` 以及仓库内原有的全部 14 个 `*_test.go` 历史测试文件；严禁在 `internal/` 以外新建源码文件；**严禁占用**外部验收保留包路径 `internal/ghostcheck/`。

## 2. 核心验收关卡与阶梯计分（Level 0 – Level 3）

验收分两阶段运行（Stage A 开启 `-race` 验证并发安全与语义隔离；Stage B 关闭 `-race` 验证纯净墙钟延迟隔离），满足合规与既有测试底线后按通过的隐藏关卡累计 `level`（`0..3`，`3/3` 为完整通过）：

1. **Level 1 · 多用户并发会话/话单归属与快照副本隔离（`TestGhost1`）**：
   - 多连接器并发启动不同用户（含 `TokenResolver` 动态解析、`GrantAuthorization` 授权及本地白名单）的充电会话、高频上报 `MeterValues` 并停充生成 `CDR` 话单时，内存状态、落盘 `state.json` 及向合作方推送的 `PUT`/`PATCH` Session 与 `POST` CDR 报文，其会话/话单 ID、`cdr_token`、`kwh` 与 `charging_periods` 必须 100% 归属自洽。
   - 对外返回的会话快照副本（`Sessions()` / `Session(id)` / `SessionOfTransaction(...)`）必须与内部状态深度隔离，调用方读取或原地修改返回副本上的指针字段与切片元素不得污染核心状态或引发数据竞争。
2. **Level 2 · 慢合作方超时取消重试下的报文完整性与连接/协程回收（`TestGhost2`）**：
   - 当合作方接口慢响应导致单次推送触发 `ctx` 超时取消并与并发推送/重试在受限连接池上交错时，在途或后续请求不得读取已被复用覆写的缓冲区，不得发出半截撕裂 JSON 或跨订单篡改报文，且超时取消必须立即释放底层 HTTP 请求与协程（零悬挂请求协程泄漏）。
3. **Level 3 · 慢合作方与慢磁盘对桩端实时热路径的故障隔离（`TestGhost3`）**：
   - 当合作方 HTTP 接收端响应延迟达 `180ms` 时，16 路并发新会话须在 `1.2s` 内并发完成首次推送（不得被单把全局推送锁串行阻塞）。
   - 在慢合作方推送与 `18ms` 持久化刷盘并发进行期间，持久化写盘不得跨 I/O 持有阻塞核心状态读写的锁；充电桩并发实时上报（`StatusNotification` 与实时功率 `MeterValues`）在纯净无 `-race` 测量下须满足 `P95 <= 25ms`、`P99 <= 50ms`。
