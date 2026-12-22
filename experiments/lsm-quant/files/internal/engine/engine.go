package engine

import "errors"

var ErrNotImplemented = errors.New("engine: not implemented")

type RangeStats struct {
	Count  uint64
	Sum    int64
	MinKey []byte
	MaxKey []byte
}

type Engine struct {
	dir string
}

func Open(dir string) (*Engine, error) {
	if dir == "" {
		return nil, errors.New("engine: empty dir")
	}
	return &Engine{dir: dir}, nil
}

func (e *Engine) Put(key []byte, metric int64, payload []byte, seq uint64) error {
	if len(key) == 0 {
		return errors.New("engine: empty key")
	}
	return ErrNotImplemented
}

func (e *Engine) Delete(key []byte, seq uint64) error {
	if len(key) == 0 {
		return errors.New("engine: empty key")
	}
	return ErrNotImplemented
}

func (e *Engine) Get(key []byte) (metric int64, payload []byte, seq uint64, found bool, err error) {
	if len(key) == 0 {
		return 0, nil, 0, false, errors.New("engine: empty key")
	}
	return 0, nil, 0, false, ErrNotImplemented
}

func (e *Engine) RangeAggregate(startKey, endKey []byte) (RangeStats, error) {
	return RangeStats{}, ErrNotImplemented
}

func (e *Engine) Sync() error {
	return nil
}

func (e *Engine) Close() error {
	return nil
}
