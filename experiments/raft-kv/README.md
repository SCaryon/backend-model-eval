# 深水区题包 #1 · Raft 日志快照截断与 WGL 线性一致幂等 KV（`raft-kv`）

撤掉 PostgreSQL 外部数据库兜底，要求仅使用 Go 标准库在不可靠模拟网络（随机丢包、0–40ms 乱序抖动、对称与单向非对称分区、频繁崩溃重启）之上实现支持**日志快照截断（`Compact` / `InstallSnapshot`）**的 Raft 共识内核与**线性一致 Exactly-Once KV 服务（`Get` / `Put` / `Append` / `CAS`）**。

## 静态 AST 反作弊与隐藏验收机制（`grade.py`）

1. **全工作区 Go AST 静态隔离审计**：
   - 使用 `go/parser` + `go/ast` 扫描工作区全部包（含候选新增子包），彻底封禁 `os`、`net`、`syscall`、`unsafe`、`reflect`、`plugin`、`runtime/debug`（免疫反引号/别名导入）及 `//go:linkname` 指令；
   - **禁止可变包级全局变量**：非测试源码顶层 `var` 仅允许 `errors.New` / `fmt.Errorf` 哨兵错误与 `var _ I = (*T)(nil)` 接口断言，且节点每次重启均使用 `Persister.Clone()` 全新实例，从根源阻断同进程跨实例共享内存作弊。
2. **四级渐进式共识与 WGL 线性一致性验收（默认开启 `-race`）**：
   - **L1（选主心跳预算与少数派孤岛旧主脏读陷阱）**：校验空闲心跳 `4 <= RPCs/s <= 80`，遍历全部 5 种 `2 vs 3` 分区切分定点拦截未做 ReadIndex / Quorum Read 的旧 Leader 本地内存脏读，并校验 `Kill()` 200ms 内后台协程收敛退出。
   - **L2（Figure 8 旋转分区与全集群掉电持久化恢复）**：交替注入分区、单节点崩溃与全集群同时断电重启，验证任意索引零脑裂（Log Matching / State Machine Safety）。
   - **L3（日志快照压缩与 `InstallSnapshot` 乱序竞态）**：隔离落后节点触发多数派快照截断（校验 `RaftStateSize <= 2 * maxRaftState` 且持久化真实状态快照），在抖动丢包网络下恢复连接并发追加，验证快照安装与 `AppendEntries` 交错零回退、零丢写。
   - **L4（不可靠混沌分区 + Jepsen/Porcupine 标准未决写 WGL 线性一致性求解）**：6 路并发客户端在 15% 丢包与动态非对称分区/崩溃下高频混合调用 `Get/Put/Append/CAS`，内置位掩码记忆化 WGL 求解器（支持超时未决写操作 `[callNano, +∞)` 精确建模）验证全局严格线性一致性。

## 本地组装、自检与评分

```sh
python3 experiments/raft-kv/assemble.py
python3 -m unittest -v experiments/raft-kv/test_harness.py
python3 experiments/raft-kv/grade.py /path/to/candidate --out report.json
```
