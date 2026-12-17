FROM golang:1.24.3-bookworm@sha256:29d97266c1d341b7424e2f5085440b74654ae0b61ecdba206bc12d6264844e21 AS builder
ENV CGO_ENABLED=1 GOWORK=off GOENV=off GOTOOLCHAIN=local GOSUMDB=off GOPROXY=off
WORKDIR /src
RUN mkdir -p /out/lib/aarch64-linux-gnu && cp -L /lib/ld-linux-aarch64.so.1 /out/lib/ && cp -L /lib/aarch64-linux-gnu/libc.so.6 /out/lib/aarch64-linux-gnu/ && go build -race -trimpath context encoding/json fmt sort sync time os strings
COPY . .
RUN go build -race -trimpath -mod=readonly -buildvcs=false -o /out/server ./cmd/probe
FROM scratch
COPY --from=builder /out/ /
USER 65532:65532
ENTRYPOINT ["/server"]
