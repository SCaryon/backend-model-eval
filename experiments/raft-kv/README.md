# 不可靠分区网络下的 Raft 快照截断与线性一致 KV 内核

撤除外部数据库拐杖（纯 Go 标准库，禁止导入 `os`/`net` 偷传状态），专门测试模型在**丢包、乱序、非对称网络分区、节点频繁崩溃重启及日志体积硬上限**下，从零实现分布式共识与线性一致状态机的内核推理能力。

[工单](TASK.md) · [接口与资源契约](BOUNDS.md) · [答题起始包](starter.zip) · [清单指纹](manifest.json) · [WGL 线性一致性与分区混沌裁判](oracle_test.go.txt) · [离线评分器](grade.py)

## 四层递进关卡（默认开启 `-race`）

1. **L1 · 选主、空闲心跳预算与少数派孤岛旧 Leader 脏读陷阱**（`TestL1_ElectionAndMinorityLeaderStaleReadTrap`）：遍历全部 5 种 `2 vs 3` 分区切分，确保旧 Leader 至少一次被困在少数派孤岛；当多数派提交新值后，定向连接少数派孤岛发起 `Get`——任何未做多数派 ReadIndex/Quorum 确认而直接返回本地内存旧值的实现当场被判违反线性一致性。
2. **L2 · Figure 8 分区震荡与全集群断电持久化恢复**（`TestL2_Figure8PartitionAndCrashPersistence`）：在丢包乱序网络下交替旋转分区、单节点崩溃重启及 5 节点同时断电重启，验证任意索引零脑裂分叉并达成最终收敛。
3. **L3 · `maxRaftState` 日志快照截断与 `InstallSnapshot` 乱序竞态**（`TestL3_SnapshotCompactionAndInstallSnapshotRace`）：隔离落后 Follower 期间写入迫使活跃节点多次截断日志并落盘快照，随后在乱序丢包网络下恢复该节点同时并发 `Append`，检验快照追平、状态机不回退与客户端重试 Exactly-Once。
4. **L4 · 高并发非对称分区混沌 + WGL 形式化线性一致性求解**（`TestL4_UnreliableChaosPartitionLinearizability`）：6 路并发客户端在 15% 丢包、随机延迟、非对称桥接分区与节点重启交错下混合执行 `Put` / `Append` / `CAS` / `Get`，采用位掩码记忆化 WGL 求解器对每个键的实时墙钟区间做精确线性一致性证明。

L4 将超时、取消或响应丢失的 `Put`、`Append` 和 `CAS` 保留为结果未知的写入。它们可以在调用开始后生效一次，也可以未生效。判定时仍须满足 CAS 的前置条件和所有已完成操作的先后约束。只有收到成功响应的操作计入活性门槛。

## 运行命令

```sh
python3 experiments/raft-kv/assemble.py
python3 -m unittest experiments/raft-kv/test_harness.py
# 验收候选交付（默认开启 -race；生产容器加 --docker）：
python3 experiments/raft-kv/grade.py /path/to/submission --out grade.json
python3 experiments/raft-kv/grade.py /path/to/submission --docker --out grade.json
```
