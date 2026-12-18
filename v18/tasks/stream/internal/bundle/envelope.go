// Package bundle implements the on-disk format used by local workspaces.
package bundle

import (
	"atelier/desk/internal/contract"
	"bytes"
	"encoding/binary"
	"encoding/json"
	"hash/crc32"
	"io"
)

// Binary envelope for removable media. Application data is encoded in
// UTF-8 so a support utility can print the payload independently.
const (
	headerSize      = 16
	magic           = "ATLR"
	major           = 2
	Room       byte = 1
	Viewer     byte = 2
)

func Seal(kind byte, body any) ([]byte, error) {
	if kind != Room && kind != Viewer {
		return nil, contract.ErrImage
	}
	payload, err := json.Marshal(body)
	if err != nil {
		return nil, err
	}
	if uint64(len(payload)) > 1<<32-1 {
		return nil, contract.ErrImage
	}
	out := make([]byte, headerSize+len(payload))
	copy(out, magic)
	out[4] = major
	out[5] = kind
	binary.LittleEndian.PutUint32(out[8:12], uint32(len(payload)))
	binary.LittleEndian.PutUint32(out[12:16], crc32.ChecksumIEEE(payload))
	copy(out[headerSize:], payload)
	return out, nil
}

func decode(data []byte, dst any) error {
	dec := json.NewDecoder(bytes.NewReader(data))
	dec.DisallowUnknownFields()
	if err := dec.Decode(dst); err != nil {
		return contract.ErrImage
	}
	if dec.Decode(new(any)) != io.EOF {
		return contract.ErrImage
	}
	return nil
}

func Unseal(blob []byte, kind byte, dst any) error {
	if len(blob) < headerSize || string(blob[:4]) != magic {
		return contract.ErrImage
	}
	if blob[4] != major || blob[5] != kind || blob[6] != 0 || blob[7] != 0 {
		return contract.ErrImage
	}
	n := binary.LittleEndian.Uint32(blob[8:12])
	crc := binary.LittleEndian.Uint32(blob[12:16])
	data := blob[headerSize:]
	if uint64(len(data)) != uint64(n) || crc32.ChecksumIEEE(data) != crc {
		return contract.ErrImage
	}
	return decode(data, dst)
}
