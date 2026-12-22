# 深水区题包 #2 · 64 MiB 内存红线超内存磁盘 KV 与区间聚合引擎（`lsm-quant`）

仅使用 Go 标准库实现持久化键值引擎，支持乱序写入与删除、半截写入后的崩溃恢复和有序区间聚合。初始写入的载荷约为 88 MiB。Docker 模式限制容器内存为 64 MiB，两种模式都要求 Go `HeapInuse <= 52 MiB`。

## 两阶段分离评分（`grade.py`）

严格遵循“竞态检测与性能/内存测量分离”原则：

1. **Stage A（开启 `-race`）**：
   - `TestL0_LWWZombieResurrectionAndRangeSemantics`：验证输入/输出切片隔离、未出现键预置墓碑防低序号复活（Zombie Resurrection）、3,500 步乱序 LWW 写删对拍与 49 组边界区间聚合。
   - `TestL0_ConcurrentReadWriteAndTornWriteCrashRecovery`：8 协程并发读写/刷盘竞态验证；在**不调用 `Close()`** 的前提下直接复制 `Sync()` 后的原始磁盘目录，向最大数据文件末尾注入 19 字节半截脏帧（Torn Write）与截断未 `Sync` 尾字节，验证恢复后数据与墓碑序号 100% 完好。
2. **Stage B（关闭 `-race`，硬内存红线 + 四档吞吐/延迟基准）**：
   - 按[题面约定](BOUNDS.md)写入 `160,000` 个独立键，每条载荷 `576 B`。再执行 `10,000` 次更新、`10,000` 次删除、`60,000` 次点查和 `1,000` 次区间聚合。
   - 在计时和堆采样结束后，根据每个键的最终序号和删除状态，逐次核对区间的 `Count`、`Sum`、`MinKey`、`MaxKey`。重开后另验全表 `Count` 和 `Sum`。旧版使用 14 万个独立键，性能数据应按裁判版本分开比较。
   - **Tier 0（淘汰）**：L0 未过或 `HeapInuse > 52 MiB`（全内存 `map` 必在此被斩杀）；
   - **Tier 1（青铜）**：存活且重开校验 100% 一致；
   - **Tier 2（白银）**：`>= 12,000 ops/s` 且点查 `P99 <= 2.0 ms`；
   - **Tier 3（黄金）**：`>= 45,000 ops/s` 且点查 `P99 <= 400 µs`；
   - **Tier 4（王者）**：`>= 110,000 ops/s` 且点查 `P99 <= 120 µs`。

## 本地自检与评分命令

```sh
python3 experiments/lsm-quant/assemble.py
python3 -m unittest -v experiments/lsm-quant/test_harness.py
python3 experiments/lsm-quant/grade.py /path/to/candidate --out report.json
```
