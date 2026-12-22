# 交付边界与接口契约

交付仅依赖 Go 1.24 标准库、可通过 `go test -race ./...` 的工程。允许修改 `internal/raft/` 与 `internal/kv/` 下除 `smoke_test.go` 以外的源码并新增包或测试；**严禁修改** `go.mod`、`TASK.md`、`BOUNDS.md`、`internal/cluster/` 及 `internal/kv/smoke_test.go`，**严禁占用**外部验收保留包路径 `internal/raftcheck/`。不得使用磁盘文件、真实网络套接字或全局变量跨实例偷传状态，所有节点间通信必须通过给定的 `cluster.Endpoint` 完成，所有跨重启状态必须存入给定的 `cluster.Persister`。

## 1. 传输与持久化底座（`internal/cluster`，只读受保护）

- `Endpoint.Call(ctx context.Context, to int, method string, req []byte) ([]byte, error)`：向节点 `to` 发送二进制 RPC 请求。底层网络可能随机丢弃请求或响应、随机延迟乱序（0–40 ms），或处于对称/单向网络分区中；对已注册 Handler `Register(handler func(from int, method string, req []byte) []byte)` 并发回调。
- `Persister.Save(raftState []byte, snapshot []byte)`：原子持久化当前 Raft 元数据/尾部日志与最新状态机快照（传 `nil` snapshot 表示不改变已有快照，或显式保存当前最新快照；建议每次传入完整当前 `raftState` 与当前有效 `snapshot`）。`ReadRaftState()`、`ReadSnapshot()`、`RaftStateSize()` 供节点启动恢复与空间判断。

## 2. Raft 共识节点（`internal/raft`）

保持以下公开类型与签名不变：

- `ApplyMsg`：已提交日志条目（`CommandValid=true, Command=[]byte, CommandIndex=int, CommandTerm=int`）或状态机快照安装通知（`SnapshotValid=true, Snapshot=[]byte, SnapshotIndex=int, SnapshotTerm=int`）。`CommandIndex` 从 `1` 开始严格连续递增。
- `NewNode(id int, peers int, ep *cluster.Endpoint, persister *cluster.Persister, applyCh chan<- ApplyMsg) *Node`：启动节点 `id`（`0..peers-1`），若 `persister` 中已有状态须在恢复后继续参与共识。
- `(n *Node) Propose(cmd []byte) (index int, term int, isLeader bool)`：若当前节点自认为 Leader，非阻塞地追加一条日志并返回其预计的 `(index, term, true)`；否则立即返回 `(_, _, false)`。
- `(n *Node) Compact(index int, snapshot []byte)`：上层状态机通知截至 `index`（含）的所有状态已编码进 `snapshot`，Raft 须丢弃 `<= index` 的前置日志并持久化精简后的 `raftState` 与 `snapshot`，使 `Persister.RaftStateSize()` 受控；落后过多无法用保留日志追平的 Follower 须通过快照同步追平。
- `(n *Node) Status() (term int, isLeader bool)` 与 `(n *Node) Kill()`（`Kill` 后节点须在 200 ms 内退出全部后台协程并停止处理事件）。

## 3. 线性一致幂等 KV 服务与客户端（`internal/kv`）

- `NewServer(id int, peers int, ep *cluster.Endpoint, persister *cluster.Persister, maxRaftState int) *Server`：构建运行在 Raft 之上的 KV 副本。当 `maxRaftState > 0` 且 `persister.RaftStateSize()` 接近或超过 `maxRaftState` 时，须主动生成快照调用 `Compact` 将持久化 Raft 状态压缩至 `2 * maxRaftState` 以内。`(s *Server) HandleClient(op string, req []byte) ([]byte, error)` 处理来自 `Client` 的请求（由外部测试框架注册到 `Network.AttachKV(id, srv.HandleClient)`）；`(s *Server) Kill()` 终止该副本。
- `NewClient(peers int, callKV func(ctx context.Context, server int, op string, req []byte) ([]byte, error)) *Client`：每个 `Client` 实例可并发或顺序调用以下四个操作（`ctx` 到期前自动重试切换可用副本；若 `ctx` 超时或取消则返回 `ctx.Err()`）：
  1. `Get(ctx context.Context, key string) (string, error)`：不存在返回 `"", nil`；
  2. `Put(ctx context.Context, key, value string) error`：覆盖写入；
  3. `Append(ctx context.Context, key, delta string) (string, error)`：将 `delta` 追加到原值末尾并返回**追加后的完整新值**；
  4. `CAS(ctx context.Context, key, expected, next string) (bool, string, error)`：当且仅当当前值（未设置视为空串 `""`）等于 `expected` 时原子更新为 `next` 并返回 `(true, next, nil)`，否则不修改并返回 `(false, currentVal, nil)`。

## 4. 正确性与资源预算

- **严格线性一致性（Linearizability）与 Exactly-Once**：在丢包、乱序、任意对称/单向分区（含旧 Leader 被隔离在少数派分区但客户端仍优先连接该旧 Leader）、Leader 频繁崩溃重启与快照截断并发发生时，所有成功返回的操作在实时墙钟顺序下必须存在合法的全局原子线性化顺序；重试不得导致 `Append` 或 `CAS` 重复生效。
- **收敛与通信预算**：网络正常无分区时，5 节点集群须在 1.5 秒内完成选主；空闲期 1 秒内全集群心跳 RPC 不超过 80 次，单组测试不得产生无休止的 RPC 风暴或协程泄漏，全程开启 `-race` 零数据竞争。
