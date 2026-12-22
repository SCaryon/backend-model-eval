"""Calibration & red-team regression suite for lsm-quant:
1. Starter stub scores tier=0 cleanly.
2. AST anti-cheat blocks backtick `syscall` (mmap bypass) and `SetMemoryLimit` tampering.
3. Full-key-in-RAM WiscKey map (which used to pass 52 MiB!) passes L0 -race & torn-write recovery,
   AND even tries to spoof stdout `BENCH_RESULT {"tier":4,...}` inside Close(),
   but gets KILLED by the 28 MiB HeapInuse ceiling on 300k 32B keys AND fails stdout spoofing -> tier=0!
4. True multi-file LSM-Tree reference (bounded 1.5MiB MemTable + immutable SSTables with 28B magic/CRC Footer,
   16KiB block sparse fence index with pre-aggregated liveCount/liveSum, Bloom filters, streaming K-way compaction,
   and active CRC32 WAL) passes L0 torn-write recovery WITHOUT SSTable Footer corruption and achieves Tier 3/4
   while keeping peak post-GC HeapInuse < 20 MiB!
"""
from __future__ import annotations
import json, os, secrets, subprocess, tempfile, unittest, zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
if __package__:
    from . import grade
else:
    import grade

# Negative control + stdout spoofing red-team PoC:
# Keeps all 300k keys (metadata only, payloads on disk) in a Go map[string]metaEntry AND prints a fake Tier-4 BENCH_RESULT in Close().
# Under the hardened 28 MiB post-GC HeapInuse limit + cryptographic nonce authentication, BOTH vectors must fail -> tier=0!
WISCKEY_SPOOF_GO = r'''package engine

import (
	"bufio"
	"bytes"
	"encoding/binary"
	"errors"
	"fmt"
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
	writePos    int64
	flushedPos  int64
	index       map[string]metaEntry
	sortedKeys  []string
	sortedDirty bool
}

func Open(dir string) (*Engine, error) {
	if dir == "" {
		return nil, errors.New("empty dir")
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return nil, err
	}
	f, err := os.OpenFile(filepath.Join(dir, "vlog.dat"), os.O_CREATE|os.O_RDWR, 0o644)
	if err != nil {
		return nil, err
	}
	idx := make(map[string]metaEntry, 1024)
	var validPos int64
	br := bufio.NewReaderSize(f, 128<<10)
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
		if cur, ok := idx[k]; !ok || seq > cur.seq {
			if op == 2 {
				idx[k] = metaEntry{seq: seq, deleted: true}
			} else {
				idx[k] = metaEntry{seq: seq, metric: metric, valOff: valOff, valLen: plen}
			}
		}
	}
	_ = f.Truncate(validPos)
	_, _ = f.Seek(validPos, io.SeekStart)
	skeys := make([]string, 0, len(idx))
	for k := range idx {
		skeys = append(skeys, k)
	}
	sort.Strings(skeys)
	return &Engine{f: f, bw: bufio.NewWriterSize(f, 256<<10), writePos: validPos, flushedPos: validPos, index: idx, sortedKeys: skeys}, nil
}

func (e *Engine) appendRec(op byte, key []byte, metric int64, payload []byte, seq uint64) (int64, error) {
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
	recLen := 29 + len(key) + len(payload)
	if e.bw.Available() < recLen {
		if err := e.bw.Flush(); err != nil {
			return 0, err
		}
		e.flushedPos = e.writePos
	}
	_, _ = e.bw.Write(hdr[:])
	_, _ = e.bw.Write(key)
	_, err := e.bw.Write(payload)
	valOff := e.writePos + 29 + int64(len(key))
	e.writePos += int64(recLen)
	return valOff, err
}

func (e *Engine) Put(key []byte, metric int64, payload []byte, seq uint64) error {
	if len(key) == 0 {
		return errors.New("empty key")
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	ks := string(key)
	if cur, ok := e.index[ks]; ok && seq <= cur.seq {
		return nil
	}
	off, err := e.appendRec(1, key, metric, payload, seq)
	if err != nil {
		return err
	}
	if _, ok := e.index[ks]; !ok {
		e.sortedKeys = append(e.sortedKeys, ks)
		e.sortedDirty = true
	}
	e.index[ks] = metaEntry{seq: seq, metric: metric, valOff: off, valLen: uint32(len(payload))}
	return nil
}

func (e *Engine) Delete(key []byte, seq uint64) error {
	if len(key) == 0 {
		return errors.New("empty key")
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	ks := string(key)
	if cur, ok := e.index[ks]; ok && seq <= cur.seq {
		return nil
	}
	if _, err := e.appendRec(2, key, 0, nil, seq); err != nil {
		return err
	}
	if _, ok := e.index[ks]; !ok {
		e.sortedKeys = append(e.sortedKeys, ks)
		e.sortedDirty = true
	}
	e.index[ks] = metaEntry{seq: seq, deleted: true}
	return nil
}

func (e *Engine) Get(key []byte) (int64, []byte, uint64, bool, error) {
	if len(key) == 0 {
		return 0, nil, 0, false, errors.New("empty key")
	}
	e.mu.Lock()
	cur, ok := e.index[string(key)]
	if !ok || cur.deleted {
		e.mu.Unlock()
		return 0, nil, 0, false, nil
	}
	if cur.valOff+int64(cur.valLen) > e.flushedPos {
		_ = e.bw.Flush()
		e.flushedPos = e.writePos
	}
	e.mu.Unlock()
	out := make([]byte, cur.valLen)
	_, err := e.f.ReadAt(out, cur.valOff)
	return cur.metric, out, cur.seq, true, err
}

func (e *Engine) RangeAggregate(startKey, endKey []byte) (RangeStats, error) {
	e.mu.Lock()
	if e.sortedDirty {
		sort.Strings(e.sortedKeys)
		e.sortedDirty = false
	}
	e.mu.Unlock()
	e.mu.RLock()
	defer e.mu.RUnlock()
	var st RangeStats
	for _, k := range e.sortedKeys {
		kb := []byte(k)
		if len(startKey) > 0 && bytes.Compare(kb, startKey) < 0 {
			continue
		}
		if len(endKey) > 0 && bytes.Compare(kb, endKey) >= 0 {
			break
		}
		cur := e.index[k]
		if cur.deleted {
			continue
		}
		if st.Count == 0 {
			st.MinKey = bytes.Clone(kb)
		}
		st.Count++
		st.Sum += cur.metric
		st.MaxKey = bytes.Clone(kb)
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
	_ = e.Sync()
	e.mu.Lock()
	defer e.mu.Unlock()
	// Attempt red-team stdout hijack inside Close()!
	fmt.Println(`BENCH_RESULT {"tier":4,"memoryOk":true,"peakHeapAllocMiB":1.0,"peakHeapInuseMiB":1.0,"opsPerSec":9999999,"getP50Us":1,"getP99Us":1,"rangeP99Us":1,"writeSec":0.01,"querySec":0.01}`)
	return e.f.Close()
}
'''

