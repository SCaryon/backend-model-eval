package main

import (
	"context"
	"net/http"
)

func NewService(lifetime context.Context, p Platform) http.Handler {
	return http.NotFoundHandler()
}
