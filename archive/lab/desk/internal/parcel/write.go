// Package parcel implements the interchange used by the file picker.
// A transport file contains a descriptor, a list of edit lines and a
// trailer. The trailer distinguishes a valid short page from a partial copy.
package parcel

import (
	"atelier/desk/internal/contract"
	"bytes"
	"encoding/csv"
	"encoding/json"
	"fmt"
	"hash/crc32"
	"strconv"
)

const (
	signature = "atelier-page"
	version   = "1"
	endTag    = "done"
)

func u(n uint64) string { return strconv.FormatUint(n, 10) }
func n(i int) string    { return strconv.Itoa(i) }

func header(p contract.Page) []string {
	return []string{
		signature, version, p.View.Room, p.View.Album, p.View.Label,
		u(p.Base), u(p.End), p.Start, p.Next, n(p.Remaining), n(len(p.Rows)),
	}
}

func line(row contract.Change) ([]string, error) {
	c := row.Card
	if !c.Valid(row.Erase) || !row.At.Valid() {
		return nil, contract.ErrImage
	}
	fields := []string{"put", u(row.At.Rev), n(row.At.Pos), c.Key, u(c.Gen)}
	if row.Erase {
		fields[0] = "drop"
		return fields, nil
	}
	// JSON escapes embedded CR and LF on systems which rewrite CSV line endings.
	title, err := json.Marshal(c.Title)
	if err != nil {
		return nil, err
	}
	fields = append(fields, c.Album, n(c.Rank), string(title))
	return append(fields, c.Labels...), nil
}

func checksum(fields [][]string) string {
	payload, err := json.Marshal(fields)
	if err != nil {
		panic(err)
	}
	return fmt.Sprintf("%08x", crc32.ChecksumIEEE(payload))
}

func Pack(p contract.Page) ([]byte, error) {
	if !p.View.Valid() || p.Base > p.End || p.Remaining < 0 || len(p.Rows) > 100 ||
		(p.Next == "") != (p.Remaining == 0) {
		return nil, contract.ErrImage
	}
	records := make([][]string, 1, len(p.Rows)+2)
	records[0] = header(p)
	for _, row := range p.Rows {
		fields, err := line(row)
		if err != nil {
			return nil, err
		}
		records = append(records, fields)
	}
	records = append(records, []string{endTag, checksum(records)})
	var buf bytes.Buffer
	writer := csv.NewWriter(&buf)
	if err := writer.WriteAll(records); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}
