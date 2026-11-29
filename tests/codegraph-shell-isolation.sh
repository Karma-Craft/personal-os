#!/usr/bin/env bash
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/home"
cd "$tmp"
for var in "${!GIT_@}"; do unset "$var"; done

# Start without template files so an accidental re-init is observable.
env -i PATH="$PATH" HOME="$tmp/home" git init -q --template= caller
cd caller
printf 'caller data\n' > sample.py
env -i PATH="$PATH" HOME="$tmp/home" git add sample.py
cp -R . "$tmp/before"
status=0
GIT_DIR="$PWD/.git" GIT_WORK_TREE="$PWD" bash "$root/tests/codegraph-shell.sh" || status=$?
diff -r "$tmp/before" .
exit "$status"
