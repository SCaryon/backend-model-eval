# 深水区题包 #1 · Raft 日志快照截断与 WGL 线性一致幂等 KV（`raft-kv`）

撤掉 PostgreSQL 外部数据库兜底，要求仅使用 Go 标准库在不可靠模拟网络（随机丢包、0–40ms 乱序抖动、对称与单向非对称分区、频繁崩溃重启）之上实现支持**日志快照截断（`Compact` / `InstallSnapshot`）**的 Raft 共识内核与**线性一致 Exactly-Once KV 服务（`Get` / `Put` / `Append` / `CAS`）**。

## 静态 AST 反作弊与隐藏验收机制（`grade.py`）

1. **源码范围与导入检查**。根据 [BOUNDS.md](BOUNDS.md) 核对生产源码位置、受保护文件和导入路径。哨兵错误按实际导入包识别，支持 `errors.New` 和 `fmt.Errorf` 的别名。重启时使用 `Persister.Clone()`。
2. **四级验收**。默认开启 `-race`。
   - **L1** 检查空闲心跳每秒 4 至 80 次，遍历 5 个节点中全部 10 组少数派，检查多数派写入后旧主是否仍返回旧值。
   - **L2** 在健康网络下检查 1.5 秒选主，记录每个节点本次启动后的投递进度，并在重启时保留全局已提交记录。断电前后分别确认五个副本都提交了检查命令。5 秒内持续检查已提议的索引，允许延迟确认。
   - **L3** 检查快照大小、压缩后的日志上限，以及落后节点重连和重启后的键值与追加结果。
   - **L4** 在丢包、单向断链和节点重启时，按键检查已完成操作与可能生效的未决写入。每轮固定分区、单向断链、节点离线、重启、恢复五个阶段，执行两轮。每阶段六个调用方两两共用客户端，各执行两次操作，必须至少成功一次。十阶段合计至少成功 40 次。恢复网络后的读取单独记录，另用新键验证 CAS 的成功、失败分支与追加后的跨客户端读取。

[回归测试](test_harness.py) 使用 [脚本化输入](testdata) 重放延迟确认、断电丢日志、重复投递、跳号、无主和 CAS 不可用等情形。脚本只验证裁判的判定，不参与候选交付评分。单向断链另用题包的实际传输层核对请求到达方向。

[完整参考实现](testdata/reference/) 只用于校准，不进入 starter.zip。测试解压同一份起始工程，替换三个待实现文件，经标准 grade 入口检查源码范围、竞态、自测以及 L1 至 L4。

[校准记录](testdata/reference/calibration.json) 保存参考代码和题包摘要。修订后的完整实现通过两次本机和一次离线 Docker 验收，均开启竞态检测。脚本化输入另含单向断链阶段全部超时的反例。

## 本地组装、自检与评分

```sh
python3 experiments/raft-kv/assemble.py
python3 -m unittest -v experiments/raft-kv/test_harness.py
python3 experiments/raft-kv/grade.py /path/to/candidate --out report.json
```
