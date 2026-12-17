// Package display owns the creator dashboard labels. The public works list
// and the CSV export have always used these canonical labels.
package display

import (
	"strings"
	"studio/archive"
)

var Labels = []string{"photo", "video", "story", "mix", "other"}

// Label follows the import contract. Stored Kind on imports can be a stale
// default supplied by the ingestion process and must not override ImportType.
func Label(w archive.Work) string {
	if w.Source == "import" {
		switch w.ImportType {
		case 10, 11:
			return "photo"
		case 20:
			return "video"
		case 30:
			return "story"
		case 40:
			return "mix"
		}
		return "other"
	}
	switch strings.ToLower(strings.TrimSpace(w.Kind)) {
	case "photo", "album", "image":
		return "photo"
	case "video", "movie":
		return "video"
	case "story", "text":
		return "story"
	case "mix", "remix":
		return "mix"
	case "":
		switch {
		case w.AlbumSize > 0 && w.FootageMS > 0:
			return "mix"
		case w.FootageMS > 0:
			return "video"
		case w.AlbumSize > 0:
			return "photo"
		default:
			return "story"
		}
	default:
		return "other"
	}
}

// MayShow is evaluated both at the feed snapshot and at the start of this
// request. Revocations and deletions must remove items from an old feed too.
func MayShow(w archive.Work, viewer string) bool {
	return !w.Deleted && (viewer == w.Creator || (w.State == "published" && w.Scope == "all"))
}

type Card struct {
	ID      string `json:"id"`
	Title   string `json:"title"`
	Kind    string `json:"kind"`
	Created int64  `json:"created"`
}

func Project(w archive.Work) Card { return Card{w.ID, w.Title, Label(w), w.Created} }
