#!/bin/bash
set -euo pipefail
folder="${3:-}"
if [[ -n "$folder" && "$folder" != /* ]]; then folder="$PWD/$folder"; fi
cd "$(dirname "$0")/.."
case "${1:-list}" in
 list|history) node undo/regular.mjs "${1:-list}" ;;
 accept) node undo/regular.mjs accept "${2:?工单编号}" "${folder:?完整项目目录}" ;;
 pilot) node undo/pilot/plan.mjs list ;;
 check|full)
  node undo/slim.mjs
  node --test --test-reporter=spec undo/protocol.test.mjs undo/report/report.test.mjs
  node undo/pilot/evaluate.mjs "$1"
  node undo/report/generate.mjs check
  ;;
 *) echo "用法：bash undo/local.sh [list | history | accept CODE DIR | pilot | check | full]" >&2; exit 2 ;;
esac
