package legacy

import (
	"company.local/messaging/inbox/internal/model"
	"database/sql"
	"fmt"
)

// The mobile app uses the existing channel unread endpoint, even during upgrades.
func Publish(tx *sql.Tx, member string, s model.Summary) error {
	res, err := tx.Exec(`UPDATE channelmembers m SET
        msgcount=greatest(m.msgcount,c.totalmsgcount-$3), mentioncount=$4,
        msgcountroot=greatest(m.msgcountroot,c.totalmsgcountroot-$5), mentioncountroot=$6
        FROM channels c WHERE c.id=$1 AND m.channelid=c.id AND m.userid=$2`,
		s.Room, member, s.Count, s.Mentions, s.Roots, s.RootMentions)
	if err != nil {
		return err
	}
	n, err := res.RowsAffected()
	if err == nil && n != 1 {
		return fmt.Errorf("member unavailable")
	}
	return err
}
