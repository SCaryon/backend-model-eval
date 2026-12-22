#!/bin/bash
# Run from any working directory. Only "live" sends prompts to Codex.
set -euo pipefail
cd "$(dirname "$0")/.."
mode=${1:-check}
batch=${2:-s1-101}
round=${3:-round1}
[[ "$batch" =~ ^[a-z0-9-]{2,48}$ && "$round" =~ ^[a-z0-9-]+$ ]] || exit 2
export GOCACHE="$PWD/.local/go-cache" GOPROXY=off CGO_ENABLED=0 GOWORK=off GOTOOLCHAIN=local
case "$mode" in
 check)
  shasum -a 256 -c "runs/$batch/$round/sha256.txt" > /dev/null
  echo "Verified $batch / $round"
  go test -count=1 ./...
  node --test models.test.mjs
  exit
  ;;
 live)
  [[ $# -ge 2 && ! -e "runs/$batch" ]] || { echo "Supply a new batch name for a live run."; exit 2; }
  if ! command -v codex >/dev/null; then
    export PATH="/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS:$PATH"
  fi
  codex login status
  node models.mjs >/dev/null
  node -e 'const plan=require("./stage1/plan.json"),rows=require("./.local/models.json").models;for(const m of plan.models)if(!rows.some(r=>r.model===m&&r.efforts.includes(plan.effort)))throw Error("Unavailable: "+m)'
  ;;
 retest)
  [[ $# -ge 3 && -f "runs/$batch/inputs.json" && ! -e "runs/$batch/$round" ]] || { echo "Supply an existing batch and a new round name."; exit 2; }
  ;;
 *) echo "Usage: bash stage1/local.sh check | live NEW-BATCH | retest BATCH NEW-ROUND"; exit 2;;
esac
mkdir -p .local/smoke
docker info --format '{{.ServerVersion}}'
arch=$(docker info -f '{{.Architecture}}')
case "$arch" in
  arm64|aarch64) arch=arm64;;
  x86_64|amd64) arch=amd64;;
  *) echo "Unexpected Docker platform"; exit 2;;
esac
(cd stage1/task && GOOS=linux GOARCH="$arch" go build -buildvcs=false -trimpath -o ../../.local/smoke/server .)
cp stage1/Dockerfile .local/smoke/Dockerfile
docker build --network none -t local-delivery-kit:s1 .local/smoke
node stage1/preflight.mjs
if [[ "$mode" == live ]]; then
  node stage1/collect.mjs "$batch" gpt-6.2-astra &
  first=$!
  node stage1/collect.mjs "$batch" gpt-6.3-astra &
  second=$!
  fail=0
  wait "$first" || fail=1
  wait "$second" || fail=1
  [[ "$fail" == 0 ]] || { echo "Review attempt.json before running more tasks."; exit 1; }
  node stage1/build.mjs "$batch"
else
  for model in gpt-6.2-astra gpt-6.3-astra; do
    image=$(node -p "require('./runs/$batch/$model/build.json').image")
    docker image inspect "$image" >/dev/null
  done
fi
node stage1/r03.mjs "$batch" "$round" &
fault=$!
fail=0
node stage1/verify.mjs "$batch" "$round" || fail=1
wait "$fault" || fail=1
[[ "$fail" == 0 ]] || exit 1
node stage1/probes.mjs "$batch" "$round"
node stage1/report.mjs "$batch" "$round"
echo "runs/$batch/$round/report.html"
