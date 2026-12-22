package desk

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"fmt"
	"io"
)

// Delivery is a small hand-off of consecutive pages. It can represent
// an entire sync or only a part that fits on the receiving device.
type Delivery struct {
	View      View
	Base      uint64
	End       uint64
	First     string
	Next      string
	Files     int
	Entries   int
	Remaining int
}

const (
	maxPages     = 64
	maxPageBytes = 2 << 20
	indexName    = "delivery.json"
)

func part(index int) string { return fmt.Sprintf("pages/%04d.csv", index+1) }

func summarize(pages []Page) (Delivery, error) {
	if len(pages) < 1 || len(pages) > maxPages {
		return Delivery{}, ErrInput
	}
	p := pages[0]
	d := Delivery{View: p.View, Base: p.Base, End: p.End, First: p.Start, Files: len(pages)}
	for i, page := range pages {
		if page.View != d.View || page.Base != d.Base || page.End != d.End {
			return Delivery{}, ErrOrder
		}
		if i > 0 && (page.Start == "" || page.Start != d.Next || len(page.Rows)+page.Remaining != d.Remaining) {
			return Delivery{}, ErrOrder
		}
		d.Entries += len(page.Rows)
		d.Remaining = page.Remaining
		d.Next = page.Next
	}
	return d, nil
}

// Dispatch collects pages from the query's cursor through the supplied
// page budget or the end of the interval, whichever comes first.
func (d *Desk) Dispatch(q Query, budget int) (Delivery, []byte, error) {
	if budget < 1 || budget > maxPages {
		return Delivery{}, nil, ErrInput
	}
	var pages []Page
	for len(pages) < budget {
		p, err := d.Pull(q)
		if err != nil {
			return Delivery{}, nil, err
		}
		pages = append(pages, p)
		if p.Next == "" {
			break
		}
		q.Cursor = p.Next
		q.Until = p.End
	}
	manifest, err := summarize(pages)
	if err != nil {
		return Delivery{}, nil, err
	}
	file, err := writeParts(manifest, pages)
	if err != nil {
		return Delivery{}, nil, err
	}
	return manifest, file, nil
}

func writeParts(summary Delivery, pages []Page) ([]byte, error) {
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	index, err := zw.Create(indexName)
	if err != nil {
		return nil, err
	}
	if err := json.NewEncoder(index).Encode(summary); err != nil {
		return nil, err
	}
	for i, p := range pages {
		data, err := Pack(p)
		if err != nil {
			return nil, err
		}
		f, err := zw.Create(part(i))
		if err != nil {
			return nil, err
		}
		if _, err := f.Write(data); err != nil {
			return nil, err
		}
	}
	if err := zw.Close(); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

func readPart(f *zip.File, name string) ([]byte, error) {
	if f.Name != name || f.UncompressedSize64 > maxPageBytes {
		return nil, ErrImage
	}
	r, err := f.Open()
	if err != nil {
		return nil, ErrImage
	}
	defer r.Close()
	data, err := io.ReadAll(io.LimitReader(r, maxPageBytes+1))
	if err != nil || len(data) > maxPageBytes || uint64(len(data)) != f.UncompressedSize64 {
		return nil, ErrImage
	}
	return data, nil
}

func Unpack(data []byte) (Delivery, []Page, error) {
	zr, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil || len(zr.File) < 2 || len(zr.File) > maxPages+1 {
		return Delivery{}, nil, ErrImage
	}
	index, err := readPart(zr.File[0], indexName)
	if err != nil {
		return Delivery{}, nil, err
	}
	var want Delivery
	if err := json.Unmarshal(index, &want); err != nil {
		return Delivery{}, nil, ErrImage
	}
	if want.Files != len(zr.File)-1 {
		return Delivery{}, nil, ErrImage
	}
	pages := make([]Page, 0, want.Files)
	for i, f := range zr.File[1:] {
		raw, err := readPart(f, part(i))
		if err != nil {
			return Delivery{}, nil, err
		}
		page, err := ReadPage(raw)
		if err != nil {
			return Delivery{}, nil, err
		}
		pages = append(pages, page)
	}
	got, err := summarize(pages)
	if err != nil || want != got {
		return Delivery{}, nil, ErrImage
	}
	return got, pages, nil
}

// Receive prepares a new viewer from a saved checkpoint. The original
// checkpoint can still be used if any part of the delivery is rejected.
func Receive(checkpoint, data []byte) (*Dock, error) {
	d, err := Resume(checkpoint)
	if err != nil {
		return nil, err
	}
	_, pages, err := Unpack(data)
	if err != nil {
		return nil, err
	}
	for _, p := range pages {
		if err := d.Take(p); err != nil {
			return nil, err
		}
	}
	return d, nil
}
