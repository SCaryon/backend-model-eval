package project

import (
	"company.local/messaging/inbox/internal/archive"
	"company.local/messaging/inbox/internal/model"
	"database/sql"
	"encoding/json"
)

// Repair is run by operations. Sync is called by the delivery consumer.
func Run(db *sql.DB, room string, repair bool, ready func() error) (int64, error) {
	s := model.Empty()
	if repair {
		events, err := archive.Load(db, room, 0)
		if err != nil {
			return 0, err
		}
		fold(&s, events)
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
	var raw []byte
	var upto int64
	err = tx.QueryRow("SELECT upto,state FROM offsets WHERE room=$1 FOR UPDATE", room).Scan(&upto, &raw)
	if err != nil {
		return 0, err
	}
	if !repair {
		if len(raw) > 0 {
			if err = json.Unmarshal(raw, &s); err != nil {
				return 0, err
			}
		}
		events, err := archive.Load(tx, room, upto)
		if err != nil {
			return 0, err
		}
		fold(&s, events)
	}
	if err = publish(tx, room, s); err != nil {
		return 0, err
	}
	return s.Upto, tx.Commit()
}
