# Local advisory reports

The devenv pins [Crapper](https://github.com/unclebob/crapper),
[Dryer](https://github.com/unclebob/dryer), and
[Mutator](https://github.com/unclebob/mutator) by source revision. Nix supplies
the parser bundle and the Crapper module that Mutator imports. The packages
remove Crapper and Dryer's runtime parser download and skip the upstream
virtualenv installers. Bootstrap may need network access; the fixture Checks
then run without dependency installs, downloads, models, or live services.
They are advisory, not CI gates. The default devenv shell does not include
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

## Rust advisory Check

```sh
devenv --profile reports shell -- bash scripts/rust-reports.sh
devenv --profile reports shell -- python3 -m unittest discover -s scripts/tests -p test_rust_reports.py
```

The Check copies only the reviewed `apps/vault-access` manifest, lockfile,
source and tests into a new temporary directory. It does not copy Cargo config,
credentials, a vault, previous reports, or build artifacts. The reviewed tests
exercise lexical path validation and do not access a vault or service. Input
digests deliberately stop the Check if any of those files change: review the
new code, tests, dependencies, build behavior and local writes for safety before
updating them. Mutator's worker overlays symlink files only within that copy.
The tools start with an empty temporary home and Cargo home, and no inherited
environment except the trusted profile's `PATH`. The script checks the physical
temporary project directory and each ancestor for `.cargo/config` and
`.cargo/config.toml` before running Cargo. Run on a trusted host and do not
concurrently change the inputs or temporary ancestors. This is not a sandbox:
it does not enforce filesystem or network isolation. Bootstrap may download
Nix packages, but the Check does not install runtime dependencies. The locked
Nix profile supplies cargo-llvm-cov and LLVM tools matching the Rust compiler.

Native `cargo llvm-cov --offline --locked` runs the tests in the new copy.
The script keeps the `src/lib.rs` LCOV record, checks it has valid line data
and at least one hit, then passes it to Crapper and Mutator through
`--use-existing-coverage`. Mutator uses `cargo test --offline --locked`.
Exit 3 (survivors) is advisory; exit 2 (baseline or worker failure) fails the
Check, as do other tool failures or missing reports. On success the script
prints the disposable directory, LCOV and `.metrics` paths. Inspect them there
and remove the directory when finished. Nothing is copied back to the source
tree. Reports are advisory, with no score thresholds. A mutation marked killed
may have failed to compile rather than being detected by a test assertion: Mutator
classifies any nonzero test command as killed. Review individual mutations
and test output rather than treating the score as proof of test quality.
