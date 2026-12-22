package works

import (
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"studio/archive"
)

type query struct {
	Creator string
	Viewer  string
	Limit   int
	After   string
}

func parse(r *http.Request) (query, error) {
	v := r.URL.Query()
	q := query{Creator: v.Get("creator"), Viewer: r.Header.Get("X-Viewer"), After: v.Get("after"), Limit: 10}
	if q.Creator == "" {
		return q, errors.New("bad_creator")
	}
	if v.Has("limit") {
		n, err := strconv.Atoi(v.Get("limit"))
		if err != nil || n < 1 || n > 50 {
			return q, errors.New("bad_limit")
		}
		q.Limit = n
	}
	// Old mobile clients send attribution/tracing fields. Ignore unknowns.
	return q, nil
}

type Service struct {
	db    *archive.Store
	cache *pageCache
}

func New(db *archive.Store) *Service { return &Service{db: db, cache: newCache()} }

func fail(w http.ResponseWriter, err error) {
	w.WriteHeader(400)
	_ = json.NewEncoder(w).Encode(map[string]string{"error": err.Error()})
}

func (s *Service) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if r.Method != "GET" || r.URL.Path != "/v1/works" {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	q, err := parse(r)
	if err != nil {
		fail(w, err)
		return
	}
	now := s.db.Revision()
	p, err := resume(q, now)
	if err != nil {
		fail(w, err)
		return
	}
	key := cacheKey{q.Creator, q.Viewer, q.Limit, q.After, now}
	if data, ok := s.cache.get(key); ok {
		_, _ = w.Write(data)
		return
	}
	data, err := json.Marshal(s.list(q, p, now))
	if err != nil {
		http.Error(w, "encode", 500)
		return
	}
	s.cache.put(key, data)
	_, _ = w.Write(data)
}
