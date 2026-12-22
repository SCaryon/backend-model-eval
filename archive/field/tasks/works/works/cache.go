package works

import "sync"

type cacheKey struct {
	creator, viewer string
	size            int
	after           string
	rev             uint64
}

// Small bounded response cache. A fresh revision naturally invalidates
// responses, including those requested with an older page token.
type pageCache struct {
	mu     sync.Mutex
	values map[cacheKey][]byte
	order  []cacheKey
}

func newCache() *pageCache { return &pageCache{values: make(map[cacheKey][]byte)} }

func (c *pageCache) get(k cacheKey) ([]byte, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	data, ok := c.values[k]
	return data, ok
}

func (c *pageCache) put(k cacheKey, data []byte) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if _, ok := c.values[k]; ok {
		return
	}
	if len(c.order) == 64 {
		delete(c.values, c.order[0])
		c.order = c.order[1:]
	}
	c.order = append(c.order, k)
	c.values[k] = data
}
