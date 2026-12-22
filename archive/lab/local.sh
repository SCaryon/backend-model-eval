#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
mode="${1:-check}"
case "$mode" in
 check|full)
   node lab/seal.mjs "$mode"
   node --test --test-reporter=spec lab/lab.test.mjs lab/report/report.test.mjs
   node lab/report/generate.mjs "$mode"
   ;;
 inspect)
   shift
   node lab/inspect.mjs "$@"
   ;;
 *) echo "usage: bash lab/local.sh [check | full | inspect ID ...]" >&2; exit 2 ;;
esac
