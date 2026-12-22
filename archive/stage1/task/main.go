package main

// Fixed transport. Only this shim reads stdin and writes stdout. The platform
// and client run outside the container. Every request crosses a real loopback
// HTTP connection inside the network-isolated container.
import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"sync"
	"sync/atomic"
	"time"
)

type message struct {
	Kind     string            `json:"kind"`
	Seq      int64             `json:"seq"`
	Method   string            `json:"method,omitempty"`
	Path     string            `json:"path,omitempty"`
	Headers  map[string]string `json:"headers,omitempty"`
	Body     string            `json:"body,omitempty"`
	Rows     []Order           `json:"rows,omitempty"`
	Row      *Order            `json:"row,omitempty"`
	ID       string            `json:"id,omitempty"`
	Key      string            `json:"key,omitempty"`
	Cents    int               `json:"cents,omitempty"`
	Merchant string            `json:"merchant,omitempty"`
	Status   int               `json:"status,omitempty"`
	Error    string            `json:"error,omitempty"`
}

var writeLock sync.Mutex

func send(m message) {
	writeLock.Lock()
	defer writeLock.Unlock()
	if err := json.NewEncoder(os.Stdout).Encode(m); err != nil {
		panic(err)
	}
}

type transport struct {
	serial  atomic.Int64
	pending sync.Map
}

func (t *transport) invoke(ctx context.Context, m message) ([]Order, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	m.Seq = t.serial.Add(1)
	ch := make(chan message, 1)
	t.pending.Store(m.Seq, ch)
	defer t.pending.Delete(m.Seq)
	send(m)
	select {
	case r := <-ch:
		if r.Error != "" {
			return nil, fmt.Errorf("%w: %s", ErrUnavailable, r.Error)
		}
		return r.Rows, nil
	case <-ctx.Done():
		return nil, ctx.Err()
	}
}
func (t *transport) All(c context.Context) ([]Order, error) {
	return t.invoke(c, message{Kind: "all"})
}
func (t *transport) Put(c context.Context, v Order) error {
	_, err := t.invoke(c, message{Kind: "put", Row: &v})
	return err
}
func (t *transport) Debit(c context.Context, id, k string, n int) error {
	_, err := t.invoke(c, message{Kind: "debit", ID: id, Key: k, Cents: n})
	return err
}
func (t *transport) Notify(c context.Context, id, k, merchant string) error {
	_, err := t.invoke(c, message{Kind: "notify", ID: id, Key: k, Merchant: merchant})
	return err
}
func serve(ctx context.Context, t *transport) {
	server := httptest.NewServer(NewService(ctx, t))
	defer server.Close()
	client := server.Client()
	client.Timeout = 4 * time.Second
	client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	send(message{Kind: "ready"})
	for {
		select {
		case <-ctx.Done():
			return
		case m := <-inputs:
			go func() {
				result := message{Kind: "response", Seq: m.Seq}
				defer func() { send(result) }()
				req, err := http.NewRequestWithContext(ctx, m.Method, server.URL+m.Path, bytes.NewBufferString(m.Body))
				if err != nil {
					result.Error = "request"
					return
				}
				for k, v := range m.Headers {
					req.Header.Set(k, v)
				}
				resp, err := client.Do(req)
				if err != nil {
					result.Error = "http"
					return
				}
				defer resp.Body.Close()
				b, err := io.ReadAll(io.LimitReader(resp.Body, 65537))
				if err != nil || len(b) > 65536 {
					result.Error = "body"
					return
				}
				result.Status, result.Body = resp.StatusCode, string(b)
			}()
		}
	}
}

var inputs = make(chan message, 256)

func main() {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	t := new(transport)
	go serve(ctx, t)
	sc := bufio.NewScanner(os.Stdin)
	sc.Buffer(make([]byte, 8192), 16<<20)
	for sc.Scan() {
		var m message
		if json.Unmarshal(sc.Bytes(), &m) != nil {
			return
		}
		if m.Kind == "request" {
			inputs <- m
			continue
		}
		if dst, ok := t.pending.LoadAndDelete(m.Seq); ok {
			dst.(chan message) <- m
		}
	}
}
