package kv

import (
	"context"
	"errors"
)

type CallFunc func(ctx context.Context, server int, op string, req []byte) ([]byte, error)

type Client struct {
	peers int
	call  CallFunc
}

func NewClient(peers int, callKV CallFunc) *Client {
	return &Client{peers: peers, call: callKV}
}

func (c *Client) Get(ctx context.Context, key string) (string, error) {
	return "", errors.New("kv client: unimplemented")
}

func (c *Client) Put(ctx context.Context, key, value string) error {
	return errors.New("kv client: unimplemented")
}

func (c *Client) Append(ctx context.Context, key, delta string) (string, error) {
	return "", errors.New("kv client: unimplemented")
}

func (c *Client) CAS(ctx context.Context, key, expected, next string) (bool, string, error) {
	return false, "", errors.New("kv client: unimplemented")
}
