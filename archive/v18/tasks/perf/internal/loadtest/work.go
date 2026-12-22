// Package loadtest drives a local exhibition export. It never calls a service.
// The workload is public. Expected rows are reconstructed by an independent host.
package loadtest

import (
	"atelier/desk"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"hash"
	"runtime"
	"strconv"
	"sync"
	"syscall"
	"time"
)

type Lane struct {
	View      desk.View
	Base, End uint64
	Count     int
	Digest    string
	Error     string
	Micros    []int64
}
type Stats struct {
	Lanes                            []Lane
	WriteMicros, ReadMicros, PeakKiB int64
	Status                           desk.Info
	Error                            string
}

func consume(h hash.Hash, page desk.Page) {
	for _, x := range page.Rows {
		c := x.Card
		fmt.Fprintf(h, "%d,%d,%t,%s,%d,%s,%d,%s,%d", x.At.Rev, x.At.Pos, x.Erase, c.Key, c.Gen, c.Album, c.Rank, c.Title, len(c.Labels))
		for _, s := range c.Labels {
			fmt.Fprint(h, ",", s)
		}
		fmt.Fprintln(h)
	}
}

func page(d *desk.Desk, q desk.Query, l *Lane) (desk.Page, bool) {
	start := time.Now()
	p, err := d.Pull(q)
	l.Micros = append(l.Micros, time.Since(start).Microseconds())
	if err != nil || p.View != q.View || p.End != l.End || p.Base != q.Base || p.Start != q.Cursor || len(p.Rows) > q.Limit || p.Remaining < 0 || (p.Remaining > 0) != (p.Next != "") || p.Next != "" && len(p.Rows) != q.Limit {
		l.Error = fmt.Sprintf("invalid page %d %v", len(l.Micros), err)
		return p, false
	}
	return p, true
}

// Size is the number of original works, a multiple of 200. One in four
// receives another edit after the first page of the display is collected.
func Measure(seed, size int) Stats {
	const room = "hall"
	var stat Stats
	d := desk.New()
	masks := []string{"paper", "wall", "glass", "light"}
	albums := []string{"a", "b", "c", "d", "e", "f", "g", "h"}
	write := func(begin, end int) bool {
		begun := time.Now()
		for off := begin; off < end; off += 50 {
			b := desk.Batch{Room: room, Device: "curator", Ticket: strconv.Itoa(off/50 + 1), Edits: make([]desk.Edit, 50)}
			for j := range b.Edits {
				i := off + j
				id := i
				gen := uint64(1)
				if i >= size {
					id = ((i-size)*3 + seed) % size
					gen = 2
				}
				key := "w" + strconv.Itoa(id+seed*size)
				c := desk.Card{Key: key, Gen: gen, Album: albums[(i/5+seed)%8], Title: "print" + strconv.Itoa(i+seed), Rank: i%329 - 100, Labels: []string{masks[(i/17+seed)%4]}}
				del := gen == 2 && (i+seed)%7 == 0
				if del {
					c = desk.Card{Key: key, Gen: gen}
				}
				b.Edits[j] = desk.Edit{Card: c, Erase: del}
			}
			r, err := d.Post(b)
			if err != nil || r.Rev != uint64(off/50+1) {
				stat.Error = fmt.Sprintf("write %d %v", off, err)
				return false
			}
		}
		stat.WriteMicros += time.Since(begun).Microseconds()
		return true
	}
	if !write(0, size) {
		return stat
	}
	before, after := uint64(size/50), uint64(size/40)
	stat.Lanes = make([]Lane, 32)
	for i := range stat.Lanes {
		l := &stat.Lanes[i]
		l.View.Room = room
		l.End = after
		switch i {
		case 0:
			l.End = before
		case 1:
		case 2:
			l.Base = before
		default:
			l.View.Album = albums[(seed+i)%8]
			l.View.Label = masks[(i/8+seed)%4]
			if i%2 == 1 {
				l.Base = before
			}
		}
	}
	first := &stat.Lanes[0]
	start := time.Now()
	pinned, ok := page(d, desk.Query{View: first.View, Limit: 53}, first)
	stat.ReadMicros = time.Since(start).Microseconds()
	if !ok || pinned.Next == "" {
		stat.Error = "first page"
		return stat
	}
	if !write(size, size*5/4) {
		return stat
	}
	stat.Status, _ = d.Status(room)
	var done sync.WaitGroup
	start = time.Now()
	startAll := make(chan struct{})
	for i := range stat.Lanes {
		done.Add(1)
		go func() {
			defer done.Done()
			<-startAll
			l := &stat.Lanes[i]
			h := sha256.New()
			q := desk.Query{View: l.View, Base: l.Base}
			total := -1
			for j := 0; j <= size/40+1; j++ {
				q.Limit = 64 + (j*7+i+seed)%37
				p, ok := pinned, true
				if i != 0 || j != 0 {
					p, ok = page(d, q, l)
				}
				if !ok {
					return
				}
				if total < 0 {
					total = len(p.Rows) + p.Remaining
				}
				l.Count += len(p.Rows)
				if l.Count+p.Remaining != total || total > size {
					l.Error = "remaining"
					return
				}
				consume(h, p)
				if p.Next == "" {
					l.Digest = hex.EncodeToString(h.Sum(nil))
					return
				}
				q.Cursor = p.Next
			}
			l.Error = "page count"
		}()
	}
	close(startAll)
	done.Wait()
	stat.ReadMicros += time.Since(start).Microseconds()
	var usage syscall.Rusage
	if syscall.Getrusage(syscall.RUSAGE_SELF, &usage) != nil {
		stat.Error = "usage"
	}
	stat.PeakKiB = usage.Maxrss
	if runtime.GOOS == "darwin" {
		stat.PeakKiB /= 1024
	}
	return stat
}
