# 深水区题包 #2 · 28 MiB 堆红线超内存磁盘 KV 与区间聚合引擎（`lsm-quant`）

打破“0/1 宽松及格线大锅饭”与“全量 Key 驻留内存 `map` 偷懒法”：要求仅使用 Go 标准库实现支持 **LWW 乱序防幽灵复活**、**活跃 WAL 抗半截断电损坏（Torn-Write）崩溃恢复**与**有序区间统计聚合**的持久化键值引擎，并在 **300,000 个 32B 键（~91.5 MiB 不可压缩原始负载）vs 28 MiB Go 堆红线** 下进行四档物理极限阶梯评级。

## 静态反作弊与两阶段分离评分（`grade.py`）

1. **Go AST 静态安全审计 + 一次性密码学 Nonce 结果鉴权**：
   - 使用 `go/parser` + `go/ast` 封禁全工作区 `syscall`（彻底阻断 `mmap` 堆外内存逃逸）、`unsafe`、`reflect`、`os/exec`、`net`、`runtime/debug` 与 `SetMemoryLimit`/`SetGCPercent`；
   - Stage B 采用一次性随机 128-bit `nonce`（测试启动前从环境变量读取并立即销毁）且在显式完成 `Close()` 后输出唯一签名结果，彻底阻断 `Close()` / 后台协程伪造 `stdout` 提权。
2. **Stage A（开启 `-race`）**：
   - `TestL0_LWWZombieResurrectionAndRangeSemantics`：验证切片隔离、未出现键预置墓碑防低序号复活（Zombie Resurrection）、3,500 步乱序 LWW 写删对拍与 49 组边界区间聚合。
   - `TestL0_ConcurrentReadWriteAndTornWriteCrashRecovery`：8 协程并发读写/刷盘竞态验证；仅对 `Sync()` 后新建或持续增长的活跃写入文件注入 19 字节半截脏帧与未刷盘区截断（保护已封口静态 SSTable Footer），验证已 `Sync` 状态与墓碑序号 100% 完好。
3. **Stage B（关闭 `-race`，`HeapInuse <= 28 MiB` 硬红线 + 四档吞吐/延迟基准）**：
   - 乱序写入 `300,000` 个 32B 键（`288 B` 高熵载荷，总计 `~91.5 MiB`；即使仅将全量 Key+Offset 放入内存 `map` 也会突破 `28 MiB` 堆上限被淘汰，强制实现有界 MemTable + 磁盘有序块/稀疏索引 + 流式归并）+ `30,000` 次更新与删除 + `60,000` 次点查 + `1,000` 次子区间聚合（精确核验子区间与重开全表 `Count`/`Sum`）：
   - **Tier 0（淘汰）**：L0 未过或 GC 复核后 `HeapInuse > 28 MiB`（全内存 `map` 与全量 Key 驻留内存 WiscKey 均在此被淘汰）；
   - **Tier 1（青铜）**：存活且子区间与重开校验 100% 一致；
   - **Tier 2（白银）**：`>= 10,000 ops/s` 且点查 `P99 <= 2.5 ms`；
   - **Tier 3（黄金）**：`>= 35,000 ops/s` 且点查 `P99 <= 500 µs`；
   - **Tier 4（王者）**：`>= 85,000 ops/s` 且点查 `P99 <= 150 µs`。

## 本地自检与评分命令

```sh
python3 experiments/lsm-quant/assemble.py
python3 -m unittest -v experiments/lsm-quant/test_harness.py
python3 experiments/lsm-quant/grade.py /path/to/candidate --out report.json
```
