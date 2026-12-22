#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
mode="${1:-check}"
case "$mode" in
 check|full)
   node repair/seal.mjs "$mode"
   node --test --test-reporter=spec repair/repair.test.mjs repair/report/report.test.mjs
   node repair/report/generate.mjs "$mode"
   ;;
 status) node repair/status.mjs ;;
 inspect)
   shift
   node repair/inspect.mjs "$@"
   ;;
 *) echo "usage: bash repair/local.sh [check | full | status | inspect ID ...]" >&2; exit 2 ;;
esac
