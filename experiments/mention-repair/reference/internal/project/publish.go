package project

import (
	"company.local/messaging/inbox/internal/legacy"
	"company.local/messaging/inbox/internal/model"
	"database/sql"
	"github.com/lib/pq"
)

// COPY is confined to the offline snapshot. Incremental work touches only changed messages.
func replace(tx *sql.Tx, room string, members map[string]bool, s model.State) error {
	if _, err := tx.Exec("DELETE FROM inbox WHERE room=$1", room); err != nil {
		return err
	}
	batch, err := tx.Prepare(pq.CopyIn("inbox", "room", "member", "pos", "post", "parent", "tagged"))
	if err != nil {
		return err
	}
	defer batch.Close()
	for member, direct := range members {
		for _, item := range visible(s, member, direct) {
			if _, err = batch.Exec(room, member, item.Pos, item.Post, item.Parent, item.Tagged); err != nil {
				return err
			}
		}
	}
	if _, err = batch.Exec(); err != nil {
		return err
	}
	return batch.Close()
}

func apply(tx *sql.Tx, room string, members map[string]bool, e model.Event, s *Projection) error {
	switch e.Kind {
	case "post":
		if s.Removed[e.Post] || s.Removed[e.Parent] {
			return nil
		}
		for member, direct := range members {
			if member == e.Actor || e.Pos <= s.Seen[member] {
				continue
			}
			_, err := tx.Exec("INSERT INTO inbox(room,member,pos,post,parent,tagged) VALUES($1,$2,$3,$4,$5,$6)",
				room, member, e.Pos, e.Post, e.Parent, mentions(e, member, direct))
			if err != nil {
				return err
			}
		}
	case "delete":
		s.Removed[e.Post] = true
		_, err := tx.Exec("DELETE FROM inbox WHERE room=$1 AND (post=$2 OR parent=$2)", room, e.Post)
		return err
	case "read":
		s.Seen[e.Actor] = max(s.Seen[e.Actor], e.Seen)
		_, err := tx.Exec("DELETE FROM inbox WHERE room=$1 AND member=$2 AND pos<=$3", room, e.Actor, e.Seen)
		return err
	}
	return nil
}

func mirror(tx *sql.Tx, room string, members map[string]bool) error {
	for member := range members {
		s := model.Summary{Room: room}
		err := tx.QueryRow(`SELECT count(*),count(*) FILTER(WHERE tagged),
            count(*) FILTER(WHERE parent=''),count(*) FILTER(WHERE parent='' AND tagged)
            FROM inbox WHERE room=$1 AND member=$2`, room, member).Scan(&s.Count, &s.Mentions, &s.Roots, &s.RootMentions)
		if err != nil {
			return err
		}
		if err = legacy.Publish(tx, member, s); err != nil {
			return err
		}
	}
	return nil
}
