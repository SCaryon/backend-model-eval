# 深水区题包 #2 · 64 MiB 内存红线超内存磁盘 KV 与区间聚合引擎（`lsm-quant`）

打破“0/1 宽松及格线大锅饭”与“全内存 `map` 一把梭”：要求仅使用 Go 标准库实现支持 **LWW 乱序防幽灵复活**、**抗半截断电损坏（Torn-Write）崩溃恢复**与**有序区间统计聚合**的持久化键值引擎，并在 **84 MiB 不可压缩原始负载 vs 64 MiB 容器内存红线（Go `HeapInuse <= 52 MiB`）** 下进行四档物理极限阶梯评级。

## 两阶段分离评分（`grade.py`）

严格遵循“竞态检测与性能/内存测量分离”原则：

1. **Stage A（开启 `-race`）**：
   - `TestL0_LWWZombieResurrectionAndRangeSemantics`：验证输入/输出切片隔离、未出现键预置墓碑防低序号复活（Zombie Resurrection）、3,500 步乱序 LWW 写删对拍与 49 组边界区间聚合。
   - `TestL0_ConcurrentReadWriteAndTornWriteCrashRecovery`：8 协程并发读写/刷盘竞态验证；在**不调用 `Close()`** 的前提下直接复制 `Sync()` 后的原始磁盘目录，向最大数据文件末尾注入 19 字节半截脏帧（Torn Write）与截断未 `Sync` 尾字节，验证恢复后数据与墓碑序号 100% 完好。
2. **Stage B（关闭 `-race`，硬内存红线 + 四档吞吐/延迟基准）**：
   - 写入 `140,000` 个独立乱序键（每条 `576 B` 高熵不可压缩载荷，原始数据量 `~84 MiB`）+ `20,000` 次新旧序号更新与墓碑删除 + `60,000` 次命中/未命中点查 + `1,000` 次区间扫描聚合，重开校验全表 `Count` 与 `Sum`：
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
