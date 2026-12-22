package reader

import (
	"atelier/folio/internal/contract"
	"atelier/folio/internal/journal"
	"atelier/folio/internal/link"
	"atelier/folio/internal/shelf"
)

type Service struct {
	db    *journal.DB
	cache pages
}

func New(db *journal.DB) *Service { return &Service{db: db} }

func (s *Service) locate(req contract.Request) (journal.View, link.Position, error) {
	if req.Album == "" {
		return journal.View{}, link.Position{}, contract.ErrInput
	}
	v, ok := s.db.Read(req.Album)
	if !ok {
		return v, link.Position{}, contract.ErrMissing
	}
	point, err := link.Resolve(req, v)
	return v, point, err
}

func (s *Service) Browse(q contract.Request) (contract.Result, error) {
	if q.Limit < 1 || q.Limit > 50 {
		return contract.Result{}, contract.ErrLimit
	}
	v, p, err := s.locate(q)
	if err != nil {
		return contract.Result{}, err
	}
	k := key{album: q.Album, viewer: q.Viewer, version: p.Rev, from: p.Start, limit: q.Limit}
	if cached, ok := s.cache.get(k); ok {
		return cached, nil
	}
	plan := shelf.For(q, v, p)
	r := plan.Page(q)
	r.Count = plan.Count()
	s.cache.put(k, r)
	return r, nil
}

func (s *Service) Export(q contract.Request) (contract.Result, error) {
	v, p, err := s.locate(q)
	if err != nil {
		return contract.Result{}, err
	}
	return shelf.For(q, v, p).Download(), nil
}
