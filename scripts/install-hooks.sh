#!/usr/bin/env bash
# Install or refresh the Git hooks. Moon does not overwrite a generated hook
# whose command changed, so remove stale ones first.
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."

hooks=.moon/hooks
if [ -d "$hooks" ] && [ .moon/workspace.yml -nt "$hooks/pre-commit" ]; then
  rm -f "$hooks/pre-commit" "$hooks/pre-push"
fi
moon sync vcs-hooks >/dev/null
