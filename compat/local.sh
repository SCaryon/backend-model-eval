#!/bin/bash
# Only "live" submits a new, explicit Codex pair. No watcher or background process.
set -euo pipefail
cd "$(dirname "$0")/.."
mode="${1:-check}"
if [[ $# -gt 0 ]]; then shift; fi
case "$mode" in
  check)
    node compat/manifest.mjs check
    bash stage1/local.sh check
    node --disable-warning=ExperimentalWarning --test --test-reporter=spec compat/verify.test.mjs compat/integration.test.mjs compat/next.test.mjs
    node --disable-warning=ExperimentalWarning compat/aggregate.mjs audit
    ;;
  discover|plan|live)
    if ! command -v codex >/dev/null; then
      export PATH="/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS:$PATH"
    fi
    if [[ "$mode" == "discover" ]]; then
      node models.mjs
    else
      node compat/next.mjs "$mode" "$@"
    fi
    ;;
  *)
    echo 'Use check | discover | plan REF TARGET [LEVELS] | live NEW-BATCH REF TARGET [LEVELS]' >&2
    exit 2;;
esac
