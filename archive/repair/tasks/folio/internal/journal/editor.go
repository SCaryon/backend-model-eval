package journal

import "atelier/folio/internal/contract"

func validScope(s contract.Scope) bool {
	switch s {
	case contract.Everyone, contract.Circle, contract.Owner, contract.Removed:
		return true
	}
	return false
}

func valid(b contract.Batch) bool {
	if b.Scope != "" && !validScope(b.Scope) {
		return false
	}
	ids := map[string]bool{}
	for _, w := range b.Items {
		if w.ID == "" || !validScope(w.Scope) || ids[w.ID] {
			return false
		}
		ids[w.ID] = true
	}
	users := map[string]bool{}
	for _, m := range b.Memberships {
		if m.User == "" || users[m.User] {
			return false
		}
		users[m.User] = true
	}
	return true
}

func build(prev *Edition, b contract.Batch) *Edition {
	e := &Edition{
		scope: contract.Everyone,
		items: make(map[string]contract.Item),
		seats: make(map[string]bool),
	}
	if prev != nil {
		e.scope = prev.scope
		for k, v := range prev.items {
			e.items[k] = v
		}
		for k, v := range prev.seats {
			e.seats[k] = v
		}
	}
	if b.Scope != "" {
		e.scope = b.Scope
	}
	for _, w := range b.Items {
		e.items[w.ID] = w
	}
	for _, m := range b.Memberships {
		if m.Joined {
			e.seats[m.User] = true
		} else {
			delete(e.seats, m.User)
		}
	}
	e.index()
	return e
}
