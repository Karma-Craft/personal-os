#!/usr/bin/env bash
# Pre-push guard. The pre-push Checks test the working tree, but Git pushes
# commits, so uncommitted edits could make a broken commit look green.
set -euo pipefail
if [ -n "$(git status --porcelain)" ]; then
  echo "pre-push: the working tree has uncommitted or untracked changes." >&2
  echo "The Checks would test those files, not the commit being pushed." >&2
  echo "Commit or stash them (git stash -u), then push again." >&2
  exit 1
fi
