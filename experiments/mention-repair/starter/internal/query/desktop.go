package query

import (
	"company.local/messaging/inbox/internal/model"
	"database/sql"
)

func Page(db *sql.DB, room, member string, after int64, limit int) ([]model.Card, error) {
	rows, err := db.Query(`SELECT post,pos,parent,tagged FROM inbox
        WHERE room=$1 AND member=$2 AND pos>$3 ORDER BY pos LIMIT $4`, room, member, after, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []model.Card{}
	for rows.Next() {
		var card model.Card
		if err = rows.Scan(&card.ID, &card.Pos, &card.Root, &card.Mention); err != nil {
			return nil, err
		}
		out = append(out, card)
	}
	return out, rows.Err()
}

func Sidebar(db *sql.DB, member string) ([]model.Summary, error) {
	rows, err := db.Query(`SELECT w.room, count(i.pos), count(i.pos) FILTER(WHERE i.tagged),
        count(i.pos) FILTER(WHERE i.parent=''), count(i.pos) FILTER(WHERE i.tagged AND i.parent='')
        FROM watched w LEFT JOIN inbox i ON w.member=i.member AND w.room=i.room
        WHERE w.member=$1 GROUP BY w.room ORDER BY w.room`, member)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []model.Summary{}
	for rows.Next() {
		var s model.Summary
		if err = rows.Scan(&s.Room, &s.Count, &s.Mentions, &s.Roots, &s.RootMentions); err != nil {
			return nil, err
		}
		out = append(out, s)
	}
	return out, rows.Err()
}
