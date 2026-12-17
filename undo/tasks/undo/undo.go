package desk

import "atelier/desk/internal/contract"

type UndoRequest = contract.UndoRequest

func (d *Desk) PostReversible(b Batch) (Receipt, error) { return d.store.PostReversible(b) }
func (d *Desk) Undo(u UndoRequest) (Receipt, error)     { return d.store.Undo(u) }
