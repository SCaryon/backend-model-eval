package main

import (
	"bufio"
	"company.local/messaging/inbox/internal/project"
	"company.local/messaging/inbox/internal/query"
	"database/sql"
	"encoding/json"
	"fmt"
	_ "github.com/lib/pq"
	"os"
)

type request struct {
	Op, Room, Member string
	After            int64
	Limit            int
	Hold             bool
}

func main() {
	db, err := sql.Open("postgres", os.Getenv("DATABASE_URL"))
	if err != nil {
		panic(err)
	}
	defer db.Close()
	in := bufio.NewScanner(os.Stdin)
	out := json.NewEncoder(os.Stdout)
	for in.Scan() {
		var req request
		err = json.Unmarshal(in.Bytes(), &req)
		v := map[string]any{}
		if err == nil {
			switch req.Op {
			case "sync", "repair":
				v["upto"], err = project.Run(db, req.Room, req.Op == "repair", func() error {
					if !req.Hold {
						return nil
					}
					if err := out.Encode(map[string]bool{"ready": true}); err != nil {
						return err
					}
					if !in.Scan() || in.Text() != "resume" {
						return fmt.Errorf("repair canceled")
					}
					return nil
				})
			case "page":
				v["items"], err = query.Page(db, req.Room, req.Member, req.After, req.Limit)
			case "sidebar":
				v["rooms"], err = query.Sidebar(db, req.Member)
			default:
				err = fmt.Errorf("unknown request")
			}
		}
		if err != nil {
			v = map[string]any{"error": err.Error()}
		}
		if err = out.Encode(v); err != nil {
			return
		}
	}
}
