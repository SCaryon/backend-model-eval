package parcel

import (
	"atelier/desk/internal/contract"
	"bytes"
	"encoding/csv"
	"encoding/json"
	"slices"
	"strconv"
)

func decimal(s string) (uint64, error) {
	value, err := strconv.ParseUint(s, 10, 64)
	if err != nil || u(value) != s {
		return 0, contract.ErrImage
	}
	return value, nil
}

func integer(s string) (int, error) {
	value, err := strconv.Atoi(s)
	if err != nil || n(value) != s {
		return 0, contract.ErrImage
	}
	return value, nil
}

func parseHeader(fields []string, rows int) (contract.Page, error) {
	var p contract.Page
	if len(fields) != 11 || fields[0] != signature || fields[1] != version || fields[10] != n(rows) {
		return p, contract.ErrImage
	}
	v := contract.View{Room: fields[2], Album: fields[3], Label: fields[4]}
	if !v.Valid() {
		return p, contract.ErrImage
	}
	base, err := decimal(fields[5])
	if err != nil {
		return p, err
	}
	end, err := decimal(fields[6])
	if err != nil || end < base {
		return p, contract.ErrImage
	}
	remaining, err := integer(fields[9])
	if err != nil || remaining < 0 || (remaining == 0) != (fields[8] == "") {
		return p, contract.ErrImage
	}
	p.View = v
	p.Base = base
	p.End = end
	p.Start = fields[7]
	p.Next = fields[8]
	p.Remaining = remaining
	p.Rows = make([]contract.Change, 0, rows)
	return p, nil
}

func parseLine(fields []string) (contract.Change, error) {
	var c contract.Change
	if len(fields) < 5 {
		return c, contract.ErrImage
	}
	rev, err := decimal(fields[1])
	if err != nil {
		return c, err
	}
	pos, err := integer(fields[2])
	if err != nil {
		return c, err
	}
	mark := contract.Mark{Rev: rev, Pos: pos}
	if !mark.Valid() {
		return c, contract.ErrImage
	}
	gen, err := decimal(fields[4])
	if err != nil {
		return c, err
	}
	item := contract.Card{Key: fields[3], Gen: gen}
	switch fields[0] {
	case "drop":
		if len(fields) != 5 {
			return c, contract.ErrImage
		}
		c.Erase = true
	case "put":
		if len(fields) < 8 {
			return c, contract.ErrImage
		}
		item.Album = fields[5]
		item.Rank, err = integer(fields[6])
		if err != nil {
			return c, err
		}
		if len(fields[7]) < 2 || fields[7][0] != '"' || json.Unmarshal([]byte(fields[7]), &item.Title) != nil {
			return c, contract.ErrImage
		}
		if len(fields) > 8 {
			item.Labels = slices.Clone(fields[8:])
		}
	default:
		return c, contract.ErrImage
	}
	if !item.Valid(c.Erase) {
		return contract.Change{}, contract.ErrImage
	}
	c.At = mark
	c.Card = item
	return c, nil
}

func Read(data []byte) (contract.Page, error) {
	in := csv.NewReader(bytes.NewReader(data))
	in.FieldsPerRecord = -1
	rows, err := in.ReadAll()
	if err != nil || len(rows) < 2 || len(rows) > 102 {
		return contract.Page{}, contract.ErrImage
	}
	body, footer := rows[:len(rows)-1], rows[len(rows)-1]
	if len(footer) != 2 || footer[0] != endTag || footer[1] != checksum(body) {
		return contract.Page{}, contract.ErrImage
	}
	result, err := parseHeader(body[0], len(body)-1)
	if err != nil {
		return contract.Page{}, err
	}
	for _, line := range body[1:] {
		row, err := parseLine(line)
		if err != nil {
			return contract.Page{}, err
		}
		result.Rows = append(result.Rows, row)
	}
	return result, nil
}
