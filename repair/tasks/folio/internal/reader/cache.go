package reader

import (
	"atelier/folio/internal/contract"
	"slices"
	"sync"
)

type key struct {
	album, viewer        string
	version, from, limit int
}
type pages struct {
	mu    sync.Mutex
	queue []key
	byKey map[key]contract.Result
}

func copyOf(in contract.Result) contract.Result {
	in.Items = slices.Clone(in.Items)
	return in
}

func (c *pages) get(k key) (contract.Result, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	entry, ok := c.byKey[k]
	return copyOf(entry), ok
}
func (c *pages) put(k key, value contract.Result) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.byKey == nil {
		c.byKey = make(map[key]contract.Result)
	}
	if _, ok := c.byKey[k]; !ok {
		if len(c.queue) == 64 {
			delete(c.byKey, c.queue[0])
			c.queue = c.queue[1:]
		}
		c.queue = append(c.queue, k)
	}
	c.byKey[k] = copyOf(value)
}
