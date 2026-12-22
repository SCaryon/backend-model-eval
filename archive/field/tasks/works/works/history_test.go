package works_test

import (
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"studio/archive"
	"studio/works"
	"testing"
)

type oldPage struct {
	Items []struct {
		ID, Title, Kind string
		Created         int64
	}
	Next string
}

func oldRequest(t *testing.T, h http.Handler, viewer, query string, want int) oldPage {
	t.Helper()
	rec := httptest.NewRecorder()
	req := httptest.NewRequest("GET", "/v1/works?"+query, nil)
	req.Header.Set("X-Viewer", viewer)
	h.ServeHTTP(rec, req)
	if rec.Code != want {
		t.Fatalf("%s returned %d: %s", query, rec.Code, rec.Body)
	}
	var out oldPage
	if want == 200 {
		var fields map[string]json.RawMessage
		if json.Unmarshal(rec.Body.Bytes(), &out) != nil || out.Items == nil {
			t.Fatalf("invalid list %s", rec.Body)
		}
		if json.Unmarshal(rec.Body.Bytes(), &fields) != nil || len(fields) != 2 || fields["next"] == nil {
			t.Fatalf("changed wire %s", rec.Body)
		}
	}
	return out
}

func TestOldReaders(t *testing.T) {
	db := archive.New()
	a := archive.Work{Creator: "cat", ID: "p", Title: "old", Created: 22, State: "published", Scope: "all", Kind: "Album"}
	b := a
	b.ID = "q"
	b.Source = "import"
	b.ImportType = 20
	db.Put(b)
	db.Put(a)
	srv := works.New(db)
	pg := oldRequest(t, srv, "", "creator=cat&limit=1&via=classic", 200)
	if len(pg.Items) != 1 || pg.Items[0].ID != "p" || pg.Items[0].Kind != "photo" || pg.Next == "" {
		t.Fatal(pg)
	}
	b.Title = "edited"
	b.ImportType = 10
	db.Put(b)
	q := "creator=cat&after=" + url.QueryEscape(pg.Next)
	tail := oldRequest(t, works.New(db), "", q, 200)
	if len(tail.Items) != 1 || tail.Items[0].Title != "old" || tail.Items[0].Kind != "video" || tail.Next != "" {
		t.Fatal(tail)
	}
	// Keep accepting a cursor serialized before the rollout.
	old := base64.RawURLEncoding.EncodeToString([]byte(`{"v":1,"c":"cat","u":"","r":2,"k":{"Created":22,"ID":"p"}}`))
	if len(oldRequest(t, srv, "", "creator=cat&after="+old, 200).Items) != 1 {
		t.Fatal("legacy cursor lost")
	}
	oldRequest(t, srv, "cat", q, 400)
	b.Scope = "self"
	db.Put(b)
	if p := oldRequest(t, srv, "", q, 200); len(p.Items) > 0 || p.Next != "" {
		t.Fatal(p)
	}
	if p := oldRequest(t, srv, "cat", "creator=cat", 200); len(p.Items) != 2 {
		t.Fatal(p)
	}
	b.Deleted = true
	db.Put(b)
	if p := oldRequest(t, srv, "cat", "creator=cat", 200); len(p.Items) != 1 {
		t.Fatal(p)
	}
}

func TestGaps(t *testing.T) {
	db := archive.New()
	for i := 0; i < 30; i++ {
		row := archive.Work{Creator: "one", ID: fmt.Sprint(i), Created: int64(i), State: "draft", Scope: "all"}
		if i == 2 || i == 4 {
			row.State = "published"
		}
		db.Put(row)
	}
	h := works.New(db)
	p := oldRequest(t, h, "two", "creator=one&limit=2", 200)
	if len(p.Items) != 2 || p.Items[0].ID != "4" || p.Next != "" {
		t.Fatal(p)
	}
	oldRequest(t, h, "", "creator=one&limit=0", 400)
	oldRequest(t, h, "", "creator=one&after=broken", 400)
	oldRequest(t, h, "", "", 400)
}

func TestLabelUsedByFeed(t *testing.T) {
	db := archive.New()
	rows := []archive.Work{{Kind: "movie"}, {Kind: "photo", Source: "import", ImportType: 99}, {FootageMS: 9, AlbumSize: 1}, {Kind: "  TEXT "}, {Kind: "", AlbumSize: 5}}
	for i, row := range rows {
		row.Creator = "me"
		row.ID = fmt.Sprint(i)
		row.Created = 3
		db.Put(row)
	}
	pg := oldRequest(t, works.New(db), "me", "creator=me", 200)
	for i, want := range []string{"video", "other", "mix", "story", "photo"} {
		if pg.Items[i].Kind != want {
			t.Errorf("index %d got %v", i, pg.Items[i])
		}
	}
}
