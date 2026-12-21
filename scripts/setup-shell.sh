#!/usr/bin/env bash
set -euo pipefail
CDPATH='' cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."

cli=./node_modules/.bin/codegraph
if [[ ! -x "$cli" ]] || ! bun -e '
  const name = "@colbymchenry/codegraph";
  process.exit(require("./node_modules/" + name + "/package.json").version
    === require("./package.json").devDependencies[name] ? 0 : 1);
' 2>/dev/null; then
  bun install --frozen-lockfile
fi

if [[ ! -f .codegraph/codegraph.db ]]; then
  # init itself does not run a watcher. Suppress its watch-disabled fallback:
  # on WSL or with NO_WATCH set, --yes would otherwise install Git sync hooks.
  CODEGRAPH_FORCE_WATCH=1 CODEGRAPH_NO_WATCH=0 CODEGRAPH_TELEMETRY=0 \
    CODEGRAPH_NO_UPDATE_CHECK=1 CODEGRAPH_DIR=.codegraph "$cli" init --yes .
fi

# Install the Git hooks so a fresh checkout is gated before its first Moon task.
moon sync vcs-hooks >/dev/null
