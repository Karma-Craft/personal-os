#!/usr/bin/env bash
# Runs Crapper, Dryer and Mutator on the functions changed since a base commit,
# and prints what they found. See docs/advisory-checks.md.
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."

if [ -z "${DEVENV_ROOT:-}" ]; then
  # Offline, so that it never waits for a download.
  exec devenv --offline shell -- bash scripts/change-report.sh "$@"
fi
exec node scripts/change-report/main.ts "$@"
