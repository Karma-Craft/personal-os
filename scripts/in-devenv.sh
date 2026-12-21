#!/usr/bin/env bash
# Runs a command with the devenv toolchain. Git hooks call this so a commit or
# push works from any shell: it runs the command directly when `moon` is already
# on PATH (inside `devenv shell`) and enters devenv for it otherwise.
set -euo pipefail
if command -v moon >/dev/null 2>&1; then
  exec "$@"
fi
if ! command -v devenv >/dev/null 2>&1; then
  echo "hooks: neither moon nor devenv is on PATH." >&2
  echo "Commit and push from \`devenv shell\`, or install devenv." >&2
  exit 1
fi
exec devenv shell -- "$@"
