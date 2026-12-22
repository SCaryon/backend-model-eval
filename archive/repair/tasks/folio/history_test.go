package folio_test

import (
	"atelier/folio"
	"errors"
	"testing"
)

func sample(t *testing.T) *folio.Library {
	t.Helper()
	db := folio.New()
	v, err := db.Apply("blue", folio.Batch{Items: []folio.Item{
		{ID: "A", Title: "冷", Rank: 4, Scope: folio.Everyone},
		{ID: "C", Title: "静", Rank: 4, Scope: folio.Circle},
		{ID: "B", Title: "暖", Rank: 4, Scope: folio.Owner},
		{ID: "D", Title: "浅", Rank: 3, Scope: folio.Everyone},
	}, Memberships: []folio.Membership{{User: "c", Joined: true}}})
	if err != nil || v != 1 {
		t.Fatal("seed", v, err)
	}
	return db
}

func TestFirstEdition(t *testing.T) {
	db := sample(t)
	for _, tc := range []struct {
		person string
		want   int
	}{{"", 2}, {"c", 3}, {"blue", 4}} {
		q := folio.Request{Album: "blue", Viewer: tc.person, Limit: 1}
		a, err := db.Open().Browse(q)
		if err != nil || len(a.Items) != 1 || a.Items[0].ID != "A" || a.Count != tc.want || a.Next == "" {
			t.Fatal(a, err)
		}
		q.After = a.Next
		b, err := db.Open().Export(q)
		if err != nil || len(b.Items) != tc.want-1 || b.Count != tc.want || b.Next != "" {
			t.Fatal(b, err)
		}
	}
}

func TestBookmarkAndEdit(t *testing.T) {
	db := sample(t)
	old, err := db.Legacy("blue", "", 1, 2)
	if err != nil {
		t.Fatal(err)
	}
	_, err = db.Apply("blue", folio.Batch{Items: []folio.Item{
		{ID: "D", Title: "深", Rank: 5, Scope: folio.Everyone},
	}})
	if err != nil {
		t.Fatal(err)
	}
	q := folio.Request{Album: "blue", Limit: 2, After: old}
	r, err := db.Open().Browse(q)
	if err != nil || r.Revision != 1 || len(r.Items) != 1 || r.Items[0].Title != "浅" {
		t.Fatal(r, err)
	}
	q.Viewer = "blue"
	if _, err = db.Open().Browse(q); !errors.Is(err, folio.ErrLink) {
		t.Fatal(err)
	}
}

func TestReaderErrors(t *testing.T) {
	db := sample(t)
	reader := db.Open()
	for _, tc := range []struct {
		q    folio.Request
		want error
	}{
		{folio.Request{Album: "blue", Limit: 0}, folio.ErrLimit},
		{folio.Request{Album: "", Limit: 3}, folio.ErrInput},
		{folio.Request{Album: "rose", Limit: 3}, folio.ErrMissing},
		{folio.Request{Album: "blue", After: "x", Limit: 3}, folio.ErrLink},
	} {
		if _, err := reader.Browse(tc.q); !errors.Is(err, tc.want) {
			t.Fatal(err, tc.want)
		}
	}
	if v, err := db.Apply("blue", folio.Batch{Scope: "broken"}); v != 0 || !errors.Is(err, folio.ErrInput) {
		t.Fatal(v, err)
	}
}
