#!/usr/bin/env bash
# The one place that defines what each Git hook does. .moon/workspace.yml
# calls it as `hook.sh <pre-commit|pre-push>`.
set -euo pipefail
hook="${1:?usage: hook.sh pre-commit|pre-push}"

# Run a command inside the devenv toolchain: directly when already in
# `devenv shell` (DEVENV_ROOT is set), otherwise by entering devenv for it.
# A bare `moon` on PATH is not enough: the Checks also need cargo, oxfmt, bun
# and shellcheck from devenv.
in_devenv() {
  if [ -n "${DEVENV_ROOT:-}" ]; then
    exec "$@"
  fi
  if ! command -v devenv >/dev/null 2>&1; then
    echo "hooks: not in devenv shell and devenv is not on PATH." >&2
    echo "Commit and push from \`devenv shell\`, or install devenv." >&2
    exit 1
  fi
  exec devenv shell -- "$@"
}

# The pre-push Checks test the working tree, but Git pushes commits, so
# uncommitted edits could make a broken commit look green.
require_clean_tree() {
  if [ -z "$(git status --porcelain)" ]; then
    return 0
  fi
  echo "pre-push: the working tree has uncommitted or untracked changes." >&2
  echo "The Checks would test those files, not the commit being pushed." >&2
  echo "Commit or stash them (git stash -u), then push again." >&2
  exit 1
}

case "$hook" in
  pre-commit) in_devenv moon run :format --affected=local --status=staged --cache off ;;
  pre-push)
    require_clean_tree
    in_devenv moon run :format :lint :test
    ;;
  *)
    echo "hooks: unknown hook '$hook'" >&2
    exit 2
    ;;
esac
