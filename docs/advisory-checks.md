# Local advisory reports

The devenv pins [Crapper](https://github.com/unclebob/crapper),
[Dryer](https://github.com/unclebob/dryer), and
[Mutator](https://github.com/unclebob/mutator) by source revision. Nix supplies
the parser bundle and the Crapper module that Mutator imports. The packages
remove Crapper and Dryer's runtime parser download and skip the upstream
virtualenv installers. Bootstrap may need network access; the fixture Checks
then run without dependency installs, downloads, models, or live services.
They are advisory, not gates. The default devenv shell does not include
the report tools or fixture runtime. The pinned parser bundle does not
support Intel macOS (`x86_64-darwin`).

From the repo root, run the fixture's normal tests and all three reports in
the same temporary copy of its two Python files. The noninteractive shell
skips interactive CodeGraph setup:

```sh
devenv --profile reports shell -- bash <<'SH'
  set -e
  cd ./fixtures/report-checks
  fixture=$PWD
  for path in .metrics .metrics/mutate .metrics/crap.edn .metrics/dry.edn .metrics/mutate/example.edn; do
    if [ -L "$path" ]; then
      echo "Refusing symlink report path: $path" >&2
      exit 1
    fi
  done
  rm -f .metrics/crap.edn .metrics/dry.edn .metrics/mutate/example.edn
  run=$(mktemp -d)
  trap 'rm -rf "$run"' EXIT
  cp example.py test_example.py "$run/"
  cd "$run"
  python -m unittest
  mkdir -p target/coverage/python
  coverage run --source=. -m unittest
  coverage lcov -o target/coverage/python/lcov.info
  test -s target/coverage/python/lcov.info
  grep -Eq '^SF:(.*/)?example\.py$' target/coverage/python/lcov.info
  crapper --use-existing-coverage example.py
  test -s .metrics/crap.edn
  dryer example.py
  test -s .metrics/dry.edn
  mutation_status=0
  mutator --use-existing-coverage --max-workers 1 \
    --test-command 'python -m unittest' example.py || mutation_status=$?
  case "$mutation_status" in
    0|3) ;;
    *) exit "$mutation_status" ;;
  esac
  test -s .metrics/mutate/example.edn
  mkdir -p "$fixture/.metrics/mutate"
  cp .metrics/crap.edn .metrics/dry.edn "$fixture/.metrics/"
  cp .metrics/mutate/example.edn "$fixture/.metrics/mutate/"
SH
```

Crapper and Mutator can also read `coverage/**/lcov.info`. The temporary
copy isolates them from stale coverage and Mutator's prior outcomes without
deleting any existing fixture coverage. Use `--use-existing-coverage` with
fresh LCOV from the normal tests: automatic coverage can install dependencies,
and Crapper can still report when coverage fails or is missing. Mutator
runs the same test command on the unmutated copy and on its workers.

The recipe rejects symlink report directories and files before clearing anything.
Do not run it concurrently with changes to those paths. It clears only the three
old report files and copies back fresh, nonempty reports only after all three
tools finish successfully. Mutator's
exit `3` means a mutant survived, not a failed Check; exit `2` means the
baseline or worker setup failed. A missing snapshot (including when no source
files are found despite exit `0`) is a failed run. Inspect `crap.edn`,
`dry.edn`, and `mutate/example.edn` under `fixtures/report-checks/.metrics/`
only after the recipe succeeds. Do not commit reports.

`risk` is deliberately complex and barely tested; `invoice` and `receipt`
are deliberate duplicates. A standards reviewer should inspect the source and
tests: CRAP combines complexity and coverage, not correctness, and Dryer
reports structural candidates, not necessarily inappropriate duplication.
Mutator changes `example.py:5` in isolation: removing the unary `-` in
`-value > 0` is killed because the test for `risk(-1)` fails. Changing `>` to
`>=` survives because the test never checks `risk(0)`. A survivor can point to
a missing assertion or be equivalent to the original; sites on uncovered
lines are not run and are not survivors. Review the changes, not just the score.
When comparing runs, ignore Mutator's `:tested-at` timestamp.

## Rust coverage Check

From the root of a fresh, disposable checkout of a trusted revision, use
the tools pinned by `devenv.lock`. The `vault-access` tests use synthetic
paths and do not need a vault, credentials, or AWS. Review the code, tests,
dependencies, and build and Cargo configuration before running changed
revisions. Use a trusted host and an environment without live data or
credentials. The checkout is not a sandbox: Cargo can inherit environment
and configuration from outside it, and `--offline` only restricts Cargo's
network access, not code it runs. Devenv bootstrap may still download packages.

```sh
devenv --profile reports shell -- bash <<'SH'
  set -e
  cd apps/vault-access
  mkdir -p target/coverage/rust
  LLVM_COV="$(command -v llvm-cov)" LLVM_PROFDATA="$(command -v llvm-profdata)" \
    cargo llvm-cov --offline --locked --lcov --output-path target/coverage/rust/lcov.info
SH
```

Inspect `apps/vault-access/target/coverage/rust/lcov.info` in the disposable
checkout after a successful run. For a terminal summary instead, omit
`--lcov --output-path target/coverage/rust/lcov.info`. This workflow does not
allowlist or hash inputs, reject symlinks, clear the environment, filter or
validate LCOV records, or check advisory tool outputs. Do not commit reports.

Crapper, Dryer, and Mutator are optional, not part of the coverage Check.
No score is a gate.

For mutation testing, run `moon run vault-access:mutate`;
[`apps/vault-access/scripts/mutate.sh`](../apps/vault-access/scripts/mutate.sh)
is the procedure. It works on a throwaway copy of the crate and copies the
report to `apps/vault-access/target/mutation/`. Mutator exit `3` means a
survivor, which the script reports without failing the task; exit `2` signals
a baseline or worker failure and fails the task. A killed mutant may have
failed to compile rather than failed an assertion.

To investigate `src/lib.rs` with Crapper and Dryer, run them from
`apps/vault-access` inside the same reports profile, after generating fresh
LCOV for Crapper:

```sh
crapper --use-existing-coverage src/lib.rs
dryer src/lib.rs
```

Inspect the Crapper and Dryer reports in `.metrics` in the disposable checkout,
then discard the checkout.
