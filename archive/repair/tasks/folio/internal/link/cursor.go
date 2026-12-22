// Package link owns two on-disk bookmark formats.
package link

import (
	"atelier/folio/internal/contract"
	"atelier/folio/internal/journal"
	"encoding/base64"
	"encoding/json"
	"strconv"
	"strings"
)

type legacy struct {
	Album, Viewer string
	Rev, Skip     int
}
type anchor struct {
	Source   string `json:"s"`
	Account  string `json:"a"`
	Revision int    `json:"r"`
	Key      string `json:"k"`
	Rank     int    `json:"p"`
}

type Position struct{ Rev, Start int }

func encode(prefix string, v any) string {
	raw, _ := json.Marshal(v)
	return prefix + base64.RawURLEncoding.EncodeToString(raw)
}
func Legacy(album, viewer string, rev, skip int) string {
	return encode("a.", legacy{album, viewer, rev, skip})
}
func Next(q contract.Request, rev int, w contract.Item) string {
	return encode("b.", anchor{q.Album, q.Viewer, rev, w.ID, w.Rank})
}

func Resolve(q contract.Request, v journal.View) (Position, error) {
	if q.After == "" {
		return Position{Rev: v.Head()}, nil
	}
	kind, payload, ok := strings.Cut(q.After, ".")
	if !ok {
		return Position{}, contract.ErrLink
	}
	raw, err := base64.RawURLEncoding.DecodeString(payload)
	if err != nil {
		return Position{}, contract.ErrLink
	}
	switch kind {
	case "a":
		var x legacy
		if json.Unmarshal(raw, &x) != nil || x.Album != q.Album || x.Viewer != q.Viewer {
			return Position{}, contract.ErrLink
		}
		edition, ok := v.At(x.Rev)
		if !ok || x.Skip < 0 || x.Skip > edition.Len() {
			return Position{}, contract.ErrLink
		}
		return Position{x.Rev, x.Skip}, nil
	case "b":
		var x anchor
		if json.Unmarshal(raw, &x) != nil || x.Source != q.Album || x.Account != q.Viewer {
			return Position{}, contract.ErrLink
		}
		edition, ok := v.At(x.Revision)
		if !ok {
			return Position{}, contract.ErrLink
		}
		row, found := edition.Get(x.Key)
		if !found || x.Rank != row.Rank {
			return Position{}, contract.ErrLink
		}
		idx, _ := edition.Position(x.Key)
		return Position{x.Revision, idx + 1}, nil
	default:
		return Position{}, contract.ErrLink
	}
}

// Describe is used by the support tool.
func (p Position) Describe() string {
	return "revision " + strconv.Itoa(p.Rev) + ", offset " + strconv.Itoa(p.Start)
}