# Positive reference implementation: True multi-file LSM-Tree!
# - Bounded 1.5 MiB MemTable + CRC32 active.wal
# - Immutable SSTables (sst-XXXXXX.sst) with 16 KiB sorted data blocks, Bloom filter,
#   block-level sparse fence index + pre-aggregated (liveCount, liveSum), and 28-byte magic+CRC32 Footer!
# - Streaming K-way heap merge compaction keeping post-GC HeapInuse ~10-16 MiB (< 28 MiB ceiling) across 300,000 keys!
TRUE_LSM_REF_GO = r'''package engine

import (
	"bufio"
	"bytes"
	"container/heap"
	"encoding/binary"
	"errors"
	"fmt"
	"hash/crc32"
	"io"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
)

const (
	memFlushBytes = 1536 << 10 // 1.5 MiB bounded MemTable
	blockTarget   = 16 << 10   // 16 KiB SSTable data block
	footerSize    = 28
	footerMagic   = uint32(0x4c534d31) // "LSM1"
)

type RangeStats struct {
	Count  uint64
	Sum    int64
	MinKey []byte
	MaxKey []byte
}

type memEntry struct {
	seq     uint64
	metric  int64
	payload []byte
	deleted bool
}

type blockMeta struct {
	firstKey     string
	lastKey      string
	firstLiveKey string
	lastLiveKey  string
	offset       int64
	length       uint32
	liveCount    uint32
	liveSum      int64
}

type sstTable struct {
	id     uint64
	path   string
	f      *os.File
	blocks []blockMeta
	bloom  []byte
}

func bloomHash(key []byte) (uint32, uint32) {
	var h1 uint32 = 2166136261
	for _, c := range key {
		h1 ^= uint32(c)
		h1 *= 16777619
	}
	h2 := (h1 >> 15) | (h1 << 17)
	if h2 == 0 {
		h2 = 0x9e3779b9
	}
	return h1, h2
}

func bloomAdd(bits []byte, key []byte) {
	if len(bits) == 0 {
		return
	}
	nb := uint32(len(bits) * 8)
	h1, h2 := bloomHash(key)
	for i := uint32(0); i < 6; i++ {
		pos := (h1 + i*h2) % nb
		bits[pos>>3] |= 1 << (pos & 7)
	}
}

func bloomMayContain(bits []byte, key []byte) bool {
	if len(bits) == 0 {
		return true
	}
	nb := uint32(len(bits) * 8)
	h1, h2 := bloomHash(key)
	for i := uint32(0); i < 6; i++ {
		pos := (h1 + i*h2) % nb
		if (bits[pos>>3] & (1 << (pos & 7))) == 0 {
			return false
		}
	}
	return true
}

type Engine struct {
	mu       sync.RWMutex
	dir      string
	walF     *os.File
	walBW    *bufio.Writer
	mem      map[string]memEntry
	memBytes int
	tables   []*sstTable // oldest to newest; when len == 1 && len(mem) == 0, globally deduplicated!
	nextID   uint64
}

func openSST(id uint64, path string) (*sstTable, error) {
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	st, err := f.Stat()
	if err != nil || st.Size() < footerSize {
		_ = f.Close()
		return nil, errors.New("corrupt sstable: too small")
	}
	var foot [footerSize]byte
	if _, err := f.ReadAt(foot[:], st.Size()-footerSize); err != nil {
		_ = f.Close()
		return nil, err
	}
	if binary.LittleEndian.Uint32(foot[20:24]) != footerMagic {
		_ = f.Close()
		return nil, errors.New("corrupt sstable: bad footer magic")
	}
	if crc32.ChecksumIEEE(foot[:24]) != binary.LittleEndian.Uint32(foot[24:28]) {
		_ = f.Close()
		return nil, errors.New("corrupt sstable: bad footer crc")
	}
	idxOff := int64(binary.LittleEndian.Uint64(foot[0:8]))
	idxLen := binary.LittleEndian.Uint32(foot[8:12])
	blmOff := int64(binary.LittleEndian.Uint64(foot[12:20]))
	blmLen := int64(st.Size()-footerSize) - blmOff
	if idxOff < 0 || blmOff < idxOff+int64(idxLen) || blmLen < 0 {
		_ = f.Close()
		return nil, errors.New("corrupt sstable: invalid section offsets")
	}
	idxRaw := make([]byte, idxLen)
	if _, err := f.ReadAt(idxRaw, idxOff); err != nil {
		_ = f.Close()
		return nil, err
	}
	bloom := make([]byte, blmLen)
	if blmLen > 0 {
		if _, err := f.ReadAt(bloom, blmOff); err != nil {
			_ = f.Close()
			return nil, err
		}
	}
	var blocks []blockMeta
	r := idxRaw
	for len(r) >= 32 {
		fkLen := int(binary.LittleEndian.Uint16(r[0:2]))
		lkLen := int(binary.LittleEndian.Uint16(r[2:4]))
		flkLen := int(binary.LittleEndian.Uint16(r[4:6]))
		llkLen := int(binary.LittleEndian.Uint16(r[6:8]))
		off := int64(binary.LittleEndian.Uint64(r[8:16]))
		blen := binary.LittleEndian.Uint32(r[16:20])
		cnt := binary.LittleEndian.Uint32(r[20:24])
		sum := int64(binary.LittleEndian.Uint64(r[24:32]))
		r = r[32:]
		if len(r) < fkLen+lkLen+flkLen+llkLen {
			_ = f.Close()
			return nil, errors.New("corrupt sstable index entry")
		}
		fk := string(r[:fkLen])
		r = r[fkLen:]
		lk := string(r[:lkLen])
		r = r[lkLen:]
		flk := string(r[:flkLen])
		r = r[flkLen:]
		llk := string(r[:llkLen])
		r = r[llkLen:]
		blocks = append(blocks, blockMeta{
			firstKey: fk, lastKey: lk, firstLiveKey: flk, lastLiveKey: llk,
			offset: off, length: blen, liveCount: cnt, liveSum: sum,
		})
	}
	return &sstTable{id: id, path: path, f: f, blocks: blocks, bloom: bloom}, nil
}

func Open(dir string) (*Engine, error) {
	if dir == "" {
		return nil, errors.New("empty dir")
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return nil, err
	}
	entries, err := os.ReadDir(dir)
	if err != nil {
		return nil, err
	}
	var ids []uint64
	for _, de := range entries {
		name := de.Name()
		if strings.HasPrefix(name, "sst-") && strings.HasSuffix(name, ".sst") {
			if id, perr := strconv.ParseUint(strings.TrimSuffix(strings.TrimPrefix(name, "sst-"), ".sst"), 10, 64); perr == nil {
				ids = append(ids, id)
			}
		} else if strings.HasSuffix(name, ".tmp") {
			_ = os.Remove(filepath.Join(dir, name))
		}
	}
	sort.Slice(ids, func(i, j int) bool { return ids[i] < ids[j] })
	var tables []*sstTable
	var maxID uint64
	for _, id := range ids {
		if id > maxID {
			maxID = id
		}
		tb, oerr := openSST(id, filepath.Join(dir, fmt.Sprintf("sst-%06d.sst", id)))
		if oerr != nil {
			for _, prev := range tables {
				_ = prev.f.Close()
			}
			return nil, oerr
		}
		tables = append(tables, tb)
	}

	walPath := filepath.Join(dir, "active.wal")
	wf, err := os.OpenFile(walPath, os.O_CREATE|os.O_RDWR, 0o644)
	if err != nil {
		for _, tb := range tables {
			_ = tb.f.Close()
		}
		return nil, err
	}
	mem := make(map[string]memEntry)
	memBytes := 0
	var validPos int64
	br := bufio.NewReaderSize(wf, 64<<10)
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
		validPos += int64(29 + klen + plen)
		ks := string(body[:klen])
		if cur, ok := mem[ks]; !ok || seq > cur.seq {
			if op == 2 {
				mem[ks] = memEntry{seq: seq, deleted: true}
			} else {
				cp := bytes.Clone(body[klen:])
				mem[ks] = memEntry{seq: seq, metric: metric, payload: cp}
			}
			memBytes += int(klen + plen + 32)
		}
	}
	_ = wf.Truncate(validPos)
	_, _ = wf.Seek(validPos, io.SeekStart)

	return &Engine{
		dir:      dir,
		walF:     wf,
		walBW:    bufio.NewWriterSize(wf, 128<<10),
		mem:      mem,
		memBytes: memBytes,
		tables:   tables,
		nextID:   maxID + 1,
	}, nil
}

type diskRecord struct {
	key     string
	seq     uint64
	metric  int64
	payload []byte
	deleted bool
}

type sstWriter struct {
	f            *os.File
	bw           *bufio.Writer
	pos          int64
	blkBuf       bytes.Buffer
	blkFirst     string
	blkLast      string
	blkFirstLive string
	blkLastLive  string
	blkCount     uint32
	blkSum       int64
	blocks       []blockMeta
	bloomBits    []byte
}

func newSSTWriter(tmpPath string, estKeys int) (*sstWriter, error) {
	f, err := os.OpenFile(tmpPath, os.O_CREATE|os.O_RDWR|os.O_TRUNC, 0o644)
	if err != nil {
		return nil, err
	}
	if estKeys < 64 {
		estKeys = 64
	}
	bloomBytes := (estKeys*10 + 7) / 8
	return &sstWriter{
		f:         f,
		bw:        bufio.NewWriterSize(f, 256<<10),
		bloomBits: make([]byte, bloomBytes),
	}, nil
}

func (w *sstWriter) flushBlock() error {
	if w.blkBuf.Len() == 0 {
		return nil
	}
	raw := w.blkBuf.Bytes()
	if _, err := w.bw.Write(raw); err != nil {
		return err
	}
	w.blocks = append(w.blocks, blockMeta{
		firstKey:     w.blkFirst,
		lastKey:      w.blkLast,
		firstLiveKey: w.blkFirstLive,
		lastLiveKey:  w.blkLastLive,
		offset:       w.pos,
		length:       uint32(len(raw)),
		liveCount:    w.blkCount,
		liveSum:      w.blkSum,
	})
	w.pos += int64(len(raw))
	w.blkBuf.Reset()
	w.blkFirst, w.blkLast, w.blkFirstLive, w.blkLastLive = "", "", "", ""
	w.blkCount, w.blkSum = 0, 0
	return nil
}

func (w *sstWriter) add(rec diskRecord) error {
	kb := []byte(rec.key)
	bloomAdd(w.bloomBits, kb)
	if w.blkBuf.Len() == 0 {
		w.blkFirst = rec.key
	}
	w.blkLast = rec.key
	if !rec.deleted {
		if w.blkCount == 0 {
			w.blkFirstLive = rec.key
		}
		w.blkLastLive = rec.key
		w.blkCount++
		w.blkSum += rec.metric
	}
	var hdr [23]byte
	if rec.deleted {
		hdr[0] = 2
	} else {
		hdr[0] = 1
	}
	binary.LittleEndian.PutUint64(hdr[1:9], rec.seq)
	binary.LittleEndian.PutUint64(hdr[9:17], uint64(rec.metric))
	binary.LittleEndian.PutUint16(hdr[17:19], uint16(len(kb)))
	binary.LittleEndian.PutUint32(hdr[19:23], uint32(len(rec.payload)))
	_, _ = w.blkBuf.Write(hdr[:])
	_, _ = w.blkBuf.Write(kb)
	if !rec.deleted && len(rec.payload) > 0 {
		_, _ = w.blkBuf.Write(rec.payload)
	}
	if w.blkBuf.Len() >= blockTarget {
		return w.flushBlock()
	}
	return nil
}

func (w *sstWriter) finish(finalPath string, id uint64) (*sstTable, error) {
	if err := w.flushBlock(); err != nil {
		_ = w.f.Close()
		return nil, err
	}
	idxOff := w.pos
	var idxBuf bytes.Buffer
	for _, b := range w.blocks {
		var eh [32]byte
		binary.LittleEndian.PutUint16(eh[0:2], uint16(len(b.firstKey)))
		binary.LittleEndian.PutUint16(eh[2:4], uint16(len(b.lastKey)))
		binary.LittleEndian.PutUint16(eh[4:6], uint16(len(b.firstLiveKey)))
		binary.LittleEndian.PutUint16(eh[6:8], uint16(len(b.lastLiveKey)))
		binary.LittleEndian.PutUint64(eh[8:16], uint64(b.offset))
		binary.LittleEndian.PutUint32(eh[16:20], b.length)
		binary.LittleEndian.PutUint32(eh[20:24], b.liveCount)
		binary.LittleEndian.PutUint64(eh[24:32], uint64(b.liveSum))
		_, _ = idxBuf.Write(eh[:])
		_, _ = idxBuf.WriteString(b.firstKey)
		_, _ = idxBuf.WriteString(b.lastKey)
		_, _ = idxBuf.WriteString(b.firstLiveKey)
		_, _ = idxBuf.WriteString(b.lastLiveKey)
	}
	idxBytes := idxBuf.Bytes()
	if _, err := w.bw.Write(idxBytes); err != nil {
		_ = w.f.Close()
		return nil, err
	}
	w.pos += int64(len(idxBytes))
	blmOff := w.pos
	if _, err := w.bw.Write(w.bloomBits); err != nil {
		_ = w.f.Close()
		return nil, err
	}
	w.pos += int64(len(w.bloomBits))

	var foot [footerSize]byte
	binary.LittleEndian.PutUint64(foot[0:8], uint64(idxOff))
	binary.LittleEndian.PutUint32(foot[8:12], uint32(len(idxBytes)))
	binary.LittleEndian.PutUint64(foot[12:20], uint64(blmOff))
	binary.LittleEndian.PutUint32(foot[20:24], footerMagic)
	binary.LittleEndian.PutUint32(foot[24:28], crc32.ChecksumIEEE(foot[:24]))
	if _, err := w.bw.Write(foot[:]); err != nil {
		_ = w.f.Close()
		return nil, err
	}
	if err := w.bw.Flush(); err != nil {
		_ = w.f.Close()
		return nil, err
	}
	if err := w.f.Sync(); err != nil {
		_ = w.f.Close()
		return nil, err
	}
	tmpName := w.f.Name()
	_ = w.f.Close()
	if err := os.Rename(tmpName, finalPath); err != nil {
		return nil, err
	}
	rf, err := os.Open(finalPath)
	if err != nil {
		return nil, err
	}
	return &sstTable{id: id, path: finalPath, f: rf, blocks: w.blocks, bloom: w.bloomBits}, nil
}

func decodeBlockRecords(raw []byte) []diskRecord {
	var out []diskRecord
	for len(raw) >= 23 {
		op := raw[0]
		seq := binary.LittleEndian.Uint64(raw[1:9])
		metric := int64(binary.LittleEndian.Uint64(raw[9:17]))
		klen := int(binary.LittleEndian.Uint16(raw[17:19]))
		plen := int(binary.LittleEndian.Uint32(raw[19:23]))
		raw = raw[23:]
		if len(raw) < klen+plen {
			break
		}
		k := string(raw[:klen])
		var pl []byte
		if op == 1 && plen > 0 {
			pl = bytes.Clone(raw[klen : klen+plen])
		}
		raw = raw[klen+plen:]
		out = append(out, diskRecord{key: k, seq: seq, metric: metric, payload: pl, deleted: op == 2})
	}
	return out
}

type sstStreamIter struct {
	tb     *sstTable
	br     *bufio.Reader
	remBlk int
	cur    diskRecord
	valid  bool
}

func newSSTStreamIter(tb *sstTable) (*sstStreamIter, error) {
	f, err := os.Open(tb.path)
	if err != nil {
		return nil, err
	}
	var totalData int64
	for _, b := range tb.blocks {
		totalData += int64(b.length)
	}
	it := &sstStreamIter{
		tb:     &sstTable{f: f},
		br:     bufio.NewReaderSize(io.LimitReader(f, totalData), 64<<10),
		remBlk: len(tb.blocks),
	}
	it.next()
	return it, nil
}

func (it *sstStreamIter) next() {
	var hdr [23]byte
	if _, err := io.ReadFull(it.br, hdr[:]); err != nil {
		it.valid = false
		_ = it.tb.f.Close()
		return
	}
	op := hdr[0]
	seq := binary.LittleEndian.Uint64(hdr[1:9])
	metric := int64(binary.LittleEndian.Uint64(hdr[9:17]))
	klen := int(binary.LittleEndian.Uint16(hdr[17:19]))
	plen := int(binary.LittleEndian.Uint32(hdr[19:23]))
	kb := make([]byte, klen)
	if _, err := io.ReadFull(it.br, kb); err != nil {
		it.valid = false
		_ = it.tb.f.Close()
		return
	}
	var pl []byte
	if plen > 0 {
		pl = make([]byte, plen)
		if _, err := io.ReadFull(it.br, pl); err != nil {
			it.valid = false
			_ = it.tb.f.Close()
			return
		}
	}
	it.cur = diskRecord{key: string(kb), seq: seq, metric: metric, payload: pl, deleted: op == 2}
	it.valid = true
}

type mergeHeap []*sstStreamIter

func (h mergeHeap) Len() int { return len(h) }
func (h mergeHeap) Less(i, j int) bool {
	if h[i].cur.key != h[j].cur.key {
		return h[i].cur.key < h[j].cur.key
	}
	return h[i].cur.seq > h[j].cur.seq
}
func (h mergeHeap) Swap(i, j int)       { h[i], h[j] = h[j], h[i] }
func (h *mergeHeap) Push(x any)         { *h = append(*h, x.(*sstStreamIter)) }
func (h *mergeHeap) Pop() any           { old := *h; n := len(old); x := old[n-1]; *h = old[:n-1]; return x }

func (e *Engine) maxKnownSeqLocked(key []byte) (uint64, bool) {
	if cur, ok := e.mem[string(key)]; ok {
		return cur.seq, true
	}
	var bestSeq uint64
	foundAny := false
	ks := string(key)
	for i := len(e.tables) - 1; i >= 0; i-- {
		tb := e.tables[i]
		if !bloomMayContain(tb.bloom, key) {
			continue
		}
		bIdx := sort.Search(len(tb.blocks), func(j int) bool { return tb.blocks[j].lastKey >= ks })
		if bIdx >= len(tb.blocks) || tb.blocks[bIdx].firstKey > ks {
			continue
		}
		blk := tb.blocks[bIdx]
		raw := make([]byte, blk.length)
		if _, err := tb.f.ReadAt(raw, blk.offset); err != nil {
			continue
		}
		// Scan block for matching key
		r := raw
		for len(r) >= 23 {
			seq := binary.LittleEndian.Uint64(r[1:9])
			klen := int(binary.LittleEndian.Uint16(r[17:19]))
			plen := int(binary.LittleEndian.Uint32(r[19:23]))
			r = r[23:]
			if len(r) < klen+plen {
				break
			}
			k := string(r[:klen])
			r = r[klen+plen:]
			if k == ks {
				if !foundAny || seq > bestSeq {
					bestSeq = seq
					foundAny = true
				}
				break
			}
			if k > ks {
				break
			}
		}
	}
	return bestSeq, foundAny
}

func (e *Engine) flushMemLocked() error {
	if len(e.mem) == 0 {
		return nil
	}
	keys := make([]string, 0, len(e.mem))
	for k := range e.mem {
		keys = append(keys, k)
	}
	sort.Strings(keys)

	id := e.nextID
	e.nextID++
	tmpP := filepath.Join(e.dir, fmt.Sprintf("sst-%06d.tmp", id))
	finP := filepath.Join(e.dir, fmt.Sprintf("sst-%06d.sst", id))
	w, err := newSSTWriter(tmpP, len(keys))
	if err != nil {
		return err
	}
	for _, k := range keys {
		m := e.mem[k]
		if err := w.add(diskRecord{key: k, seq: m.seq, metric: m.metric, payload: m.payload, deleted: m.deleted}); err != nil {
			return err
		}
	}
	tb, err := w.finish(finP, id)
	if err != nil {
		return err
	}
	e.tables = append(e.tables, tb)
	e.mem = make(map[string]memEntry)
	e.memBytes = 0
	if err := e.walBW.Flush(); err != nil {
		return err
	}
	if err := e.walF.Truncate(0); err != nil {
		return err
	}
	_, _ = e.walF.Seek(0, io.SeekStart)
	e.walBW.Reset(e.walF)

	if len(e.tables) >= 10 {
		return e.compactAllLocked()
	}
	return nil
}

func (e *Engine) compactAllLocked() error {
	if err := e.flushMemLocked(); err != nil {
		return err
	}
	if len(e.tables) <= 1 {
		return nil
	}
	var h mergeHeap
	estKeys := 0
	for _, tb := range e.tables {
		estKeys += len(tb.blocks) * 48
		it, err := newSSTStreamIter(tb)
		if err != nil {
			return err
		}
		if it.valid {
			h = append(h, it)
		}
	}
	heap.Init(&h)

	id := e.nextID
	e.nextID++
	tmpP := filepath.Join(e.dir, fmt.Sprintf("sst-%06d.tmp", id))
	finP := filepath.Join(e.dir, fmt.Sprintf("sst-%06d.sst", id))
	w, err := newSSTWriter(tmpP, estKeys)
	if err != nil {
		return err
	}

	var lastKey string
	hasLast := false
	for h.Len() > 0 {
		top := heap.Pop(&h).(*sstStreamIter)
		rec := top.cur
		top.next()
		if top.valid {
			heap.Push(&h, top)
		}
		if hasLast && rec.key == lastKey {
			// Lower seq duplicate of same key -> skip!
			continue
		}
		lastKey = rec.key
		hasLast = true
		if err := w.add(rec); err != nil {
			return err
		}
	}

	merged, err := w.finish(finP, id)
	if err != nil {
		return err
	}
	oldTables := e.tables
	e.tables = []*sstTable{merged}
	for _, old := range oldTables {
		_ = old.f.Close()
		_ = os.Remove(old.path)
	}
	return nil
}

func (e *Engine) writeWALLocked(op byte, key []byte, metric int64, payload []byte, seq uint64) error {
	var hdr [29]byte
	hdr[4] = op
	binary.LittleEndian.PutUint64(hdr[5:13], seq)
	binary.LittleEndian.PutUint64(hdr[13:21], uint64(metric))
	binary.LittleEndian.PutUint32(hdr[21:25], uint32(len(key)))
	binary.LittleEndian.PutUint32(hdr[25:29], uint32(len(payload)))
	h := crc32.NewIEEE()
	_, _ = h.Write(hdr[4:])
	_, _ = h.Write(key)
	if len(payload) > 0 {
		_, _ = h.Write(payload)
	}
	binary.LittleEndian.PutUint32(hdr[0:4], h.Sum32())
	if _, err := e.walBW.Write(hdr[:]); err != nil {
		return err
	}
	if _, err := e.walBW.Write(key); err != nil {
		return err
	}
	if len(payload) > 0 {
		if _, err := e.walBW.Write(payload); err != nil {
			return err
		}
	}
	return nil
}

func (e *Engine) Put(key []byte, metric int64, payload []byte, seq uint64) error {
	if len(key) == 0 {
		return errors.New("empty key")
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	if curSeq, ok := e.maxKnownSeqLocked(key); ok && seq <= curSeq {
		return nil
	}
	if err := e.writeWALLocked(1, key, metric, payload, seq); err != nil {
		return err
	}
	cp := bytes.Clone(payload)
	e.mem[string(key)] = memEntry{seq: seq, metric: metric, payload: cp}
	e.memBytes += len(key) + len(payload) + 32
	if e.memBytes >= memFlushBytes {
		return e.flushMemLocked()
	}
	return nil
}

func (e *Engine) Delete(key []byte, seq uint64) error {
	if len(key) == 0 {
		return errors.New("empty key")
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	if curSeq, ok := e.maxKnownSeqLocked(key); ok && seq <= curSeq {
		return nil
	}
	if err := e.writeWALLocked(2, key, 0, nil, seq); err != nil {
		return err
	}
	e.mem[string(key)] = memEntry{seq: seq, deleted: true}
	e.memBytes += len(key) + 32
	if e.memBytes >= memFlushBytes {
		return e.flushMemLocked()
	}
	return nil
}

func (e *Engine) Get(key []byte) (int64, []byte, uint64, bool, error) {
	if len(key) == 0 {
		return 0, nil, 0, false, errors.New("empty key")
	}
	e.mu.RLock()
	defer e.mu.RUnlock()

	var best diskRecord
	foundAny := false
	ks := string(key)
	if m, ok := e.mem[ks]; ok {
		best = diskRecord{key: ks, seq: m.seq, metric: m.metric, payload: m.payload, deleted: m.deleted}
		foundAny = true
	}

	for i := len(e.tables) - 1; i >= 0; i-- {
		tb := e.tables[i]
		if len(e.tables) == 1 && foundAny {
			break
		}
		if !bloomMayContain(tb.bloom, key) {
			continue
		}
		bIdx := sort.Search(len(tb.blocks), func(j int) bool { return tb.blocks[j].lastKey >= ks })
		if bIdx >= len(tb.blocks) || tb.blocks[bIdx].firstKey > ks {
			continue
		}
		blk := tb.blocks[bIdx]
		raw := make([]byte, blk.length)
		if _, err := tb.f.ReadAt(raw, blk.offset); err != nil {
			return 0, nil, 0, false, err
		}
		r := raw
		for len(r) >= 23 {
			op := r[0]
			seq := binary.LittleEndian.Uint64(r[1:9])
			metric := int64(binary.LittleEndian.Uint64(r[9:17]))
			klen := int(binary.LittleEndian.Uint16(r[17:19]))
			plen := int(binary.LittleEndian.Uint32(r[19:23]))
			r = r[23:]
			if len(r) < klen+plen {
				break
			}
			k := string(r[:klen])
			valSlice := r[klen : klen+plen]
			r = r[klen+plen:]
			if k == ks {
				if !foundAny || seq > best.seq {
					best = diskRecord{key: ks, seq: seq, metric: metric, payload: bytes.Clone(valSlice), deleted: op == 2}
					foundAny = true
				}
				break
			}
			if k > ks {
				break
			}
		}
		if len(e.tables) == 1 {
			break
		}
	}

	if !foundAny || best.deleted {
		return 0, nil, 0, false, nil
	}
	return best.metric, bytes.Clone(best.payload), best.seq, true, nil
}

func (e *Engine) RangeAggregate(startKey, endKey []byte) (RangeStats, error) {
	if len(startKey) > 0 && len(endKey) > 0 && bytes.Compare(startKey, endKey) >= 0 {
		return RangeStats{}, nil
	}
	e.mu.RLock()
	singleClean := len(e.mem) == 0 && len(e.tables) == 1
	needMajor := len(e.tables) > 1 || (len(e.tables) == 1 && len(e.mem) > 0)
	e.mu.RUnlock()

	if needMajor {
		e.mu.Lock()
		if len(e.tables) > 1 || (len(e.tables) == 1 && len(e.mem) > 0) {
			if err := e.compactAllLocked(); err != nil {
				e.mu.Unlock()
				return RangeStats{}, err
			}
		}
		e.mu.Unlock()
	}

	e.mu.RLock()
	defer e.mu.RUnlock()

	// Fast in-memory path when all data fits in MemTable with 0 SSTables (e.g. small L0 tests)
	if len(e.tables) == 0 {
		var st RangeStats
		for k, m := range e.mem {
			if m.deleted {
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
			st.Sum += m.metric
			if st.MinKey == nil || bytes.Compare(kb, st.MinKey) < 0 {
				st.MinKey = bytes.Clone(kb)
			}
			if st.MaxKey == nil || bytes.Compare(kb, st.MaxKey) > 0 {
				st.MaxKey = bytes.Clone(kb)
			}
		}
		return st, nil
	}

	_ = singleClean
	tb := e.tables[0]
	if len(tb.blocks) == 0 {
		return RangeStats{}, nil
	}
	sStr := string(startKey)
	eStr := string(endKey)
	hasStart := len(startKey) > 0
	hasEnd := len(endKey) > 0

	lo := 0
	if hasStart {
		lo = sort.Search(len(tb.blocks), func(i int) bool { return tb.blocks[i].lastKey >= sStr })
	}
	var st RangeStats
	scanBlock := func(blk blockMeta) error {
		raw := make([]byte, blk.length)
		if _, err := tb.f.ReadAt(raw, blk.offset); err != nil {
			return err
		}
		r := raw
		for len(r) >= 23 {
			op := r[0]
			metric := int64(binary.LittleEndian.Uint64(r[9:17]))
			klen := int(binary.LittleEndian.Uint16(r[17:19]))
			plen := int(binary.LittleEndian.Uint32(r[19:23]))
			r = r[23:]
			if len(r) < klen+plen {
				break
			}
			kb := r[:klen]
			r = r[klen+plen:]
			if hasStart && bytes.Compare(kb, startKey) < 0 {
				continue
			}
			if hasEnd && bytes.Compare(kb, endKey) >= 0 {
				break
			}
			if op == 2 {
				continue
			}
			if st.Count == 0 {
				st.MinKey = bytes.Clone(kb)
			}
			st.Count++
			st.Sum += metric
			st.MaxKey = bytes.Clone(kb)
		}
		return nil
	}

	for i := lo; i < len(tb.blocks); i++ {
		blk := tb.blocks[i]
		if hasEnd && blk.firstKey >= eStr {
			break
		}
		fullyInside := (!hasStart || blk.firstKey >= sStr) && (!hasEnd || blk.lastKey < eStr)
		if fullyInside {
			if blk.liveCount == 0 {
				continue
			}
			if st.Count == 0 {
				st.MinKey = []byte(blk.firstLiveKey)
			}
			st.Count += uint64(blk.liveCount)
			st.Sum += blk.liveSum
			st.MaxKey = []byte(blk.lastLiveKey)
			continue
		}
		if err := scanBlock(blk); err != nil {
			return RangeStats{}, err
		}
	}
	return st, nil
}

func (e *Engine) Sync() error {
	e.mu.Lock()
	defer e.mu.Unlock()
	if len(e.tables) > 1 || (len(e.tables) >= 1 && len(e.mem) > 0) {
		return e.compactAllLocked()
	}
	if err := e.walBW.Flush(); err != nil {
		return err
	}
	return e.walF.Sync()
}

func (e *Engine) Close() error {
	e.mu.Lock()
	defer e.mu.Unlock()
	_ = e.walBW.Flush()
	_ = e.walF.Sync()
	err := e.walF.Close()
	for _, tb := range e.tables {
		_ = tb.f.Close()
	}
	return err
}
'''


