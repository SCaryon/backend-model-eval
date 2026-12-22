package works

import (
	"encoding/base64"
	"encoding/json"
	"errors"
	"studio/archive"
)

// Older clients may keep a token through a server rollout. There is no
// cursor registry. All information required to resume lives on the wire.
type position struct {
	Version  int         `json:"v"`
	Creator  string      `json:"c"`
	Viewer   string      `json:"u"`
	Snapshot uint64      `json:"r"`
	Last     archive.Key `json:"k"`
}

var errCursor = errors.New("bad_cursor")

func encode(p position) string {
	raw, _ := json.Marshal(p)
	return base64.RawURLEncoding.EncodeToString(raw)
}

func resume(q query, now uint64) (position, error) {
	if q.After == "" {
		return position{Version: 1, Creator: q.Creator, Viewer: q.Viewer, Snapshot: now}, nil
	}
	var p position
	b, err := base64.RawURLEncoding.DecodeString(q.After)
	if err != nil || json.Unmarshal(b, &p) != nil || p.Version != 1 || p.Creator != q.Creator || p.Viewer != q.Viewer || p.Snapshot == 0 || p.Snapshot > now || p.Last.ID == "" {
		return position{}, errCursor
	}
	return p, nil
}
