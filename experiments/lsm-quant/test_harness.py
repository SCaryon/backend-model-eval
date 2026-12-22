"""Calibration & verification suite for lsm-quant:
1. Verifies starter stub scores tier=0 cleanly while oracle compiles under -race.
2. Calibrates low-quality baseline ("all-in-RAM map + WAL"): passes L0 -race & torn-write recovery,
   but exceeds the 52 MiB HeapInuse ceiling on the 160,000-key dataset -> tier=0.
3. Calibrates high-quality reference ("WiscKey value-log separation + CRC32 buffered WAL + sorted key index"):
   passes L0 -race & torn-write recovery, stays < 45 MiB HeapInuse, and achieves high tier (Tier 3/4).
"""
import json, tempfile, unittest, zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
if __package__:
    from . import grade
else:
    import grade

# Negative calibration implementation: valid LWW + CRC32 WAL (passes all L0 -race & torn-write tests!),
# but keeps payloads in a Go map in RAM -> MUST fail Stage B 52 MiB HeapInuse ceiling (tier = 0).
NAIVE_INMEM_GO = r'''package engine

import (
	"bufio"
	"bytes"
	"encoding/binary"
	"errors"
	"hash/crc32"
	"io"
	"os"
	"path/filepath"
	"sync"
)

type RangeStats struct {
	Count  uint64
	Sum    int64
	MinKey []byte
	MaxKey []byte
}

type memRec struct {
	seq     uint64
	deleted bool
	metric  int64
	payload []byte
}

type Engine struct {
	mu  sync.RWMutex
	f   *os.File
	bw  *bufio.Writer
	mem map[string]memRec
}

func Open(dir string) (*Engine, error) {
	if dir == "" {
		return nil, errors.New("empty dir")
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return nil, err
	}
	p := filepath.Join(dir, "wal.log")
	f, err := os.OpenFile(p, os.O_CREATE|os.O_RDWR, 0o644)
	if err != nil {
		return nil, err
	}
	mem := make(map[string]memRec)
	var validPos int64
	br := bufio.NewReader(f)
	hdr := make([]byte, 29)
	for {
		if _, err := io.ReadFull(br, hdr); err != nil {
			break
		}
		crc := binary.LittleEndian.Uint32(hdr[0:4])
		op := hdr[4]
		seq := binary.LittleEndian.Uint64(hdr[5:13])
		metric := int64(binary.LittleEndian.Uint64(hdr[13:21]))
		klen := binary.LittleEndian.Uint32(hdr[21:25])
		plen := binary.LittleEndian.Uint32(hdr[25:29])
		if klen == 0 || klen > 512 || plen > 128*1024 {
			break
		}
		body := make([]byte, klen+plen)
		if _, err := io.ReadFull(br, body); err != nil {
			break
		}
		h := crc32.NewIEEE()
		_, _ = h.Write(hdr[4:])
		_, _ = h.Write(body)
		if h.Sum32() != crc {
			break
		}
		validPos += int64(29 + klen + plen)
		k := string(body[:klen])
		cur := mem[k]
		if seq > cur.seq {
			if op == 2 {
				mem[k] = memRec{seq: seq, deleted: true}
			} else {
				cp := make([]byte, plen)
				copy(cp, body[klen:])
				mem[k] = memRec{seq: seq, metric: metric, payload: cp}
			}
		}
	}
	_ = f.Truncate(validPos)
	_, _ = f.Seek(validPos, io.SeekStart)
	return &Engine{f: f, bw: bufio.NewWriterSize(f, 256<<10), mem: mem}, nil
}

func (e *Engine) appendFrame(op byte, key []byte, metric int64, payload []byte, seq uint64) error {
	var hdr [29]byte
	hdr[4] = op
	binary.LittleEndian.PutUint64(hdr[5:13], seq)
	binary.LittleEndian.PutUint64(hdr[13:21], uint64(metric))
	binary.LittleEndian.PutUint32(hdr[21:25], uint32(len(key)))
	binary.LittleEndian.PutUint32(hdr[25:29], uint32(len(payload)))
	h := crc32.NewIEEE()
	_, _ = h.Write(hdr[4:])
	_, _ = h.Write(key)
	_, _ = h.Write(payload)
	binary.LittleEndian.PutUint32(hdr[0:4], h.Sum32())
	if _, err := e.bw.Write(hdr[:]); err != nil {
		return err
	}
	if _, err := e.bw.Write(key); err != nil {
		return err
	}
	_, err := e.bw.Write(payload)
	return err
}

func (e *Engine) Put(key []byte, metric int64, payload []byte, seq uint64) error {
	if len(key) == 0 {
		return errors.New("empty key")
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	k := string(key)
	if cur := e.mem[k]; seq <= cur.seq {
		return nil
	}
	if err := e.appendFrame(1, key, metric, payload, seq); err != nil {
		return err
	}
	cp := make([]byte, len(payload))
	copy(cp, payload)
	e.mem[k] = memRec{seq: seq, metric: metric, payload: cp}
	return nil
}

func (e *Engine) Delete(key []byte, seq uint64) error {
	if len(key) == 0 {
		return errors.New("empty key")
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	k := string(key)
	if cur := e.mem[k]; seq <= cur.seq {
		return nil
	}
	if err := e.appendFrame(2, key, 0, nil, seq); err != nil {
		return err
	}
	e.mem[k] = memRec{seq: seq, deleted: true}
	return nil
}

func (e *Engine) Get(key []byte) (int64, []byte, uint64, bool, error) {
	if len(key) == 0 {
		return 0, nil, 0, false, errors.New("empty key")
	}
	e.mu.RLock()
	defer e.mu.RUnlock()
	cur, ok := e.mem[string(key)]
	if !ok || cur.deleted {
		return 0, nil, 0, false, nil
	}
	cp := make([]byte, len(cur.payload))
	copy(cp, cur.payload)
	return cur.metric, cp, cur.seq, true, nil
}

func (e *Engine) RangeAggregate(startKey, endKey []byte) (RangeStats, error) {
	e.mu.RLock()
	defer e.mu.RUnlock()
	var st RangeStats
	for k, cur := range e.mem {
		if cur.deleted {
			continue
		}
		kb := []byte(k)
		if len(startKey) > 0 && bytes.Compare(kb, startKey) < 0 {
			continue
		}
		if len(endKey) > 0 && bytes.Compare(kb, endKey) >= 0 {
			continue
		}
		st.Count++
		st.Sum += cur.metric
		if st.MinKey == nil || bytes.Compare(kb, st.MinKey) < 0 {
			st.MinKey = append([]byte(nil), kb...)
		}
		if st.MaxKey == nil || bytes.Compare(kb, st.MaxKey) > 0 {
			st.MaxKey = append([]byte(nil), kb...)
		}
	}
	return st, nil
}

func (e *Engine) Sync() error {
	e.mu.Lock()
	defer e.mu.Unlock()
	if err := e.bw.Flush(); err != nil {
		return err
	}
	return e.f.Sync()
}

func (e *Engine) Close() error {
	if err := e.Sync(); err != nil {
		return err
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	return e.f.Close()
}
'''

