#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
case "${1:-check}" in
 check|full) node history/verify-130.mjs "$@" ;;
 status) node field/status.mjs ;;
 inspect)
   shift
   if [[ "${2:-}" == extract ]]; then node field/inspect.mjs "$@"
   else node history/verify-130.mjs inspect "$@"
   fi
   ;;
 *) echo "usage: bash field/local.sh [check | full | status | inspect ID ...]" >&2; exit 2 ;;
esac
