package project_test

import (
	"company.local/messaging/inbox/internal/model"
	"encoding/json"
	"testing"
)

func TestDesktopContract(t *testing.T) {
	c := model.Card{ID: "message", Pos: 3, Mention: true}
	raw, err := json.Marshal(c)
	if err != nil {
		t.Fatal(err)
	}
	var fields map[string]any
	if err = json.Unmarshal(raw, &fields); err != nil {
		t.Fatal(err)
	}
	if fields["pos"] != float64(3) || fields["mention"] != true || fields["root"] != "" || fields["id"] != "message" {
		t.Fatal(string(raw))
	}
}
