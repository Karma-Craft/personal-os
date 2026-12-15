#!/usr/bin/env bash
# Runs `npm ci` in <dir> unless its node_modules is current.
#
#   scripts/npm-install-if-stale.sh <dir>
#
# npm writes node_modules/.package-lock.json last, so it is newer than both
# manifests only after a complete install of the current lockfile. A missing
# or older marker means node_modules is missing, partial or stale.
#
# Concurrent runs for one <dir> (two Moon tasks, say) take turns through a
# lock directory, because mkdir is atomic and works on macOS, which has no
# flock. The lock holds the owner's pid, so a lock left by a killed run is
# taken over rather than waited on forever.
set -euo pipefail

if [[ $# -ne 1 ]]; then
  echo "usage: $0 <dir>" >&2
  exit 64
fi

dir="$(cd "$1" && pwd)"
marker="$dir/node_modules/.package-lock.json"

is_current() {
  [[ -f "$marker" && "$marker" -nt "$dir/package.json" && "$marker" -nt "$dir/package-lock.json" ]]
}

if is_current; then
  exit 0
fi

lock="${TMPDIR:-/tmp}"
lock="${lock%/}/npm-install-if-stale.$(printf '%s' "$dir" | cksum | cut -d ' ' -f 1).lock"
timeout_s=600
waited_ds=0   # tenths of a second spent waiting
no_pid_ds=0   # of those, how long the lock has had no pid

until mkdir "$lock" 2>/dev/null; do
  owner="$(cat "$lock/pid" 2>/dev/null || true)"
  if [[ -n "$owner" ]]; then no_pid_ds=0; else no_pid_ds=$((no_pid_ds + 1)); fi
  # Stale: the owner is gone, or it died between mkdir and writing its pid.
  if { [[ -n "$owner" ]] && ! kill -0 "$owner" 2>/dev/null; } || ((no_pid_ds > 50)); then
    # mv is atomic, so only one waiter removes a given stale lock. Recheck the
    # owner first, in case another waiter has just replaced the lock.
    stale="$lock.stale.$$"
    if [[ "$(cat "$lock/pid" 2>/dev/null || true)" == "$owner" ]] &&
      mv "$lock" "$stale" 2>/dev/null; then
      rm -rf "$stale"
    fi
    no_pid_ds=0
    continue
  fi
  if ((waited_ds >= timeout_s * 10)); then
    echo "error: another install of $dir (pid ${owner:-unknown}) still holds $lock after ${timeout_s}s." >&2
    echo "If no npm install is running, remove $lock and try again." >&2
    exit 75
  fi
  sleep 0.1
  waited_ds=$((waited_ds + 1))
done
trap 'rm -rf "$lock"' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
echo "$$" >"$lock/pid"

# The previous holder may have just installed the same lockfile.
if is_current; then
  exit 0
fi

cd "$dir"
npm ci --no-audit --no-fund
