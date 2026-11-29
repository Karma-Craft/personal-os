#!/usr/bin/env bash
# Local Check: use the real locked dev shell, never index the calling checkout.
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/checkout" "$tmp/home"
cd "$tmp/checkout"
cp "$root"/{devenv.nix,devenv.yaml,devenv.lock,.gitignore} .
# Git hooks and callers can export repository, index, and config overrides.
for var in "${!GIT_@}"; do unset "$var"; done
unset DEVENV_ROOT PERSONAL_OS_SKIP_CODEGRAPH NODE_OPTIONS XDG_CONFIG_HOME XDG_DATA_HOME
export HOME="$tmp/home" SHELL="$(command -v bash)"
git init -q
printf 'def first_symbol(): pass\n' > sample.py
shell() { devenv --no-tui shell "$@"; }

shell which codegraph | grep -E '^/nix/store/.*/bin/codegraph$'
shell codegraph --version
test ! -e .codegraph
PERSONAL_OS_SKIP_CODEGRAPH=1 shell <<< 'exit'
test ! -e .codegraph
shell <<< 'exit'
git check-ignore -q .codegraph/
shell codegraph query first_symbol --json | grep -F '"first_symbol"'
printf 'def replacement_symbol(): pass\n' > sample.py
shell <<< 'exit'
shell codegraph query replacement_symbol --json | grep -F '"replacement_symbol"'

# A non-directory at the index path makes the real CLI fail to initialize.
mv .codegraph "$tmp/saved-index"
touch .codegraph
shell >"$tmp/failure" 2>&1 <<< 'touch shell-still-usable; exit'
grep -F 'Warning: CodeGraph indexing failed' "$tmp/failure"
test -f shell-still-usable
