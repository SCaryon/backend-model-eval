// Courier is the local operator tool. Content and queries arrive on
// standard input. Each command commits at most one file.
package main

import (
	"atelier/desk"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"slices"
	"strings"
)

type action struct {
	name        string
	description string
	params      string
	run         func(*session) (any, error)
}

var actions = []action{
	{"audit", "rehearse a transfer without saving either file", "db room dock limit pages full", audit},
	{"new", "create a room database", "db room", createRoom},
	{"post", "read a JSON batch from stdin", "db room", post},
	{"status", "show journal statistics", "db room", status},
	{"preview", "show a selection as of a revision", "db room album label rev", preview},
	{"trim", "move the history floor", "db room rev", trim},
	{"attach", "create a viewer checkpoint", "dock room album label", attach},
	{"state", "show viewer transfer state", "dock", state},
	{"display", "print viewer content", "dock", display},
	{"discard", "cancel an incomplete receipt", "dock", discard},
	{"request", "write a delivery query to stdout", "dock limit full", request},
	{"send", "read a JSON query and write a transfer file", "db room file pages", send},
	{"inspect", "check a transfer file", "file", inspect},
	{"take", "receive a transfer file", "dock file", take},
	{"compare", "compare local and expected displays", "db room dock rev", compare},
	{"sync", "transfer pages directly between local files", "db room dock limit pages full", syncLocal},
}

func usage(w io.Writer) {
	fmt.Fprintln(w, "courier <command> [options]")
	fmt.Fprintln(w, "Use -h after a command for its options.")
	for _, a := range actions {
		fmt.Fprintf(w, "  %-10s %s\n", a.name, a.description)
	}
}

type session struct {
	db    string
	dock  string
	file  string
	room  string
	album string
	label string
	rev   uint64
	limit int
	pages int
	full  bool
	input io.Reader
}

func (s *session) flags(a action, w io.Writer) *flag.FlagSet {
	f := flag.NewFlagSet(a.name, flag.ContinueOnError)
	f.SetOutput(w)
	for _, key := range strings.Fields(a.params) {
		switch key {
		case "db":
			f.StringVar(&s.db, key, "", "workspace file")
		case "dock":
			f.StringVar(&s.dock, key, "", "viewer checkpoint")
		case "file":
			f.StringVar(&s.file, key, "", "delivery ZIP")
		case "room":
			f.StringVar(&s.room, key, "", "workspace ID")
		case "album":
			f.StringVar(&s.album, key, "", "restrict to an album")
		case "label":
			f.StringVar(&s.label, key, "", "restrict to a label")
		case "rev":
			f.Uint64Var(&s.rev, key, 0, "target revision")
		case "limit":
			f.IntVar(&s.limit, key, 50, "rows per page (1-100)")
		case "pages":
			f.IntVar(&s.pages, key, 8, "pages per trip (1-64)")
		case "full":
			f.BoolVar(&s.full, key, false, "request a complete refresh")
		}
	}
	return f
}

func (s *session) view() desk.View {
	return desk.View{Room: s.room, Album: s.album, Label: s.label}
}

func (s *session) validate(a action) error {
	required := strings.Fields(a.params)
	keys := []struct{ name, value string }{{"db", s.db}, {"dock", s.dock}, {"file", s.file}, {"room", s.room}}
	for _, x := range keys {
		if slices.Contains(required, x.name) && x.value == "" {
			return fmt.Errorf("-%s is required", x.name)
		}
	}
	if s.room != "" && !s.view().Valid() {
		return desk.ErrInput
	}
	if s.db != "" && s.db == s.dock || s.file != "" && (s.file == s.db || s.file == s.dock) {
		return errors.New("choose separate files")
	}
	return nil
}

func run(args []string, in io.Reader, out, errOut io.Writer) error {
	if len(args) == 0 || args[0] == "help" || args[0] == "-h" {
		usage(out)
		return nil
	}
	for _, a := range actions {
		if args[0] != a.name {
			continue
		}
		s := &session{input: in}
		f := s.flags(a, errOut)
		if err := f.Parse(args[1:]); err != nil {
			return err
		}
		if f.NArg() != 0 {
			return errors.New("unexpected arguments")
		}
		if err := s.validate(a); err != nil {
			return err
		}
		value, err := a.run(s)
		if err != nil {
			return err
		}
		enc := json.NewEncoder(out)
		enc.SetIndent("", "  ")
		return enc.Encode(value)
	}
	return fmt.Errorf("unknown command %q", args[0])
}

func main() {
	err := run(os.Args[1:], os.Stdin, os.Stdout, os.Stderr)
	if err != nil && !errors.Is(err, flag.ErrHelp) {
		fmt.Fprintln(os.Stderr, "courier:", err)
		os.Exit(1)
	}
}