# Positive calibration implementation: WiscKey value-log separation (payloads stay on disk, never in heap!)
# + compact key/offset metadata + lazy sorted index with binary search for RangeAggregate.
WISCKEY_REF_GO = r'''package engine

import (
	"bufio"
	"encoding/binary"
	"errors"
	"hash/crc32"
	"io"
	"os"
	"path/filepath"
	"sort"
	"sync"
)

type RangeStats struct {
	Count  uint64
	Sum    int64
	MinKey []byte
	MaxKey []byte
}

type metaEntry struct {
	seq     uint64
	metric  int64
	valOff  int64
	valLen  uint32
	deleted bool
}

type Engine struct {
	mu          sync.RWMutex
	f           *os.File
	bw          *bufio.Writer
	writeHeader [29]byte
	writePos    int64
	flushedPos  int64
	index       map[string]metaEntry
	sortedKeys  []string
}

func Open(dir string) (*Engine, error) {
	if dir == "" {
		return nil, errors.New("empty dir")
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return nil, err
	}
	p := filepath.Join(dir, "vlog.dat")
	f, err := os.OpenFile(p, os.O_CREATE|os.O_RDWR, 0o644)
	if err != nil {
		return nil, err
	}
	// Reserve index capacity for the calibration workload without retaining payloads.
	idx := make(map[string]metaEntry, 160000)
	var validPos int64
	br := bufio.NewReaderSize(f, 256<<10)
	var hdr [29]byte
	for {
		if _, err := io.ReadFull(br, hdr[:]); err != nil {
			break
		}
		crc := binary.LittleEndian.Uint32(hdr[0:4])
		op := hdr[4]
		seq := binary.LittleEndian.Uint64(hdr[5:13])
		metric := int64(binary.LittleEndian.Uint64(hdr[13:21]))
		klen := binary.LittleEndian.Uint32(hdr[21:25])
		plen := binary.LittleEndian.Uint32(hdr[25:29])
		if (op != 1 && op != 2) || klen == 0 || klen > 512 || plen > 128*1024 {
			break
		}
		body := make([]byte, klen+plen)
		if _, err := io.ReadFull(br, body); err != nil {
			break
		}
		h := crc32.NewIEEE()
		_, _ = h.Write(hdr[4:])
		_, _ = h.Write(body)
		if h.Sum32() != crc {
			break
		}
		k := string(body[:klen])
		valOff := validPos + 29 + int64(klen)
		validPos += int64(29 + klen + plen)
		cur, exists := idx[k]
		if !exists || seq > cur.seq {
			if op == 2 {
				idx[k] = metaEntry{seq: seq, deleted: true}
			} else {
				idx[k] = metaEntry{seq: seq, metric: metric, valOff: valOff, valLen: plen}
			}
		}
	}
	if err := f.Truncate(validPos); err != nil {
		_ = f.Close()
		return nil, err
	}
	if _, err := f.Seek(validPos, io.SeekStart); err != nil {
		_ = f.Close()
		return nil, err
	}
	return &Engine{
		f:          f,
		bw:         bufio.NewWriterSize(f, 512<<10),
		writePos:   validPos,
		flushedPos: validPos,
		index:      idx,
	}, nil
}

func (e *Engine) appendRecordLocked(op byte, key []byte, metric int64, payload []byte, seq uint64) (int64, error) {
	// Writers hold e.mu. Reuse the header instead of allocating one per record.
	hdr := &e.writeHeader
	hdr[4] = op
	binary.LittleEndian.PutUint64(hdr[5:13], seq)
	binary.LittleEndian.PutUint64(hdr[13:21], uint64(metric))
	binary.LittleEndian.PutUint32(hdr[21:25], uint32(len(key)))
	binary.LittleEndian.PutUint32(hdr[25:29], uint32(len(payload)))
	checksum := crc32.ChecksumIEEE(hdr[4:])
	checksum = crc32.Update(checksum, crc32.IEEETable, key)
	checksum = crc32.Update(checksum, crc32.IEEETable, payload)
	binary.LittleEndian.PutUint32(hdr[0:4], checksum)
	recLen := 29 + len(key) + len(payload)
	if e.bw.Available() < recLen {
		if err := e.bw.Flush(); err != nil {
			return 0, err
		}
		e.flushedPos = e.writePos
	}
	if _, err := e.bw.Write(hdr[:]); err != nil {
		return 0, err
	}
	if _, err := e.bw.Write(key); err != nil {
		return 0, err
	}
	if len(payload) > 0 {
		if _, err := e.bw.Write(payload); err != nil {
			return 0, err
		}
	}
	valOff := e.writePos + 29 + int64(len(key))
	e.writePos += int64(recLen)
	if e.bw.Buffered() == 0 {
		e.flushedPos = e.writePos
	}
	return valOff, nil
}

func (e *Engine) Put(key []byte, metric int64, payload []byte, seq uint64) error {
	if len(key) == 0 {
		return errors.New("empty key")
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	cur, exists := e.index[string(key)]
	if exists && seq <= cur.seq {
		return nil
	}
	valOff, err := e.appendRecordLocked(1, key, metric, payload, seq)
	if err != nil {
		return err
	}
	e.index[string(key)] = metaEntry{seq: seq, metric: metric, valOff: valOff, valLen: uint32(len(payload))}
	return nil
}

func (e *Engine) Delete(key []byte, seq uint64) error {
	if len(key) == 0 {
		return errors.New("empty key")
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	cur, exists := e.index[string(key)]
	if exists && seq <= cur.seq {
		return nil
	}
	if _, err := e.appendRecordLocked(2, key, 0, nil, seq); err != nil {
		return err
	}
	e.index[string(key)] = metaEntry{seq: seq, deleted: true}
	return nil
}

func (e *Engine) Get(key []byte) (int64, []byte, uint64, bool, error) {
	if len(key) == 0 {
		return 0, nil, 0, false, errors.New("empty key")
	}
	e.mu.RLock()
	cur, exists := e.index[string(key)]
	if !exists || cur.deleted {
		e.mu.RUnlock()
		return 0, nil, 0, false, nil
	}
	needFlush := cur.valOff+int64(cur.valLen) > e.flushedPos
	e.mu.RUnlock()

	if needFlush {
		e.mu.Lock()
		if cur2, ok2 := e.index[string(key)]; !ok2 || cur2.deleted {
			e.mu.Unlock()
			return 0, nil, 0, false, nil
		} else {
			cur = cur2
		}
		if cur.valOff+int64(cur.valLen) > e.flushedPos {
			if err := e.bw.Flush(); err != nil {
				e.mu.Unlock()
				return 0, nil, 0, false, err
			}
			e.flushedPos = e.writePos
		}
		e.mu.Unlock()
	}

	out := make([]byte, cur.valLen)
	if cur.valLen > 0 {
		if _, err := e.f.ReadAt(out, cur.valOff); err != nil {
			return 0, nil, 0, false, err
		}
	}
	return cur.metric, out, cur.seq, true, nil
}

func (e *Engine) RangeAggregate(startKey, endKey []byte) (RangeStats, error) {
	// Tombstones stay in the index, so only new keys invalidate its order.
	// Build the slice at its final size instead of growing it with every insert.
	e.mu.RLock()
	if len(e.sortedKeys) != len(e.index) {
		e.mu.RUnlock()
		e.mu.Lock()
		defer e.mu.Unlock()
		if len(e.sortedKeys) != len(e.index) {
			e.sortedKeys = make([]string, 0, len(e.index))
			for k := range e.index {
				e.sortedKeys = append(e.sortedKeys, k)
			}
			sort.Strings(e.sortedKeys)
		}
	} else {
		defer e.mu.RUnlock()
	}

	startStr := string(startKey)
	endStr := string(endKey)
	hasEnd := len(endKey) > 0
	if hasEnd && len(startKey) > 0 && startStr >= endStr {
		return RangeStats{}, nil
	}
	lo := 0
	if len(startKey) > 0 {
		lo = sort.SearchStrings(e.sortedKeys, startStr)
	}
	var st RangeStats
	var last string
	for i := lo; i < len(e.sortedKeys); i++ {
		k := e.sortedKeys[i]
		if hasEnd && k >= endStr {
			break
		}
		cur := e.index[k]
		if cur.deleted {
			continue
		}
		if st.Count == 0 {
			st.MinKey = []byte(k)
		}
		st.Count++
		st.Sum += cur.metric
		last = k
	}
	if st.Count > 0 {
		st.MaxKey = []byte(last)
	}
	return st, nil
}

func (e *Engine) Sync() error {
	e.mu.Lock()
	defer e.mu.Unlock()
	if err := e.bw.Flush(); err != nil {
		return err
	}
	e.flushedPos = e.writePos
	return e.f.Sync()
}

func (e *Engine) Close() error {
	e.mu.Lock()
	defer e.mu.Unlock()
	if err := e.bw.Flush(); err != nil {
		return err
	}
	e.flushedPos = e.writePos
	if err := e.f.Sync(); err != nil {
		_ = e.f.Close()
		return err
	}
	return e.f.Close()
}
'''


