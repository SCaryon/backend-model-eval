package bundle

import (
	"atelier/desk/internal/book"
	"atelier/desk/internal/contract"
)

// Generation one retained the original imports in revision order.
// There was no table of stable integer IDs and no directory of receipts.
type firstFile struct {
	Format  string
	Room    string
	Cut     uint64
	Batches []contract.Batch
}

func openFirst(data []byte) (string, *book.Book, error) {
	var file firstFile
	if err := decode(data, &file); err != nil {
		return "", nil, err
	}
	if file.Format != "atelier/1" || !contract.ID(file.Room) {
		return "", nil, contract.ErrImage
	}
	b := book.Empty()
	for i, batch := range file.Batches {
		if batch.Room != file.Room {
			return "", nil, contract.ErrImage
		}
		q, err := book.Prepare(batch)
		if err != nil {
			return "", nil, contract.ErrImage
		}
		result, err := b.Commit(q)
		if err != nil || result.Rev != uint64(i+1) {
			return "", nil, contract.ErrImage
		}
	}
	if err := b.Cut(file.Cut); err != nil {
		return "", nil, contract.ErrImage
	}
	return file.Room, b, nil
}
