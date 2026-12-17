package library

import "atelier/desk/internal/contract"

func (s *Store) PostReversible(b contract.Batch) (contract.Receipt, error) {
	return s.Post(b)
}

func (s *Store) Undo(u contract.UndoRequest) (contract.Receipt, error) {
	return contract.Receipt{}, contract.ErrGap
}
