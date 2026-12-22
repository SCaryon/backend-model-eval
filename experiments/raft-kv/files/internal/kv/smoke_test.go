package kv_test

import (
	"context"
	"testing"
	"time"

	"raftkv.eval/internal/cluster"
	"raftkv.eval/internal/kv"
)

func TestSmokeCompileAndTypes(t *testing.T) {
	net := cluster.NewNetwork(3, 1)
	persisters := make([]*cluster.Persister, 3)
	servers := make([]*kv.Server, 3)
	for i := 0; i < 3; i++ {
		persisters[i] = cluster.NewPersister()
		servers[i] = kv.NewServer(i, 3, net.AttachNode(i), persisters[i], 4096)
		net.AttachKV(i, servers[i].HandleClient)
	}
	defer func() {
		for _, s := range servers {
			s.Kill()
		}
	}()
	cli := kv.NewClient(3, net.CallKV)
	ctx, cancel := context.WithTimeout(context.Background(), 50*time.Millisecond)
	defer cancel()
	_, _ = cli.Get(ctx, "hello")
}
