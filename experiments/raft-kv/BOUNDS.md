# 交付边界与接口契约

交付仅依赖 Go 1.24 标准库、可通过 `go test -race ./...` 的工程。允许修改 `internal/raft/` 与 `internal/kv/` 下除 `smoke_test.go` 以外的源码并新增内部辅助包或单测；**严禁修改** `go.mod`、`TASK.md`、`BOUNDS.md`、`internal/cluster/` 及 `internal/kv/smoke_test.go`，**严禁占用**外部验收保留包路径 `internal/raftcheck/`。

**静态 AST 隔离约束（违者直接判 `compliant: false`）**：
- **纯计算/并发标准库白名单**：非测试源码仅允许导入本模块内部包（`raftkv.eval/...`）及无进程级可变全局注册表的纯计算/编码/同步标准库（`bytes`, `cmp`, `container/*`, `context`, `crypto/*` 纯哈希/随机数包, `encoding/*`, `errors`, `fmt`, `hash/*`, `io`, `maps`, `math/*`, `slices`, `sort`, `strconv`, `strings`, `sync`, `sync/atomic`, `time`, `unicode/*`）；严禁导入 `os`、`net`、`syscall`、`unsafe`、`reflect`、`plugin`、`runtime`、`expvar`、`log`、`log/slog`、`flag`、`database/sql` 等带外部 I/O 或全局单例注册表的包，严禁使用 `//go:linkname` 等指令或定义非测试 `func init()`。
- **单测导入**：仅 `internal/` 下的 `*_test.go` 可额外使用 `testing`、`testing/iotest`、`testing/quick`、`runtime`、`regexp`、`regexp/syntax`、`reflect`、`go/ast`、`go/parser`、`go/token`、`io/fs`、`path/filepath`。自测使用 `os` 仅限以 `Open`、`DirFS`、`ReadFile`、`ReadDir`、`Stat`、`Lstat`、`IsNotExist`、`ErrNotExist`、`FileInfo`、`DirEntry` 只读访问本项目文件和元数据，以及通过 `Getenv` 或 `LookupEnv` 直接读取大写字面量命名的性能开关（末段为 PERF、PERFORMANCE、BENCH、BENCHMARK 或 BENCHMARKS）。禁止其他环境访问、进程启动与外部 I/O。
- **严禁声明可变包级全局变量**：非测试源码顶层 `var` 仅允许定义 `errors.New(...)` / `fmt.Errorf(...)` 哨兵错误（参数为单个字符串字面量，不得重新赋值或取地址）或 `var _ Interface = (*Type)(nil)` 编译期接口断言；所有运行时状态与锁必须挂载在 `Node`、`Server` 或 `Client` 实例字段上，所有节点间通信必须通过 `cluster.Endpoint` 完成，所有跨重启状态必须存入 `cluster.Persister`。

新增构建输入仅限 Go 源文件。不得添加汇编、对象文件、嵌套模块或工作区配置，不得使用无函数体声明、编译器指令或构建标签。普通文本测试数据可以保留。

## 1. 传输与持久化底座（`internal/cluster`，只读受保护）

- `Endpoint.Call(ctx context.Context, to int, method string, req []byte) ([]byte, error)`：向节点 `to` 发送二进制 RPC 请求。底层网络可能随机丢弃请求或响应、随机延迟乱序（0–40 ms），或处于对称/单向网络分区中；对已注册 Handler `Register(handler func(from int, method string, req []byte) []byte)` 并发回调。
- `Persister` 持久化接口：
  - `Save(raftState []byte, snapshot []byte)`：原子持久化当前 `raftState` 与最新快照（传入 `snapshot == nil` 时保留已有快照不变；传入非 `nil` 切片如 `[]byte{}` 时更新快照）。
  - `SaveRaftState(raftState []byte)`：仅更新 `raftState`，保留已有快照不变。
  - `ReadRaftState() []byte`、`ReadSnapshot() []byte`、`RaftStateSize() int`、`SnapshotSize() int`、`Clone() *Persister`（重启恢复时测试框架可能传入包含相同字节数据的全新 `Clone()` 实例，实现不得依赖 `*Persister` 指针身份）。

## 2. Raft 共识节点（`internal/raft`）

