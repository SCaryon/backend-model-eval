package project

import "company.local/messaging/inbox/internal/model"

func fold(s *model.State, events []model.Event) {
	for _, e := range events {
		switch e.Kind {
		case "post":
			s.Posts[e.Post] = e
		case "read":
			s.Seen[e.Actor] = e.Seen
		}
		s.Upto = e.Pos
	}
}

func visible(s model.State, member string, direct bool) []model.Item {
	var out []model.Item
	for _, p := range s.Posts {
		if p.Actor == member || p.Pos <= s.Seen[member] {
			continue
		}
		out = append(out, model.Item{Event: p, Tagged: direct || p.Target == member})
	}
	return out
}