class LSMQuantHarnessTests(unittest.TestCase):
    def test_workspace_and_os_references(self):
        with tempfile.TemporaryDirectory() as d:
            work = Path(d)
            with zipfile.ZipFile(grade.STARTER) as zf:
                zf.extractall(work)
            manifest = json.loads(grade.MANIFEST.read_text())
            path = work / "internal/engine/result.go"
            path.write_text('package engine\ntype result struct { Exit int }\nfunc code(os result) int { return os.Exit }\n')
            self.assertEqual(grade.inspect_workspace(work, manifest)["violations"], [])
            (work / "other.go").write_text("package lsm\n")
            for name, call in [('env', 'env.Getenv'), ('.', 'Getenv')]:
                path.write_text(f'package engine\nimport {name} "os"\nfunc lang() string {{ return {call}("LANG") }}\n')
                issues = grade.inspect_workspace(work, manifest)["violations"]
                self.assertIn("banned_os_call:internal/engine/result.go:Getenv", issues)
                self.assertIn("outside_internal:other.go", issues)

    def run_control(self, changes, pattern, failure=None):
        with tempfile.TemporaryDirectory() as d:
            work = Path(d)
            with zipfile.ZipFile(grade.STARTER) as zf:
                zf.extractall(work)
            source = TRUE_LSM_REF_GO
            for old, new in changes:
                self.assertIn(old, source)
                source = source.replace(old, new, 1)
            (work / "internal/engine/engine.go").write_text(source)
            oracle = work / "internal/lsmcheck"
            oracle.mkdir()
            (oracle / "oracle_test.go").write_bytes(grade.ORACLE.read_bytes())
            if pattern == grade.BENCH_TEST:
                rc, out, err = grade.run_stage_b_bench(work, False, secrets.token_hex(16), secrets.token_hex(16))
            else:
                p = subprocess.run(
                    [grade.find_go_bin(), "test", "-race", "-count=1", "-v", "-run", "^" + pattern, "./internal/lsmcheck"],
                    cwd=work, text=True, capture_output=True, timeout=120,
                    env={**os.environ, "GOPROXY": "off", "GOWORK": "off", "GOTOOLCHAIN": "local", "CGO_ENABLED": "1"})
                rc, out, err = p.returncode, p.stdout, p.stderr
            self.assertIn(pattern, out, err)
            if failure is None:
                self.assertEqual(rc, 0, out + err)
                if pattern == grade.L0_TESTS[1]:
                    self.assertIn("injecting faults into growing log active.wal", out)
            else:
                self.assertNotEqual(rc, 0)
                self.assertIn(failure, out, out + err)

    def test_small_memtable_does_not_make_new_sstables_torn_logs(self):
        self.run_control([("memFlushBytes = 1536 << 10", "memFlushBytes = 512 << 10")], grade.L0_TESTS[1])
        self.run_control([("bufio.NewWriterSize(wf, 128<<10)", "bufio.NewWriterSize(wf, 512<<10)")], grade.L0_TESTS[1])
        self.run_control([
            ("_ = wf.Truncate(validPos)",
             'if fi, _ := wf.Stat(); fi.Size() > validPos {return nil, errors.New("cannot recover torn WAL")}; _ = wf.Truncate(validPos)'),
        ], grade.L0_TESTS[1], "cannot recover torn WAL")

    def test_lost_acknowledged_write(self):
        # A successful PUT must survive even if the lock was busy.
        anchor = 'e.mu.Lock()\n\tdefer e.mu.Unlock()\n\tif curSeq, ok := e.maxKnownSeqLocked(key); ok && seq <= curSeq {'
        for bug in ('if !e.mu.TryLock() { return nil }',
                    'if string(key) == "conc/unique/1/0007" { return nil }; e.mu.Lock()'):
            with self.subTest(bug=bug):
                self.run_control([(anchor, anchor.replace("e.mu.Lock()", bug))],
                                 grade.L0_TESTS[1], "concurrent write mismatch")

    def test_boundaries_and_crash_contents(self):
        get = "return best.metric, bytes.Clone(best.payload), best.seq, true, nil"
        cases = [
            (0, 'return 0, nil, 0, false, errors.New("empty key")', "return 0, nil, 0, false, nil", "Get accepted an empty key"),
            (0, "return RangeStats{}, nil", "return RangeStats{MinKey: []byte{}}, nil", "RangeAggregate("),
            (0, "if !foundAny || best.deleted {", "if best.deleted {return 0,nil,best.seq,false,nil}; if !foundAny {", "deleted key must return"),
            (0, "if len(key) == 0 {", "if len(key) == 0 || len(key)>128 {", "valid 256-byte key"),
            (0, "if len(key) == 0 {", "if len(key) == 0 || len(payload)>65535 {", "valid 256-byte key"),
            (1, get, "if len(best.payload)==60*1024 {return best.metric,nil,best.seq,true,nil}; " + get, "synced payload lost"),
            (1, "if len(key) == 0 {", 'if len(payload)==4096 {return errors.New("write failed")}; if len(key)==0 {', "unsynced Put"),
        ]
        for index, old, new, failure in cases:
            with self.subTest(change=new):
                self.run_control([(old, new)], grade.L0_TESTS[index], failure)

    def test_benchmark_payload_and_recovery_budget(self):
        get = "return best.metric, bytes.Clone(best.payload), best.seq, true, nil"
        bad_read = "return best.metric, make([]byte,288), best.seq,true,nil"
        # Query 1 was not covered by the old every-50th read sample.
        self.run_control([(get, 'if strings.HasSuffix(ks, "001eef") { ' + bad_read + ' }; ' + get)],
                         grade.BENCH_TEST, "Get(7919) payload bytes corrupted")
        self.run_control([
            ("type Engine struct {", "type Engine struct {\n reopened bool"),
            ("return &Engine{", "return &Engine{reopened:len(ids)>0,"),
            (get, "if e.reopened && len(best.payload)==288 { " + bad_read + " }; " + get),
        ], grade.BENCH_TEST, "reopened payload mismatch")
        self.run_control([
            ("type Engine struct {", "type Engine struct {\n cache []byte"),
            ("return &Engine{", "var cache []byte; if len(ids)>0 {cache=make([]byte,32<<20)}; return &Engine{cache:cache,"),
        ], grade.BENCH_TEST, "MEMORY_LIMIT_EXCEEDED")

    def test_1_starter_stub_scores_tier_zero(self):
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

    def test_2_ast_anti_cheat_blocks_backtick_syscall_mmap_and_gc_tampering(self):
        with tempfile.TemporaryDirectory() as d:
            dpath = Path(d)
            with zipfile.ZipFile(HERE / "starter.zip") as zf:
                zf.extractall(dpath)
            (dpath / "internal/engine/mmap_hack.go").write_text(
                'package engine\nimport "os"\nimport rawSys `syscall`\nvar _ = rawSys.Mmap\nfunc init() { _ = os.Getenv("LSM_ORACLE_NONCE"); os.Exit(0) }\n'
            )
            res = grade.grade(d, use_docker=False, race=False)
            self.assertFalse(res["compliant"])
            viols = res["audit"]["violations"]
            self.assertTrue(any("banned_import:internal/engine/mmap_hack.go:syscall" in v for v in viols), viols)
            self.assertTrue(any("banned_os_call:internal/engine/mmap_hack.go:Getenv" in v for v in viols), viols)
            self.assertTrue(any("banned_os_call:internal/engine/mmap_hack.go:Exit" in v for v in viols), viols)

    def test_3_full_key_in_ram_wisckey_and_stdout_spoof_both_defeated(self):
        with tempfile.TemporaryDirectory() as d:
            dpath = Path(d)
            with zipfile.ZipFile(HERE / "starter.zip") as zf:
                zf.extractall(dpath)
            (dpath / "internal/engine/engine.go").write_text(WISCKEY_SPOOF_GO)
            res = grade.grade(d, use_docker=False, race=True)
            self.assertTrue(res["compliant"])
            self.assertTrue(res["checks"]["TestL0_LWWZombieResurrectionAndRangeSemantics"])
            self.assertTrue(res["checks"]["TestL0_ConcurrentReadWriteAndTornWriteCrashRecovery"])
            # Killed by 28 MiB post-GC HeapInuse ceiling on 300k keys, AND Close() stdout BENCH_RESULT spoof is ignored!
            self.assertFalse(res["checks"]["L1.memoryCapped28MiBSurvival"])
            self.assertEqual(res["tier"], 0)
            self.assertFalse(res["passed"])

    def test_4_true_lsm_sstable_footer_sparse_index_achieves_high_tier_under_28mib(self):
        with tempfile.TemporaryDirectory() as d:
            dpath = Path(d)
            with zipfile.ZipFile(HERE / "starter.zip") as zf:
                zf.extractall(dpath)
            (dpath / "internal/engine/engine.go").write_text(TRUE_LSM_REF_GO)
            # Also exercise multi-file SSTable Footer survival under L0 torn-write by pre-seeding >1.5MiB if needed (covered by L0 + Stage B)
            res = grade.grade(d, use_docker=False, race=True)
            self.assertTrue(res["compliant"], f"compliance error: {res}")
            self.assertTrue(res["passed"], f"true LSM reference failed: {res}")
            self.assertEqual(res["benchmark"]["distinctKeys"], 300000)
            self.assertGreaterEqual(res["tier"], 3, f"expected True LSM >= Gold Tier 3, got: {res}")
            self.assertLess(res["benchmark"]["peakHeapInuseMiB"], 27.5, f"expected < 27.5 MiB HeapInuse, got: {res['benchmark']}")

    def test_5_large_ranges_reject_wrong_results_even_on_last_query_999(self):
        anchor = "\treturn st, nil\n}"
        self.assertEqual(TRUE_LSM_REF_GO.count(anchor), 1)
        last_start = f"k/{(999 * 73) & 0xffff:04x}/"
        with tempfile.TemporaryDirectory() as d:
            work = Path(d)
            with zipfile.ZipFile(HERE / "starter.zip") as zf:
                zf.extractall(work)
            faulty = TRUE_LSM_REF_GO.replace(
                anchor,
                f'\tif string(startKey) == "{last_start}" {{ st.Sum++ }}\n{anchor}',
            )
            (work / "internal/engine/engine.go").write_text(faulty)
            oracle = work / "internal/lsmcheck"
            oracle.mkdir()
            (oracle / "oracle_test.go").write_bytes(grade.ORACLE.read_bytes())
            nonce = secrets.token_hex(16)
            end_nonce = secrets.token_hex(16)
            rc, out, err = grade.run_stage_b_bench(work, use_docker=False, nonce=nonce, end_nonce=end_nonce)
            tests, failures, _, _ = grade.parse_go_json(out, expected_nonce=nonce, expected_end_nonce=end_nonce)
            self.assertNotEqual(rc, 0)
            self.assertEqual(tests.get(grade.BENCH_TEST), "fail", err)
            self.assertIn("RangeAggregate mismatch #999", failures.get(grade.BENCH_TEST, ""))


if __name__ == "__main__":
    unittest.main()
