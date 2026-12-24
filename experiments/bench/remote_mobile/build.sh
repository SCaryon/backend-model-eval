#!/bin/sh
# Rebuild only the separate local iOS test client. Does not start a tunnel.
set -eu
umask 077
here=$(cd "$(dirname "$0")" && pwd)
dest="$here/../../../.local/remote-board-ios"
mkdir -p "$dest"
dest=$(cd "$dest" && pwd)
build=$(mktemp -d "$dest/rebuild.XXXXXXXX")
cd "$build"
version=2026.12.2
curl -fsSL --retry 2 --max-time 120 "https://codeload.github.com/cloudflare/cloudflared/tar.gz/refs/tags/$version" -o release.tar.gz
echo "e3d378cd68010c3f911b9ca33b3b3ea434de21ad5b0863ed5ceecaa311247a4a  release.tar.gz" | shasum -a 256 -c -
tar -xzf release.tar.gz
cd "cloudflared-$version"
patch -p1 < "$here/ios.patch"
go test -race -p 4 -mod=readonly -count=1 ./quicktunnelauth
go build -p 4 -mod=readonly -buildvcs=false -ldflags="-X main.Version=$version-mobile.local" -o "$build/cloudflared" ./cmd/cloudflared
"$build/cloudflared" --version
mv "$build/cloudflared" "$dest/cloudflared"