保持以下公开类型与签名不变：

- `ApplyMsg`：已提交日志条目（`CommandValid=true, Command=[]byte, CommandIndex=int, CommandTerm=int`）或状态机快照安装通知（`SnapshotValid=true, Snapshot=[]byte, SnapshotIndex=int, SnapshotTerm=int`）。未发生快照跳跃安装时，`CommandIndex` 从 `1` 严格连续递增；当节点通过快照安装推进至 `SnapshotIndex = K` 后，后续投递的 `CommandIndex` 从 `K + 1` 严格连续递增。
- `NewNode(id int, peers int, ep *cluster.Endpoint, persister *cluster.Persister, applyCh chan<- ApplyMsg) *Node`：启动节点 `id`（`0..peers-1`），若 `persister` 中已有状态须在恢复后继续参与共识。
- `(n *Node) Propose(cmd []byte) (index int, term int, isLeader bool)`：若当前节点自认为 Leader，非阻塞地追加一条日志并返回其预计的 `(index, term, true)`；否则立即返回 `(_, _, false)`。
- `(n *Node) Compact(index int, snapshot []byte)`：上层状态机通知截至 `index`（含）的所有状态已编码进 `snapshot`，Raft 须丢弃 `<= index` 的前置日志并持久化精简后的 `raftState` 与 `snapshot`，使 `Persister.RaftStateSize()` 受控；落后过多无法用保留日志追平的 Follower 须通过快照同步追平。
- `(n *Node) Status() (term int, isLeader bool)` 与 `(n *Node) Kill()`（`Kill` 后节点须在 200 ms 内退出全部后台协程并停止处理事件，且**不得关闭**外部调用方传入的 `applyCh`）。

## 3. 线性一致幂等 KV 服务与客户端（`internal/kv`）

- `NewServer(id int, peers int, ep *cluster.Endpoint, persister *cluster.Persister, maxRaftState int) *Server`：构建运行在 Raft 之上的 KV 副本。当 `maxRaftState > 0` 且 `persister.RaftStateSize()` 接近或超过 `maxRaftState` 时，须主动生成真实状态机快照调用 `Compact` 将持久化 Raft 状态压缩至 `2 * maxRaftState` 以内。`(s *Server) HandleClient(op string, req []byte) ([]byte, error)` 处理来自 `Client` 的请求。请求等待时间须有界，`Kill()` 后未完成的请求须及时返回；`(s *Server) Kill()` 终止该副本。
- `NewClient(peers int, callKV func(ctx context.Context, server int, op string, req []byte) ([]byte, error)) *Client`：每个 `Client` 实例可并发或顺序调用以下四个操作（`ctx` 到期前自动重试切换可用副本；若 `ctx` 超时或取消则返回 `ctx.Err()`）：
  1. `Get(ctx context.Context, key string) (string, error)`：不存在返回 `"", nil`；
  2. `Put(ctx context.Context, key, value string) error`：覆盖写入；
  3. `Append(ctx context.Context, key, delta string) (string, error)`：将 `delta` 追加到原值末尾并返回**追加后的完整新值**；
  4. `CAS(ctx context.Context, key, expected, next string) (bool, string, error)`：当且仅当当前值（未设置视为空串 `""`）等于 `expected` 时原子更新为 `next` 并返回 `(true, next, nil)`，否则不修改并返回 `(false, currentVal, nil)`。

## 4. 正确性与资源预算

- **严格线性一致性（Linearizability）与 Exactly-Once**：在丢包、乱序、任意对称/单向分区、Leader 频繁崩溃重启与快照截断并发发生时，所有完成操作（含超时未决写操作的合法生效窗口）在实时墙钟顺序下必须存在合法的全局原子线性化顺序；重试不得导致 `Append` 或 `CAS` 重复生效。
- **收敛与通信预算**：网络正常无分区时，5 节点集群须在 1.5 秒内完成选主；空闲期 1 秒内全集群维持领导权的心跳 RPC 须满足 `4 <= RPCs <= 80`，单组测试不得产生 RPC 风暴或协程泄漏，全程开启 `-race` 零数据竞争。同一 Client 必须支持多个调用方并发使用。网络故障、节点重启和恢复期间，可达多数派时服务须持续取得进展。
