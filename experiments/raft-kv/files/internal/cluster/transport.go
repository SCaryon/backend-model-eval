package cluster

import (
	"context"
	"errors"
	"math/rand/v2"
	"sync"
	"sync/atomic"
	"time"
)

var (
	ErrTimeout     = errors.New("cluster: rpc timeout or dropped")
	ErrEndpointOff = errors.New("cluster: endpoint closed")
)

// Persister stores durable Raft metadata/log tail and the latest state-machine snapshot in memory
// across simulated node crashes and restarts.
type Persister struct {
	mu        sync.RWMutex
	raftState []byte
	snapshot  []byte
}

func NewPersister() *Persister { return &Persister{} }

func (p *Persister) Save(raftState []byte, snapshot []byte) {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.raftState = append([]byte(nil), raftState...)
	if snapshot != nil {
		p.snapshot = append([]byte(nil), snapshot...)
	}
}

func (p *Persister) SaveRaftState(raftState []byte) {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.raftState = append([]byte(nil), raftState...)
}

func (p *Persister) ReadRaftState() []byte {
	p.mu.RLock()
	defer p.mu.RUnlock()
	return append([]byte(nil), p.raftState...)
}

func (p *Persister) ReadSnapshot() []byte {
	p.mu.RLock()
	defer p.mu.RUnlock()
	return append([]byte(nil), p.snapshot...)
}

func (p *Persister) RaftStateSize() int {
	p.mu.RLock()
	defer p.mu.RUnlock()
	return len(p.raftState)
}

func (p *Persister) SnapshotSize() int {
	p.mu.RLock()
	defer p.mu.RUnlock()
	return len(p.snapshot)
}

func (p *Persister) Clone() *Persister {
	p.mu.RLock()
	defer p.mu.RUnlock()
	return &Persister{
		raftState: append([]byte(nil), p.raftState...),
		snapshot:  append([]byte(nil), p.snapshot...),
	}
}

type HandlerFunc func(from int, method string, req []byte) []byte

// Network simulates an unreliable, partitionable RPC fabric between N peer nodes,
// plus external KV client transport to each node.
type Network struct {
	mu        sync.RWMutex
	peers     int
	reliable  bool
	dropRate  float64
	maxJitter time.Duration
	links     map[[2]int]bool
	endpoints map[int]*Endpoint
	kvHandler map[int]func(op string, req []byte) ([]byte, error)
	rpcCount  atomic.Int64
	rng       *rand.Rand
	rngMu     sync.Mutex
}

func NewNetwork(peers int, seed uint64) *Network {
	n := &Network{
		peers:     peers,
		reliable:  true,
		links:     make(map[[2]int]bool, peers*peers),
		endpoints: make(map[int]*Endpoint, peers),
		kvHandler: make(map[int]func(op string, req []byte) ([]byte, error), peers),
		rng:       rand.New(rand.NewPCG(seed, seed^0x9e3779b97f4a7c15)),
	}
	for i := 0; i < peers; i++ {
		for j := 0; j < peers; j++ {
			n.links[[2]int{i, j}] = true
		}
	}
	return n
}

func (n *Network) SetReliable(reliable bool, dropRate float64, maxJitter time.Duration) {
	n.mu.Lock()
	defer n.mu.Unlock()
	n.reliable = reliable
	n.dropRate = dropRate
	n.maxJitter = maxJitter
}

// SetLink enables or disables directed traffic from -> to (supports asymmetric partitions).
func (n *Network) SetLink(from, to int, up bool) {
	n.mu.Lock()
	defer n.mu.Unlock()
	n.links[[2]int{from, to}] = up
}

// Partition splits nodes into disjoint cliques; cross-group links are severed in both directions.
func (n *Network) Partition(groups ...[]int) {
	n.mu.Lock()
	defer n.mu.Unlock()
	for i := 0; i < n.peers; i++ {
		for j := 0; j < n.peers; j++ {
			n.links[[2]int{i, j}] = (i == j)
		}
	}
	for _, g := range groups {
		for _, a := range g {
			for _, b := range g {
				n.links[[2]int{a, b}] = true
			}
		}
	}
}

func (n *Network) Heal() {
	n.mu.Lock()
	defer n.mu.Unlock()
	for i := 0; i < n.peers; i++ {
		for j := 0; j < n.peers; j++ {
			n.links[[2]int{i, j}] = true
		}
	}
}

func (n *Network) RPCCount() int64 { return n.rpcCount.Load() }

func (n *Network) AttachNode(id int) *Endpoint {
	n.mu.Lock()
	defer n.mu.Unlock()
	if prev, ok := n.endpoints[id]; ok {
		prev.Close()
	}
	ep := &Endpoint{net: n, id: id}
	n.endpoints[id] = ep
	return ep
}

