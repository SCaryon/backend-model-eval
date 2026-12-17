#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
mode="${1:-check}"
case "$mode" in
 check|full)
   node workshop/seal.mjs "$mode"
   node --test --test-reporter=spec workshop/protocol.test.mjs workshop/recheck/plan.test.mjs workshop/relay/plan.test.mjs workshop/report/report.test.mjs
   node workshop/report/generate.mjs "$mode"
   ;;
 status)
   if [[ -f runs/workshop-160/index.json ]]; then
     node workshop/inspect.mjs status
   else
     node workshop/pilot/status.mjs
   fi
   ;;
 inspect)
   shift
   node workshop/inspect.mjs "$@"
   ;;
 *) echo "usage: bash workshop/local.sh [check | full | status | inspect ID ...]" >&2; exit 2 ;;
esac
