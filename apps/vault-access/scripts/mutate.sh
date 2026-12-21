#!/usr/bin/env bash
# Mutation testing for vault-access. Run it through `moon run vault-access:mutate`.
#
# Works in a throwaway copy of the crate, so Mutator's edits and reports never
# touch your working tree. Reports are copied to target/mutation/ at the end.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
run="$(mktemp -d)"
trap 'rm -rf "$run"' EXIT

cp -R "$here/Cargo.toml" "$here/Cargo.lock" "$here/src" "$here/tests" "$run/"
cd "$run"

# Mutator needs fresh coverage so it only mutates code the tests actually run.
mkdir -p target/coverage/rust
LLVM_COV="$(command -v llvm-cov)" LLVM_PROFDATA="$(command -v llvm-profdata)" \
  cargo llvm-cov --offline --locked --lcov --output-path target/coverage/rust/lcov.info

# Exit 3 means a mutant survived: a finding to read, not a failed Check.
status=0
mutator --use-existing-coverage --max-workers 1 \
  --test-command 'cargo test --offline --locked' src/lib.rs || status=$?
case "$status" in
  0 | 3) ;;
  *) exit "$status" ;;
esac

report=.metrics/mutate/vault_access.edn
test -s "$report"
mkdir -p "$here/target/mutation"
cp "$report" "$here/target/mutation/"
echo "Report: apps/vault-access/target/mutation/vault_access.edn"
[ "$status" -eq 3 ] && echo "A mutant survived: read the SURVIVED lines above." || true
