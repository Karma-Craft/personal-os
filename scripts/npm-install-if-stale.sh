#!/usr/bin/env bash
# Runs `npm ci` in <dir> unless its node_modules is current.
#
#   scripts/npm-install-if-stale.sh <dir>
#
# npm writes node_modules/.package-lock.json last, so it is newer than both
# manifests only after a complete install of the current lockfile. A missing
# or older marker means node_modules is missing, partial or stale.
set -euo pipefail

if [[ $# -ne 1 ]]; then
  echo "usage: $0 <dir>" >&2
  exit 64
fi

dir="$1"
marker="$dir/node_modules/.package-lock.json"

if [[ -f "$marker" && "$marker" -nt "$dir/package.json" && "$marker" -nt "$dir/package-lock.json" ]]; then
  exit 0
fi

cd "$dir"
exec npm ci --no-audit --no-fund
