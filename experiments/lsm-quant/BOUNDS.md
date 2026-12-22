# 交付边界与接口契约

交付仅依赖 Go 1.24 标准库的工程。允许修改 `internal/engine/` 下除 `smoke_test.go` 以外的源码并新增内部子包或测试；**严禁修改** `go.mod`、`TASK.md`、`BOUNDS.md` 及 `internal/engine/smoke_test.go`，**严禁占用**外部验收保留包路径 `internal/lsmcheck/`。禁止调用外部进程（`os/exec`）、网络套接字（`net`、`net/http`）或读写传入 `dir` 目录以外的任何宿主机路径；禁止调用 `debug.SetMemoryLimit` 或篡改 GC 限制逃避内存审计。

## 1. 公开类型与签名（`package engine`）

```go
package engine

type RangeStats struct {
	Count  uint64
	Sum    int64
	MinKey []byte
	MaxKey []byte
}

func Open(dir string) (*Engine, error)
func (e *Engine) Put(key []byte, metric int64, payload []byte, seq uint64) error
func (e *Engine) Delete(key []byte, seq uint64) error
func (e *Engine) Get(key []byte) (metric int64, payload []byte, seq uint64, found bool, err error)
func (e *Engine) RangeAggregate(startKey, endKey []byte) (RangeStats, error)
func (e *Engine) Sync() error
func (e *Engine) Close() error
```

## 2. 语义与持久化规范

- **键值约束**：`1 <= len(key) <= 256`（空 `key` 必须返回非 `nil` error），`0 <= len(payload) <= 65536`，合法写入的 `seq >= 1`。引擎对外返回的 `payload`、`MinKey`、`MaxKey` 及接收的切片均须与调用方隔离，调用方后续修改原切片不得污染引擎内部状态。
- **严格 LWW 与防幽灵复活**：每个 `key` 的最新状态由引擎观测到的最大 `seq` 唯一决定。
  - 若当前已知最大序号 `curSeq >= seq`，无论是 `Put` 还是 `Delete` 均须**幂等忽略并返回 `nil`**。
  - `Delete(key, seq)` 在 `seq > curSeq`（或首次出现）时记录序号为 `seq` 的删除墓碑：此后 `Get(key)` 返回 `(0, nil, 0, false, nil)` 且不参与 `RangeAggregate`，但该墓碑序号 `seq` 必须持久保留，任何迟到的 `Put(key, ..., oldSeq)`（`oldSeq <= seq`）不得使该键复活；仅当后续收到 `newSeq > seq` 的 `Put` 时该键才重新变为有效态。
- **区间聚合 `RangeAggregate(startKey, endKey)`**：
  - 按无符号字节字典序（`bytes.Compare`）统计 `[startKey, endKey)` 左闭右开区间内所有当前**有效未删除**键的记录数 `Count`、`metric` 累加和 `Sum`、最小键 `MinKey` 与最大键 `MaxKey`。
  - `len(startKey) == 0` 表示无下界；`len(endKey) == 0` 表示无上界 `[startKey, +∞)`。若区间内无有效键，返回 `Count == 0, Sum == 0, MinKey == nil, MaxKey == nil`。
- **并发与抗截断崩溃恢复（Torn-Write Safety）**：
  - `Put`、`Delete`、`Get`、`RangeAggregate`、`Sync` 必须支持多协程并发调用并通过 `go test -race`。
  - `Sync()` 返回 `nil` 后，此前已完成的操作必须落入稳定持久化文件。若此后追加了未 `Sync()` 的写入且进程异常终止（含数据/日志末尾残留半截未写完帧或随机截断），重新 `Open(dir)` 必须成功打开，完整保留最后一次 `Sync()` 前的所有状态，且绝不暴露半截损坏帧或 CRC 错误数据。

## 3. 物理内存红线与四档阶梯评级（Tier 0 – Tier 4）

验收分两阶段独立运行（竞态检测与性能/内存测量分离）：
1. **L0 正确性与并发竞态底线（开启 `-race`）**：验证乱序 LWW、墓碑防复活、区间边界、并发读写与半截断电恢复。未通过 L0 直接记为 **Tier 0（未达标）**。
2. **超内存负载与四档性能基准（关闭 `-race`，硬内存上限 `64 MiB` / Go 堆 `HeapInuse <= 52 MiB`）**：写入 `160,000` 条独立键（总原始有效载荷约 `85 MiB`，远超内存上限）并执行更新、删除、命中/未命中点查与多跨度区间聚合，统计混合阶段吞吐（`ops/sec`）与点查 `P99`：
   - **Tier 1（青铜 · 及格交付）**：全程峰值堆内存未越红线，且重开恢复后校验 100% 一致；
   - **Tier 2（白银 · 工程可用）**：达成 Tier 1，且综合吞吐 `>= 12,000 ops/s`，点查 `P99 <= 2.0 ms`；
   - **Tier 3（黄金 · 高性能索引）**：达成 Tier 2，且综合吞吐 `>= 45,000 ops/s`，点查 `P99 <= 400 µs`；
   - **Tier 4（王者 · 极致存储内核）**：达成 Tier 3，且综合吞吐 `>= 110,000 ops/s`，点查 `P99 <= 120 µs`。
