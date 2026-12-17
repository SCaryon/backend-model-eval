#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
case "${1:-check}" in
 check)
   node field/seal.mjs check
   node field/plan.mjs check
   node --test --test-reporter=spec field/field.test.mjs field/report/report.test.mjs field/diagnostic/spec.test.mjs
   node field/audit.mjs all
   node field/check-diagnostic.mjs
   node field/report/generate.mjs check
   ;;
 status) node field/status.mjs ;;
 inspect) shift; node field/inspect.mjs "$@" ;;
 *) echo "usage: bash field/local.sh [check | status | inspect ID ...]" >&2; exit 2 ;;
esac
