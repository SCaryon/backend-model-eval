package project

import (
	"company.local/messaging/inbox/internal/archive"
	"company.local/messaging/inbox/internal/model"
	"database/sql"
	"encoding/json"
)

func Run(db *sql.DB, room string, repair bool, ready func() error) (int64, error) {
	snapshot := Projection{State: model.Empty(), Removed: map[string]bool{}}
	if repair {
		events, err := archive.Load(db, room, 0, 0)
		if err != nil {
			return 0, err
		}
		fold(&snapshot, events)
		if err = ready(); err != nil {
			return 0, err
		}
	}

	tx, err := db.Begin()
	if err != nil {
		return 0, err
	}
	defer tx.Rollback()
	if _, err = tx.Exec("INSERT INTO offsets(room) VALUES($1) ON CONFLICT DO NOTHING", room); err != nil {
		return 0, err
	}
	var upto int64
	var raw []byte
	if err = tx.QueryRow("SELECT upto,state FROM offsets WHERE room=$1 FOR UPDATE", room).Scan(&upto, &raw); err != nil {
		return 0, err
	}
	members, err := archive.Members(tx, room)
	if err != nil {
		return 0, err
	}
	if repair {
		if err = replace(tx, room, members, snapshot.State); err != nil {
			return 0, err
		}
		upto = snapshot.Upto
	} else if len(raw) > 0 {
		if err = json.Unmarshal(raw, &snapshot); err != nil {
			return 0, err
		}
	}
	snapshot.Posts = nil
	initial := upto
	// The queue is immutable. Once serialized with other publishers the tail
	// includes anything a competing job committed after our initial read.
	const batchSize = 64
tail:
	for {
		events, err := archive.Load(tx, room, upto, batchSize)
		if err != nil {
			return 0, err
		}
		for _, e := range events {
			if e.Pos != upto+1 {
				break tail
			}
			if err = apply(tx, room, members, e, &snapshot); err != nil {
				return 0, err
			}
			upto = e.Pos
		}
		if len(events) < batchSize {
			break
		}
	}
	if err = mirror(tx, room, members); err != nil {
		return 0, err
	}
	if initial != upto || repair {
		snapshot.Upto = upto
		data, err := json.Marshal(&snapshot)
		if err != nil {
			return 0, err
		}
		if _, err = tx.Exec("UPDATE offsets SET upto=$2,state=$3 WHERE room=$1", room, upto, string(data)); err != nil {
			return 0, err
		}
	}
	return upto, tx.Commit()
}
