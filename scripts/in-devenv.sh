#!/usr/bin/env bash
# Runs a command with the devenv toolchain. Git hooks call this so a commit or
# push works from any shell. Inside `devenv shell` (DEVENV_ROOT is set) it runs
# the command directly; otherwise it enters devenv for it. A `moon` that merely
# happens to be on PATH is not enough: the Checks also need cargo, oxfmt, bun
# and shellcheck from devenv.
set -euo pipefail
if [ -n "${DEVENV_ROOT:-}" ]; then
  exec "$@"
fi
if ! command -v devenv >/dev/null 2>&1; then
  echo "hooks: not in devenv shell and devenv is not on PATH." >&2
  echo "Commit and push from \`devenv shell\`, or install devenv." >&2
  exit 1
fi
exec devenv shell -- "$@"
