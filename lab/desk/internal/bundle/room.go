package bundle

import (
	"atelier/desk/internal/book"
	"atelier/desk/internal/contract"
	"bytes"
)

type archive struct {
	Name       string
	Pool       index
	Cut        uint64
	Snapshot   []baseItem
	Operations []operation
	Tail       [][]record
}

func (p *pool) snapshot(src book.Image) []baseItem {
	out := make([]baseItem, 0, len(src.Base))
	for _, row := range src.Base {
		if row.Deleted {
			continue
		}
		out = append(out, baseItem{At: row.At, Item: p.pack(row)})
	}
	return out
}

func PackRoom(name string, src book.Image) ([]byte, error) {
	out := archive{Name: name, Cut: src.Floor}
	dict := newPool()
	out.Snapshot = dict.snapshot(src)
	for _, m := range src.Directory {
		out.Operations = append(out.Operations, dict.encodeMemo(m))
	}
	for _, f := range src.Frames {
		group := make([]record, 0, len(f.Items))
		for _, r := range f.Items {
			group = append(group, dict.pack(r))
		}
		out.Tail = append(out.Tail, group)
	}
	out.Pool = dict.names
	return Seal(Room, out)
}

func (a archive) unpack() (book.Image, error) {
	if !contract.ID(a.Name) || len(a.Operations) < len(a.Tail) || a.Cut != uint64(len(a.Operations)-len(a.Tail)) {
		return book.Image{}, contract.ErrImage
	}
	if err := a.Pool.validate(); err != nil {
		return book.Image{}, err
	}
	image := book.Image{Floor: a.Cut}
	for _, s := range a.Snapshot {
		r, err := a.Pool.unpack(s.Item, s.At)
		if err != nil {
			return book.Image{}, err
		}
		image.Base = append(image.Base, r)
	}
	for i, op := range a.Operations {
		m, err := a.Pool.memo(op, uint64(i+1))
		if err != nil {
			return book.Image{}, err
		}
		image.Directory = append(image.Directory, m)
	}
	for i, edits := range a.Tail {
		frame, err := a.Pool.frame(edits, image.Directory[int(a.Cut)+i])
		if err != nil {
			return book.Image{}, err
		}
		image.Frames = append(image.Frames, frame)
	}
	return image, nil
}

func UnpackRoom(blob []byte) (string, *book.Book, error) {
	data := bytes.TrimSpace(blob)
	if len(data) > 0 && data[0] == '{' {
		return openFirst(data)
	}
	var file archive
	if err := Unseal(blob, Room, &file); err != nil {
		return "", nil, err
	}
	image, err := file.unpack()
	if err != nil {
		return "", nil, err
	}
	b, err := book.Rebuild(image)
	if err != nil {
		return "", nil, err
	}
	return file.Name, b, nil
}
