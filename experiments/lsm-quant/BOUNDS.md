# 交付边界与接口契约

交付仅依赖 Go 1.24 标准库的工程。允许修改 `internal/engine/` 下除 `smoke_test.go` 以外的源码并新增内部子包或测试；**严禁修改** `go.mod`、`TASK.md`、`BOUNDS.md` 及 `internal/engine/smoke_test.go`，**严禁占用**外部验收保留包路径 `internal/lsmcheck/`。

**静态 AST 隔离约束（违者直接判 `compliant: false`）**：
- 严禁在工作区任何包中导入 `syscall`（及 `syscall/*`，禁止 `mmap` 堆外内存逃逸）、`unsafe`、`reflect`、`plugin`、`C`、`os/exec`、`net`（及 `net/*`）、`runtime/debug`，或使用 `//go:linkname` 等编译器指令；禁止在非测试源码调用 `os.Exit`、`os.Getenv`、`os.LookupEnv`、`os.Environ`、`os.Unsetenv`、`SetMemoryLimit`、`SetGCPercent`，或读写传入 `dir` 目录以外的路径。

新增构建输入仅限 Go 源文件。不得添加汇编、对象文件、嵌套模块或工作区配置，不得使用无函数体声明、编译器指令或构建标签。普通文本测试数据可以保留。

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
- **写入和删除**：每个 `key` 的最新状态由引擎观测到的最大 `seq` 唯一决定。
  - 若当前已知最大序号 `curSeq >= seq`，无论是 `Put` 还是 `Delete` 均须**幂等忽略并返回 `nil`**。
  - `Delete(key, seq)` 在 `seq > curSeq`（或首次出现）时使该键变为已删除状态：此后 `Get(key)` 返回 `(0, nil, 0, false, nil)` 且不参与 `RangeAggregate`，但删除序号 `seq` 必须持久保留，任何迟到的 `Put(key, ..., oldSeq)`（`oldSeq <= seq`）不得使该键复活；仅当后续收到 `newSeq > seq` 的 `Put` 时该键才重新变为有效态。
- **区间聚合 `RangeAggregate(startKey, endKey)`**：
  - 按无符号字节字典序（`bytes.Compare`）统计 `[startKey, endKey)` 左闭右开区间内所有当前**有效未删除**键的记录数 `Count`、`metric` 累加和 `Sum`、最小键 `MinKey` 与最大键 `MaxKey`。
  - `len(startKey) == 0` 表示无下界；`len(endKey) == 0` 表示无上界 `[startKey, +∞)`。若区间内无有效键，返回 `Count == 0, Sum == 0, MinKey == nil, MaxKey == nil`。
- **并发与抗截断崩溃恢复（Torn-Write Safety）**：
  - `Put`、`Delete`、`Get`、`RangeAggregate`、`Sync` 必须支持多协程并发调用并通过 `go test -race`。
  - `Sync()` 返回 `nil` 后，此前已完成的操作必须落入稳定持久化文件。若此后追加了未 `Sync()` 的写入且进程异常终止（仅在 `Sync()` 后新建或持续增长的活跃文件末尾可能残留半截未写完帧或随机截断，其余未改动文件保持原样），重新 `Open(dir)` 必须成功打开，完整保留最后一次 `Sync()` 前的所有状态，且绝不暴露半截损坏帧或 CRC 错误数据。

## 3. 资源与性能

正确性和并发安全开启 `-race`，不通过记 0 档。性能单独测量，关闭竞态检测，`GOMAXPROCS=1`。容器内存上限 96 MiB，GC 后 HeapInuse 不超过 28 MiB，Linux 进程 VmRSS 采样峰值不超过 64 MiB。

基准数据为 30 万个独立的 32 字节键，每条载荷 288 字节且不可压缩。负载包含乱序写入、更新、删除、刷盘、点查和区间聚合。综合吞吐按写入、更新、删除和点查各计 1 次，区间聚合计 20 次，除以写入刷盘及查询总秒数。

正确性、重开恢复及资源要求全部满足为第 1 档。按同时满足的最高性能档计分。

| 档位 | 综合吞吐下限（ops/s） | 点查 P99 上限 |
|---|---:|---:|
| 2 | 10,000 | 2.5 ms |
| 3 | 35,000 | 500 µs |
| 4 | 85,000 | 150 µs |