func (n *Network) AttachKV(id int, fn func(op string, req []byte) ([]byte, error)) {
	n.mu.Lock()
	defer n.mu.Unlock()
	n.kvHandler[id] = fn
}

func (n *Network) DetachNode(id int) {
	n.mu.Lock()
	ep := n.endpoints[id]
	delete(n.endpoints, id)
	delete(n.kvHandler, id)
	n.mu.Unlock()
	if ep != nil {
		ep.Close()
	}
}

func (n *Network) CallKV(ctx context.Context, server int, op string, req []byte) ([]byte, error) {
	n.mu.RLock()
	fn := n.kvHandler[server]
	reliable := n.reliable
	drop := n.dropRate
	jitter := n.maxJitter
	n.mu.RUnlock()
	if fn == nil {
		return nil, ErrEndpointOff
	}
	if !reliable && n.randFloat() < drop*0.5 {
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		case <-time.After(n.randDuration(jitter + 15*time.Millisecond)):
			return nil, ErrTimeout
		}
	}
	reqCopy := append([]byte(nil), req...)
	type res struct {
		b   []byte
		err error
	}
	ch := make(chan res, 1)
	go func() {
		b, e := fn(op, reqCopy)
		ch <- res{append([]byte(nil), b...), e}
	}()
	select {
	case <-ctx.Done():
		return nil, ctx.Err()
	case out := <-ch:
		if !reliable && n.randFloat() < drop*0.5 {
			return nil, ErrTimeout
		}
		return out.b, out.err
	}
}

func (n *Network) randFloat() float64 {
	n.rngMu.Lock()
	defer n.rngMu.Unlock()
	return n.rng.Float64()
}

func (n *Network) randDuration(maxD time.Duration) time.Duration {
	if maxD <= 0 {
		return 0
	}
	n.rngMu.Lock()
	defer n.rngMu.Unlock()
	return time.Duration(n.rng.Int64N(int64(maxD) + 1))
}

type Endpoint struct {
	net     *Network
	id      int
	mu      sync.RWMutex
	handler HandlerFunc
	closed  atomic.Bool
}

func (e *Endpoint) Register(h HandlerFunc) {
	e.mu.Lock()
	defer e.mu.Unlock()
	e.handler = h
}

func (e *Endpoint) Close() { e.closed.Store(true) }

func (e *Endpoint) Call(ctx context.Context, to int, method string, req []byte) ([]byte, error) {
	if e.closed.Load() {
		return nil, ErrEndpointOff
	}
	e.net.rpcCount.Add(1)

	e.net.mu.RLock()
	up := e.net.links[[2]int{e.id, to}]
	upBack := e.net.links[[2]int{to, e.id}]
	dst := e.net.endpoints[to]
	reliable := e.net.reliable
	drop := e.net.dropRate
	jitter := e.net.maxJitter
	e.net.mu.RUnlock()

	if !up || dst == nil || dst.closed.Load() {
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		case <-time.After(45 * time.Millisecond):
			return nil, ErrTimeout
		}
	}
	if !reliable {
		if d := e.net.randDuration(jitter); d > 0 {
			select {
			case <-ctx.Done():
				return nil, ctx.Err()
			case <-time.After(d):
			}
		}
		if e.net.randFloat() < drop {
			select {
			case <-ctx.Done():
				return nil, ctx.Err()
			case <-time.After(35 * time.Millisecond):
				return nil, ErrTimeout
			}
		}
	}

	dst.mu.RLock()
	h := dst.handler
	dst.mu.RUnlock()
	if h == nil || dst.closed.Load() {
		return nil, ErrEndpointOff
	}

	reqCopy := append([]byte(nil), req...)
	respCh := make(chan []byte, 1)
	go func() {
		out := h(e.id, method, reqCopy)
		respCh <- append([]byte(nil), out...)
	}()

	select {
	case <-ctx.Done():
		return nil, ctx.Err()
	case resp := <-respCh:
		e.net.mu.RLock()
		stillBack := e.net.links[[2]int{to, e.id}]
		e.net.mu.RUnlock()
		if !upBack || !stillBack || e.closed.Load() || (!reliable && e.net.randFloat() < drop) {
			select {
			case <-ctx.Done():
				return nil, ctx.Err()
			case <-time.After(35 * time.Millisecond):
				return nil, ErrTimeout
			}
		}
		if !reliable {
			if d := e.net.randDuration(jitter); d > 0 {
				select {
				case <-ctx.Done():
					return nil, ctx.Err()
				case <-time.After(d):
				}
			}
		}
		return resp, nil
	}
}
