package project

import (
	"company.local/messaging/inbox/internal/model"
	"slices"
	"strings"
)

type Projection struct {
	model.State
	Removed map[string]bool
}

func fold(s *Projection, events []model.Event) {
	for _, e := range events {
		if e.Pos != s.Upto+1 {
			break
		}
		switch e.Kind {
		case "post":
			if !s.Removed[e.Post] && !s.Removed[e.Parent] {
				s.Posts[e.Post] = e
			}
		case "read":
			s.Seen[e.Actor] = max(s.Seen[e.Actor], e.Seen)
		case "delete":
			s.Removed[e.Post] = true
			delete(s.Posts, e.Post)
			for id, p := range s.Posts {
				if p.Parent == e.Post {
					delete(s.Posts, id)
				}
			}
		}
		s.Upto = e.Pos
	}
}

func mentions(p model.Event, member string, direct bool) bool {
	return direct || slices.Contains(strings.Split(p.Target, ","), member)
}

func visible(s model.State, member string, direct bool) []model.Item {
	var out []model.Item
	for _, p := range s.Posts {
		if p.Actor == member || p.Pos <= s.Seen[member] {
			continue
		}
		out = append(out, model.Item{Event: p, Tagged: mentions(p, member, direct)})
	}
	return out
}
