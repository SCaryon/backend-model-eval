#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p .local
root="$PWD"
tmp="$(mktemp -d "$root/.local/probe-fixture-XXXXXXXX")"
node --input-type=module -e 'import {publicInput} from "./compat/catalog.mjs";process.stdout.write(publicInput("contract.go"))' > "$tmp/contract.go"
cp stage1/task/go.mod "$tmp/"
cp compat/probe.go.txt "$tmp/probe.go"
cp compat/probe_fixture_test.go.txt "$tmp/fixture_test.go"
cp compat/witness_test.go.txt "$tmp/witness_test.go"
cd "$tmp"
export GOPROXY=off GOSUMDB=off GOWORK=off GOTOOLCHAIN=local GOENV=off GOCACHE="$root/.local/go-cache" CGO_ENABLED=0
go test -count=10 -shuffle=on -timeout=30s .
