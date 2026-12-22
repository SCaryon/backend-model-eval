# 交付边界与接口契约

交付仅依赖 Go 1.24 标准库的工程。允许修改 `internal/engine/` 下除 `smoke_test.go` 以外的源码并新增内部子包或测试；**严禁修改** `go.mod`、`TASK.md`、`BOUNDS.md` 及 `internal/engine/smoke_test.go`，**严禁占用**外部验收保留包路径 `internal/lsmcheck/`。

**静态 AST 隔离约束（违者直接判 `compliant: false`）**：
- 严禁在工作区任何包中导入 `syscall`（及 `syscall/*`，禁止 `mmap` 堆外内存逃逸）、`unsafe`、`reflect`、`plugin`、`C`、`os/exec`、`net`（及 `net/*`）、`runtime/debug`，或使用 `//go:linkname` 等编译器指令；禁止在非测试源码调用 `os.Exit`、`os.Getenv`、`os.LookupEnv`、`os.Environ`、`os.Unsetenv`、`SetMemoryLimit`、`SetGCPercent`，或读写传入 `dir` 目录以外的路径。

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
  - `Sync()` 返回 `nil` 后，此前已完成的操作必须落入稳定持久化文件。若此后追加了未 `Sync()` 的写入且进程异常终止（仅在 `Sync()` 后新建或持续增长的活跃日志/数据文件末尾可能残留半截未写完帧或随机截断，已封口未再改动的静态 SSTable 文件保持原样），重新 `Open(dir)` 必须成功打开，完整保留最后一次 `Sync()` 前的所有状态，且绝不暴露半截损坏帧或 CRC 错误数据。

## 3. 物理内存红线与四档阶梯评级（Tier 0 – Tier 4）

验收分两阶段独立运行（竞态检测与性能/内存测量分离）：
1. **Stage A · L0 正确性与并发竞态底线（开启 `-race`）**：验证乱序 LWW、墓碑防复活、区间边界、并发读写与活跃日志 Torn-Write 断电恢复。未通过 L0 直接记为 **Tier 0（未达标）**。
2. **Stage B · 28 MiB Go 堆红线超内存负载与四档性能基准（关闭 `-race`，`GOMAXPROCS=1`，硬上限 GC 后 `HeapInuse <= 28 MiB` & Linux 进程 VmRSS 采样峰值不超过 64 MiB，运行容器上限 96 MiB）**：
   - 工作负载：乱序写入 `300,000` 条独立 32 字节键（每条 `288 B` 不可压缩高熵载荷，原始数据量约 `91.5 MiB`，且全量键若直接驻留内存 `map` 将超过 `28 MiB` 堆上限，迫使采用有界 MemTable + 磁盘块/稀疏索引架构）+ `15,000` 次更新 + `15,000` 次删除 + `Sync()`，随后执行 `60,000` 次命中/未命中点查与 `1,000` 次子区间聚合（精确核验子区间与重开后全表 `Count`/`Sum`）。
   - 综合吞吐公式：`opsPerSec = (300000 + 15000 + 15000 + 60000 + 1000*20) / (writeAndSyncSec + querySec)`（总计 `410,000` 加权操作除以写入刷盘加查询总耗时）：
   - **Tier 1（青铜 · 及格交付）**：通过上述堆内存和进程驻留内存检查，子区间与重开恢复校验 100% 一致；
   - **Tier 2（白银 · 工程可用）**：达成 Tier 1，且综合吞吐 `>= 10,000 ops/s`，点查 `P99 <= 2.5 ms`；
   - **Tier 3（黄金 · 高性能块索引）**：达成 Tier 2，且综合吞吐 `>= 35,000 ops/s`，点查 `P99 <= 500 µs`；
   - **Tier 4（王者 · 极致存储内核）**：达成 Tier 3，且综合吞吐 `>= 85,000 ops/s`，点查 `P99 <= 150 µs`。
