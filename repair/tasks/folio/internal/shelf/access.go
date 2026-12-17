// Package shelf projects the archive to the currently signed-in reader.
package shelf

import (
	"atelier/folio/internal/contract"
	"atelier/folio/internal/journal"
)

type Identity struct {
	Album   string
	Account string
}

func (i Identity) allows(s contract.Scope, member bool) bool {
	switch s {
	case contract.Everyone:
		return true
	case contract.Circle:
		return member || i.Account == i.Album
	case contract.Owner:
		return i.Account == i.Album
	default:
		return false
	}
}

func (i Identity) permitted(e *journal.Edition, id string) bool {
	w, exists := e.Get(id)
	if !exists {
		return false
	}
	member := e.Member(i.Account)
	return i.allows(e.Scope(), member) && i.allows(w.Scope, member)
}
