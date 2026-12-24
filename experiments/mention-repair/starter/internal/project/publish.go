package project

import (
	"company.local/messaging/inbox/internal/archive"
	"company.local/messaging/inbox/internal/legacy"
	"company.local/messaging/inbox/internal/model"
	"database/sql"
	"encoding/json"
)

func publish(tx *sql.Tx, room string, s model.State) error {
	members, err := archive.Members(tx, room)
	if err != nil {
		return err
	}
	if _, err = tx.Exec("DELETE FROM inbox WHERE room=$1", room); err != nil {
		return err
	}
	for member, direct := range members {
		summary := model.Summary{Room: room}
		for _, item := range visible(s, member, direct) {
			_, err = tx.Exec("INSERT INTO inbox(room,member,pos,post,parent,tagged) VALUES($1,$2,$3,$4,$5,$6)",
				room, member, item.Pos, item.Post, item.Parent, item.Tagged)
			if err != nil {
				return err
			}
			summary.Count++
			if item.Tagged {
				summary.Mentions++
			}
			if item.Parent == "" {
				summary.Roots++
				if item.Tagged {
					summary.RootMentions++
				}
			}
		}
		if err = legacy.Publish(tx, member, summary); err != nil {
			return err
		}
	}
	raw, err := json.Marshal(s)
	if err != nil {
		return err
	}
	_, err = tx.Exec("UPDATE offsets SET upto=$2,state=$3 WHERE room=$1", room, s.Upto, string(raw))
	return err
}
