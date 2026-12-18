#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
mode="${1:-list}"
case "$mode" in
 list) node undo/regular.mjs list; node v18/pilot/plan.mjs list ;;
 history) node undo/regular.mjs history ;;
 check|full)
  node --test --test-reporter=spec v18/protocol.test.mjs v18/report/report.test.mjs
  node v18/pilot/evaluate.mjs "$mode"
  node v18/report/generate.mjs check
  ;;
 status) node v18/status.mjs ;;
 *) echo "用法 bash v18/local.sh [list | history | status | check | full]" >&2; exit 2 ;;
esac
