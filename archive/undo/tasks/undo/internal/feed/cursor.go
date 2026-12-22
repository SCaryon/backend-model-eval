package feed

import (
	"atelier/desk/internal/contract"
	"bytes"
	"encoding/base64"
	"encoding/json"
	"io"
	"strconv"
	"strings"
)

// Desktop clients store a byte string. First generation terminals used
// an array so they would not need a JSON object decoder.
const (
	prefixLegacy  = "p1."
	prefixCurrent = "p2."
)

type boundary struct {
	Range
	After contract.Mark
}

type resume struct {
	span   Range
	after  contract.Mark
	offset int
	legacy bool
}

func encode(span Range, at contract.Mark) string {
	w := boundary{Range: span, After: at}
	data, err := json.Marshal(w)
	if err != nil {
		panic(err)
	}
	return prefixCurrent + base64.RawURLEncoding.EncodeToString(data)
}

func match(q contract.Query, s Range) bool {
	if s.View != q.View || q.Base != s.Base {
		return false
	}
	if q.Until != 0 && q.Until != s.End {
		return false
	}
	return s.End > s.Base
}

func number(s string) (uint64, error) {
	n, err := strconv.ParseUint(s, 10, 64)
	if err != nil || strconv.FormatUint(n, 10) != s {
		return 0, contract.ErrCursor
	}
	return n, nil
}

func legacy(q contract.Query, data []byte) (resume, error) {
	var values []*string
	if err := json.Unmarshal(data, &values); err != nil || len(values) != 6 {
		return resume{}, contract.ErrCursor
	}
	parts := make([]string, len(values))
	for i, v := range values {
		if v == nil {
			return resume{}, contract.ErrCursor
		}
		parts[i] = *v
	}
	base, err := number(parts[3])
	if err != nil {
		return resume{}, err
	}
	end, err := number(parts[4])
	if err != nil {
		return resume{}, err
	}
	count, err := number(parts[5])
	if err != nil || count == 0 || count > 1<<30 {
		return resume{}, contract.ErrCursor
	}
	span := Range{View: contract.View{Room: parts[0], Album: parts[1], Label: parts[2]}, Base: base, End: end}
	if !match(q, span) {
		return resume{}, contract.ErrCursor
	}
	return resume{span: span, legacy: true, offset: int(count)}, nil
}

// An omitted optional string and an explicitly empty string are equivalent.
// Decoding directly to a struct would also merge duplicate field names.
func object(data []byte, required, optional []string) (map[string]json.RawMessage, bool) {
	d := json.NewDecoder(bytes.NewReader(data))
	if begin, err := d.Token(); err != nil || begin != json.Delim('{') {
		return nil, false
	}
	allowed := map[string]bool{}
	for _, list := range [][]string{required, optional} {
		for _, k := range list {
			allowed[k] = true
		}
	}
	fields := map[string]json.RawMessage{}
	for d.More() {
		key, err := d.Token()
		name, ok := key.(string)
		if err != nil || !ok || !allowed[name] || fields[name] != nil {
			return nil, false
		}
		var part json.RawMessage
		if err := d.Decode(&part); err != nil || string(part) == "null" {
			return nil, false
		}
		fields[name] = part
	}
	if end, err := d.Token(); err != nil || end != json.Delim('}') || d.Decode(new(any)) != io.EOF {
		return nil, false
	}
	for _, k := range required {
		if fields[k] == nil {
			return nil, false
		}
	}
	return fields, true
}
func modern(q contract.Query, data []byte) (resume, error) {
	fields, ok := object(data, []string{"View", "Base", "End", "After"}, nil)
	if !ok {
		return resume{}, contract.ErrCursor
	}
	if _, ok := object(fields["View"], []string{"Room"}, []string{"Album", "Label"}); !ok {
		return resume{}, contract.ErrCursor
	}
	if _, ok := object(fields["After"], []string{"Rev", "Pos"}, nil); !ok {
		return resume{}, contract.ErrCursor
	}
	var w boundary
	dec := json.NewDecoder(bytes.NewReader(data))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&w); err != nil || dec.Decode(new(any)) != io.EOF {
		return resume{}, contract.ErrCursor
	}
	if !match(q, w.Range) || !w.After.Valid() || w.After.Rev <= w.Base || w.After.Rev > w.End {
		return resume{}, contract.ErrCursor
	}
	return resume{span: w.Range, after: w.After}, nil
}

// Resolve checks the request and freezes the upper end of the interval.
func resolve(q contract.Query, head uint64) (resume, error) {
	if !q.View.Valid() || q.Limit < 1 || q.Limit > 100 {
		return resume{}, contract.ErrInput
	}
	if q.Cursor == "" {
		end := q.Until
		if end == 0 {
			end = head
		}
		return resume{span: Range{View: q.View, Base: q.Base, End: end}}, nil
	}
	if len(q.Cursor) > 8192 {
		return resume{}, contract.ErrCursor
	}
	prefix, payload, ok := strings.Cut(q.Cursor, ".")
	if !ok || payload == "" {
		return resume{}, contract.ErrCursor
	}
	if strings.ContainsAny(payload, "\r\n") {
		return resume{}, contract.ErrCursor
	}
	raw, err := base64.RawURLEncoding.Strict().DecodeString(payload)
	if err != nil {
		return resume{}, contract.ErrCursor
	}
	switch prefix + "." {
	case prefixCurrent:
		return modern(q, raw)
	case prefixLegacy:
		return legacy(q, raw)
	default:
		return resume{}, contract.ErrCursor
	}
}
