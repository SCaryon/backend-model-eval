#!/bin/bash
# Only "live" submits a new, explicit Codex pair. No watcher or background process.
set -euo pipefail
cd "$(dirname "$0")/.."
mode="${1:-check}"
if [[ $# -gt 0 ]]; then shift; fi
case "$mode" in
  check)
    if ! command -v go >/dev/null; then
      export PATH="/opt/homebrew/bin:/usr/local/go/bin:/usr/local/bin:$PATH"
    fi
    for tool in node go unzip shasum; do
      if ! command -v "$tool" >/dev/null; then
        echo "离线校验缺少 ${tool}，请检查安装和 PATH。所需版本见 compat/README.md。" >&2
        exit 2
      fi
    done
    node compat/manifest.mjs check
    bash stage1/local.sh check
    bash compat/test-probe.sh
    node --disable-warning=ExperimentalWarning --test --test-reporter=spec compat/verify.test.mjs compat/integration.test.mjs compat/next.test.mjs compat/revision.test.mjs
    node --disable-warning=ExperimentalWarning compat/aggregate.mjs audit
    if [[ -f reports/effort-102/sha256.txt ]]; then
      node compat/seal.mjs check
      node --disable-warning=ExperimentalWarning compat/results.mjs snapshot
      if [[ -d runs/shapes-102 || -d runs/retained-102 || -d runs/review-101 || -f runs/swap-102/protocol.json ]] || compgen -G 'runs/matrix-102/check-*' >/dev/null || compgen -G 'runs/matrix-102/*/probes.json' >/dev/null; then
        node compat/seal.mjs evidence
        node --disable-warning=ExperimentalWarning compat/review-101.mjs
        node --disable-warning=ExperimentalWarning compat/results.mjs audit
      else
        echo '轻量版已核验题包、提交、报告和表格。要复算底层记录，请解压 v1.2.0 完整包再执行相同命令。'
      fi
    fi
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
