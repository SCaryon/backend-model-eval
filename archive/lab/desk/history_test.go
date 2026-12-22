package desk_test

import (
	"atelier/desk"
	"errors"
	"reflect"
	"testing"
)

const roomID = "west"

var all = desk.View{Room: roomID}

func send(t *testing.T, d *desk.Desk, ticket string, edit desk.Edit) desk.Receipt {
	t.Helper()
	r, err := d.Post(desk.Batch{Room: roomID, Device: "press", Ticket: ticket, Edits: []desk.Edit{edit}})
	if err != nil {
		t.Fatal(err)
	}
	return r
}

func sample(key string, gen uint64) desk.Edit {
	return desk.Edit{Card: desk.Card{Key: key, Gen: gen, Album: "proof", Title: "南风", Labels: []string{"印刷", "轻量", "印刷"}}}
}

func gallery(t *testing.T) *desk.Desk {
	d := desk.New()
	send(t, d, "import-1", sample("cloud", 1))
	send(t, d, "import-2", sample("hill", 1))
	send(t, d, "import-3", sample("sun", 1))
	return d
}

func TestImportAndRetry(t *testing.T) {
	d := desk.New()
	r := send(t, d, "1", sample("cloud", 1))
	if r != (desk.Receipt{Rev: 1, Live: 1, Added: 1}) {
		t.Fatal(r)
	}
	later := send(t, d, "2", sample("cloud", 2))
	if later.Changed != 1 || later.Rev != 2 || later.Live != 1 {
		t.Fatal(later)
	}
	if replay := send(t, d, "1", sample("cloud", 1)); replay != r {
		t.Fatal(replay)
	}
	s, err := d.Status(roomID)
	if err != nil || s.Head != 2 || s.Albums != 1 || s.Keys != 1 || s.Receipts != 2 {
		t.Fatal(s, err)
	}
}

func TestLayout(t *testing.T) {
	d := gallery(t)
	c := sample("hill", 2)
	c.Card.Rank = -1
	send(t, d, "4", c)
	sheet, err := d.Preview(all, 0)
	if err != nil {
		t.Fatal(err)
	}
	if len(sheet.Cards) != 3 || sheet.Cards[0].Key != "hill" {
		t.Fatal(sheet)
	}
	if len(sheet.Sections) != 1 || sheet.Sections[0] != (desk.Section{Album: "proof", First: "hill", Count: 3}) {
		t.Fatal(sheet.Sections)
	}
	old, err := d.Preview(all, 3)
	if err != nil || old.Cards[0].Key != "cloud" {
		t.Fatal(old, err)
	}
	other, err := d.Preview(desk.View{Room: "east"}, 0)
	if err != nil || len(other.Cards) != 0 {
		t.Fatal(other, err)
	}
}

func TestHistoryFloor(t *testing.T) {
	d := gallery(t)
	if err := d.Trim(roomID, 2); err != nil {
		t.Fatal(err)
	}
	if _, err := d.Preview(all, 1); !errors.Is(err, desk.ErrGap) {
		t.Fatal(err)
	}
	data, err := d.Save(roomID)
	if err != nil {
		t.Fatal(err)
	}
	opened, err := desk.Load(roomID, data)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := desk.Open(data[:len(data)-1]); !errors.Is(err, desk.ErrImage) {
		t.Fatal(err)
	}
	s, err := opened.Status(roomID)
	if err != nil || s.Floor != 2 || s.Retained != 1 || s.Live != 3 {
		t.Fatal(s, err)
	}
	if replay := send(t, opened, "import-1", sample("cloud", 1)); replay.Rev != 1 {
		t.Fatal(replay)
	}
}

func TestManifest(t *testing.T) {
	d := gallery(t)
	q := desk.Query{View: all, Limit: 2}
	p, err := d.Pull(q)
	if err != nil || len(p.Rows) != 2 || p.Next == "" || p.Remaining != 1 {
		t.Fatal(p, err)
	}
	q.Cursor = p.Next
	p, err = d.Pull(q)
	if err != nil || p.Next != "" || len(p.Rows) != 1 || p.Rows[0].Card.Key != "sun" {
		t.Fatal(p, err)
	}
	send(t, d, "remove", desk.Edit{Erase: true, Card: desk.Card{Key: "cloud", Gen: 2}})
	delta, err := d.Pull(desk.Query{View: all, Base: 3, Limit: 20})
	if err != nil || delta.End != 4 || len(delta.Rows) != 1 || !delta.Rows[0].Erase {
		t.Fatal(delta, err)
	}
}

func TestParcel(t *testing.T) {
	d := gallery(t)
	c := sample("hill", 2)
	c.Card.Title = "油彩,\r\n\"一\""
	send(t, d, "4", c)
	p, err := d.Pull(desk.Query{View: all, Limit: 10})
	if err != nil {
		t.Fatal(err)
	}
	raw, err := desk.Pack(p)
	if err != nil {
		t.Fatal(err)
	}
	page, err := desk.ReadPage(raw)
	if err != nil || !reflect.DeepEqual(p, page) {
		t.Fatal(page, err)
	}
	if _, err := desk.ReadPage(raw[:len(raw)/2]); !errors.Is(err, desk.ErrImage) {
		t.Fatal(err)
	}
}

func TestPartialTrip(t *testing.T) {
	d := gallery(t)
	v, err := desk.Connect(all)
	if err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 2; i++ {
		q, err := v.Request(2, false)
		if err != nil {
			t.Fatal(err)
		}
		_, zip, err := d.Dispatch(q, 1)
		if err != nil {
			t.Fatal(err)
		}
		state, err := v.Pause()
		if err != nil {
			t.Fatal(err)
		}
		v, err = desk.Receive(state, zip)
		if err != nil {
			t.Fatal(err)
		}
		if i == 0 && (!v.Inspect().Staging || v.Display().Rev != 0) {
			t.Fatal(v.Inspect())
		}
	}
	if v.Inspect().Staging || v.Display().Rev != 3 {
		t.Fatal(v.Inspect())
	}
	want, err := d.Preview(all, 0)
	if err != nil {
		t.Fatal(err)
	}
	delta, err := desk.Compare(v.Display(), want)
	if err != nil || len(delta.Details) != 0 {
		t.Fatal(delta, err)
	}
}

func TestInputErrors(t *testing.T) {
	d := gallery(t)
	if _, err := d.Post(desk.Batch{}); !errors.Is(err, desk.ErrInput) {
		t.Fatal(err)
	}
	if _, err := d.Pull(desk.Query{View: all, Limit: 1, Cursor: "unknown"}); !errors.Is(err, desk.ErrCursor) {
		t.Fatal(err)
	}
	if _, err := d.Pull(desk.Query{View: all, Limit: 200}); !errors.Is(err, desk.ErrInput) {
		t.Fatal(err)
	}
	if err := d.Trim(roomID, 4); !errors.Is(err, desk.ErrGap) {
		t.Fatal(err)
	}
	s, err := d.Status(roomID)
	if err != nil || s.Floor != 0 || s.Head != 3 {
		t.Fatal(s, err)
	}
}
