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
  pre-commit)
    # Staged and modified: `git commit -a` and `git commit <paths>` stage into a
    # temporary index that Moon's staged status does not see.
    # Git's variables stay set here: GIT_INDEX_FILE names the index being
    # committed, and without it Git commands would read the old one. GIT_DIR is
    # also set in a linked worktree, so a `format` task must not run Git against
    # another repository.
    # The link check runs on every commit: deleting or renaming any file can
    # break a Markdown link, so it has no useful affected set.
    in_devenv bash -c 'python3 -I scripts/check_links.py &&
      exec moon run :format --affected=local --status=staged --status=modified --cache off'
    ;;
  pre-push)
    # Git exports repo-local variables such as GIT_DIR to hooks (always in a
    # linked worktree). The tests create throwaway repos and would act on this
    # one instead, so drop them; Git rediscovers the repo from the working
    # directory. pre-commit keeps them; see above.
    # shellcheck disable=SC2046 # one variable name per word is intended
    unset $(git rev-parse --local-env-vars)
    require_clean_tree
    # The report shows findings without failing. It fails, and stops the push,
    # only when it could not run. See docs/advisory-checks.md.
    in_devenv bash -c 'python3 -I scripts/check_links.py && moon run :format :lint :test && exec bash scripts/change-report.sh'
    ;;
  *)
    echo "hooks: unknown hook '$hook'" >&2
    exit 2
    ;;
esac
