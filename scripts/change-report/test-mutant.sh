#!/usr/bin/env bash
# Mutator runs this for each change it tries. Its working directory is the
# project, with the change in $MUTANT_FILE.
#
# Mutator gives each worker a tree of symlinks with one real file: the changed
# one. A test that reaches that file through a resolved path would run the
# original instead, and every change would look unnoticed. So run the tests in
# the worker's own full copy of the commit, with only that file replaced.
set -euo pipefail

# Mutator's first run, outside any worker, has no change and can share a copy.
worker=0
in_worker='/mutation-workers/run-[^/]+/worker-([0-9]+)'
if [[ "$PWD" =~ $in_worker ]]; then worker="${BASH_REMATCH[1]}"; fi
project="$MUTANT_COPIES/$worker/$MUTANT_PROJECT"

# Mutator takes any failure for a noticed change. Tell tools.ts that this one
# is not, by removing a file: that works on a full disk too.
trap 'rm -f "$MUTANT_COPIES/intact"' ERR
cp "$MUTANT_FILE" "$project/$MUTANT_FILE"
# Python trusts bytecode made in the same second from a source of the same size.
rm -rf "$(dirname "$project/$MUTANT_FILE")/__pycache__"
log="$MUTANT_COPIES/$worker.log"
: >"$log"
cd "$project"
trap - ERR

# Through a file: Mutator reads until its pipe closes, and a process that a
# test detached would hold it open.
status=0
bash -c "$MUTANT_TEST" >"$log" 2>&1 || status=$?
cat "$log"
# Mutator made this process group for one run. End whatever the tests left in it.
trap '' TERM
kill -TERM 0
exit "$status"