class LSMQuantHarnessTests(unittest.TestCase):
    def test_large_ranges_reject_wrong_results_even_when_bounds_are_valid(self):
        # Keep the small L0 cases and the full-table reopen check correct.
        anchor = "return st, nil"
        self.assertEqual(WISCKEY_REF_GO.count(anchor), 1)
        for defect in ("st.Sum++", "st.Count++", "st = RangeStats{}",
                       "st.MinKey = st.MaxKey", "st.MaxKey = st.MinKey"):
            with self.subTest(defect=defect), tempfile.TemporaryDirectory() as d:
                work = Path(d)
                with zipfile.ZipFile(HERE / "starter.zip") as zf:
                    zf.extractall(work)
                # Corrupt just the last query, so sampling only early ranges cannot pass.
                last_start = f"k/{(999 * 73) & 0xffff:04x}/"
                faulty = WISCKEY_REF_GO.replace(
                    anchor, f'if startStr == "{last_start}" {{ {defect} }}\n\t{anchor}')
                (work / "internal/engine/engine.go").write_text(faulty)
                oracle = work / "internal/lsmcheck"
                oracle.mkdir()
                (oracle / "oracle_test.go").write_bytes(grade.ORACLE.read_bytes())
                rc, out, err = grade.run_stage_b_bench(work, use_docker=False)
                tests, _ = grade.parse_go_json(out)
                self.assertNotEqual(rc, 0, f"accepted incorrect large ranges: {defect}")
                self.assertEqual(tests.get(grade.BENCH_TEST), "fail", err)
                self.assertIn("RangeAggregate mismatch #999", out)

    def test_starter_stub_scores_tier_zero(self):
        manifest = json.loads((HERE / "manifest.json").read_text())
        self.assertEqual(grade.sha256_bytes((HERE / "starter.zip").read_bytes()), manifest["starterSha256"])
        with tempfile.TemporaryDirectory() as d:
            with zipfile.ZipFile(HERE / "starter.zip") as zf:
                zf.extractall(d)
            res = grade.grade(d, use_docker=False, race=True)
            self.assertTrue(res["compliant"])
            self.assertTrue(res["checks"]["L0.selfAndRaceTests"])
            self.assertEqual(res["tier"], 0)
            self.assertFalse(res["passed"])

    def test_naive_in_memory_map_passes_l0_but_killed_by_64mib_ceiling(self):
        with tempfile.TemporaryDirectory() as d:
            dpath = Path(d)
            with zipfile.ZipFile(HERE / "starter.zip") as zf:
                zf.extractall(dpath)
            (dpath / "internal/engine/engine.go").write_text(NAIVE_INMEM_GO)
            res = grade.grade(d, use_docker=False, race=True)
            self.assertTrue(res["compliant"])
            # Passes L0 correctness & torn-write crash recovery under -race:
            self.assertTrue(res["checks"]["TestL0_LWWZombieResurrectionAndRangeSemantics"])
            self.assertTrue(res["checks"]["TestL0_ConcurrentReadWriteAndTornWriteCrashRecovery"])
            # MUST be disqualified at Stage B by the 52 MiB HeapInuse ceiling!
            self.assertFalse(res["checks"]["L1.memoryCapped64MiBSurvival"])
            self.assertEqual(res["tier"], 0)
            self.assertFalse(res["passed"])

    def test_wisckey_value_separated_reference_achieves_high_tier_under_64mib(self):
        with tempfile.TemporaryDirectory() as d:
            dpath = Path(d)
            with zipfile.ZipFile(HERE / "starter.zip") as zf:
                zf.extractall(dpath)
            (dpath / "internal/engine/engine.go").write_text(WISCKEY_REF_GO)
            res = grade.grade(d, use_docker=False, race=True)
            self.assertTrue(res["compliant"])
            self.assertTrue(res["passed"], f"reference failed: {res}")
            self.assertEqual(res["benchmark"]["distinctKeys"], 160000)
            self.assertGreaterEqual(res["tier"], 3, f"expected reference >= Gold Tier 3, got: {res}")
            self.assertLess(res["benchmark"]["peakHeapInuseMiB"], 45.0)


if __name__ == "__main__":
    unittest.main()
