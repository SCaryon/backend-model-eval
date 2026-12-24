package archive

import (
	"company.local/messaging/inbox/internal/model"
	"database/sql"
)

type Reader interface {
	Query(string, ...any) (*sql.Rows, error)
}

func Load(db Reader, room string, after int64, maxRows int) ([]model.Event, error) {
	rows, err := db.Query(`SELECT pos,kind,post,parent,actor,target,seen FROM deliveries
        WHERE room=$1 AND pos>$2 ORDER BY pos LIMIT NULLIF($3,0)`, room, after, maxRows)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []model.Event
	for rows.Next() {
		var e model.Event
		if err = rows.Scan(&e.Pos, &e.Kind, &e.Post, &e.Parent, &e.Actor, &e.Target, &e.Seen); err != nil {
			return nil, err
		}
		out = append(out, e)
	}
	return out, rows.Err()
}

func Members(db Reader, room string) (map[string]bool, error) {
	rows, err := db.Query("SELECT member,direct FROM watched WHERE room=$1", room)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	members := map[string]bool{}
	for rows.Next() {
		var id string
		var dm bool
		if err = rows.Scan(&id, &dm); err != nil {
			return nil, err
		}
		members[id] = dm
	}
	return members, rows.Err()
}
