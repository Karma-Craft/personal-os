#!/usr/bin/env bash
set -euo pipefail
unset CDPATH
umask 077

fail() { printf 'Advisory run failed: %s\n' "$*" >&2; exit 1; }

repo=$(cd -P -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd -P)
source=$repo/apps/vault-access
for dir in "$repo/apps" "$source" "$source/src" "$source/tests"; do
  [[ ! -L $dir && -d $dir ]] || fail "missing or symlink input directory: $dir"
done

tmp=$(cd -P -- "${TMPDIR:-/tmp}" && pwd -P)
run=$(mktemp -d "${tmp%/}/rust-advisory-XXXXXXXX")
trap 'rm -rf -- "$run"' EXIT
mkdir -p "$run/project/src" "$run/project/tests" "$run/home/cargo"
cd -P -- "$run/project"

# Cargo looks upward from its working directory even with a fresh CARGO_HOME.
dir=$PWD
while :; do
  cfg=${dir%/}/.cargo
  if [[ -L $cfg || ( -e $cfg && ( ! -d $cfg || ! -x $cfg ) ) ]]; then
    fail "cannot verify absence of inherited Cargo configuration: $cfg"
  fi
  for config in "$cfg/config" "$cfg/config.toml"; do
    [[ ! -e $config && ! -L $config ]] || fail "refusing inherited Cargo configuration: $config"
  done
  [[ $dir != / ]] || break
  dir=${dir%/*}
  dir=${dir:-/}
done

# Copy only reviewed files; hash the bytes that the tools will actually use.
while read -r expected input; do
  [[ ! -L $source/$input && -f $source/$input ]] || fail "missing or symlink input: $input"
  cp -- "$source/$input" "$input"
  actual=$(sha256sum -- "$input")
  [[ ${actual%% *} == "$expected" ]] || fail "input changed; review safety before updating digest: $input"
done <<'INPUTS'
8d3cec9389775cfc5d9ad194d34c74a02f5a9f5e463335ba017abe752afb3b5f  Cargo.toml
92ebf71b4df79e11cfdd9c2225bcfbe7cc53eb336587491c9a265f18e75de86e  Cargo.lock
569ddd3b03689b9fb14988833b62ae88fc3b5fff2702372c691d8d8fed911efc  src/lib.rs
f80f55f01b1ddbd51e8c4de49620ab1b344c95aa466bdfbe01c8d0d1c532652b  src/main.rs
8008ef4a81b938a6b54a87f36cea59b3308e039ae4430162af0689e179a54002  tests/path_validation.rs
INPUTS

llvm_cov=$(command -v llvm-cov) || fail 'llvm-cov not found; use the reports profile'
llvm_profdata=$(command -v llvm-profdata) || fail 'llvm-profdata not found; use the reports profile'
tool() {
  env -i PATH="$PATH" HOME="$run/home" CARGO_HOME="$run/home/cargo" TMPDIR="$run" \
    LLVM_COV="$llvm_cov" LLVM_PROFDATA="$llvm_profdata" "$@"
}
evidence() { [[ ! -L $1 && -f $1 && -s $1 ]] || fail "missing or unusable evidence: $1"; }

coverage=target/coverage/rust/lcov.info
mkdir -p "${coverage%/*}"
tool cargo llvm-cov --offline --locked --lcov --output-path "$run/native.lcov"
evidence "$run/native.lcov"

# Keep only the exact target record. Unrelated records cannot shadow it in the
# advisory tools' path lookup. Check the line data those tools depend on.
LC_ALL=C TARGET_SF="$PWD/src/lib.rs" awk '
  FILENAME == ARGV[1] { source_lines++; next }
  /^[[:space:]]|[[:space:]]$/ { bad = 1; exit }
  /^SF:/ {
    if (record_open) { bad = 1; exit }
    record_open = 1
    active = ($0 == "SF:" ENVIRON["TARGET_SF"] || $0 == "SF:src/lib.rs")
    if (active && ++records > 1) { bad = 1; exit }
  }
  active {
    if (/^DA:/) {
      if ($0 !~ /^DA:[0-9]+,[0-9]+(,[^,[:space:]]+)?$/) { bad = 1; exit }
      split(substr($0, 4), fields, ",")
      line = fields[1] + 0
      if (line < 1 || line > source_lines || seen[line]++) { bad = 1; exit }
      if (fields[2] + 0 > 0) hit = 1
    }
    print
  }
  /^end_of_record$/ { record_open = active = 0 }
  END { exit (bad || record_open || !hit) }
' src/lib.rs "$run/native.lcov" > "$coverage" || fail 'unusable LCOV for src/lib.rs'

tool crapper --use-existing-coverage src/lib.rs
tool dryer src/lib.rs
[[ ! -L .metrics ]] || fail 'symlink report directory: .metrics'
evidence .metrics/crap.edn
evidence .metrics/dry.edn
status=0
tool mutator --use-existing-coverage --max-workers 1 \
  --test-command 'cargo test --offline --locked' src/lib.rs || status=$?
case $status in
  0|3) ;;
  *) printf 'Advisory run failed: mutator exited %s\n' "$status" >&2; exit "$status" ;;
esac
[[ ! -L .metrics && ! -L .metrics/mutate ]] || fail 'symlink mutation report directory'
evidence .metrics/mutate/vault_access.edn

trap - EXIT
printf 'Advisory reports: %s/.metrics\nCoverage: %s/%s\nDisposable copy: %s\n' \
  "$PWD" "$PWD" "$coverage" "$run"
