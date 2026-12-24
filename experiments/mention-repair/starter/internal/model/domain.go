package model

type Event struct {
	Pos                               int64
	Kind, Post, Parent, Actor, Target string
	Seen                              int64
}

type State struct {
	Upto  int64
	Posts map[string]Event
	Seen  map[string]int64
}

func Empty() State {
	return State{Posts: map[string]Event{}, Seen: map[string]int64{}}
}

type Item struct {
	Event
	Tagged bool
}

type Summary struct {
	Room         string `json:"room"`
	Count        int    `json:"count"`
	Mentions     int    `json:"mentions"`
	Roots        int    `json:"roots"`
	RootMentions int    `json:"root_mentions"`
}

type Card struct {
	ID      string `json:"id"`
	Pos     int64  `json:"pos"`
	Root    string `json:"root"`
	Mention bool   `json:"mention"`
}
