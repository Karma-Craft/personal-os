# Contributor guide

Start with [onboarding](../README.md), the [application placement
rules](../apps/README.md), and the [library interface and reuse
rules](../libs/README.md). Keep architecture and workflow documentation here;
documentation is not a discoverable moon project.

## Ownership and dependency edges

Native manifests remain authoritative for project dependencies and commands.
Moon owns discovery, graph relationships, and orchestration; do not copy native
configuration into moon or wrap every native command. Supply explicit missing
cross-project build and test edges in moon when native configuration cannot
expose them.

Pin environment tools in devenv without duplicating their versions in another
manager. The root npm lockfile pins CodeGraph, installed using devenv's npm.
Shared development tools do not require shared application runtimes.

Future acceptance, not fixture projects today:

- When the first real project is added with its `moon.yml` marker, verify
  `moon projects` discovers exactly its new entry once.
- At the first real cross-project dependency, verify that changing the
  dependency's contract selects its real consumer's relevant Checks and excludes
  an unrelated project when one is available.

## Checks, Operations, and caching

Use the root [glossary](../GLOSSARY.md). A **Check** may use temporary or disposable
data but must not deploy, publish, deliver, or mutate live systems or real
personal data, including through transitive dependencies. An **Operation**
performs such live actions, requires explicit invocation, and must never be a
dependency of a Check. Review the whole dependency chain, not just a task's name.

Cache only tasks whose relevant inputs explain the result and whose outputs are
safe to restore. Never cache live status. This scaffold adds no cache
configuration; assess inputs and outputs before enabling caching for a future
task.

### Local advisory reports

The devenv pins [Crapper](https://github.com/unclebob/crapper) and
[Dryer](https://github.com/unclebob/dryer) by source revision. Nix supplies
their parser bundle; the packages remove upstream's runtime parser download
and do not use the upstream virtualenv installers. Bootstrap may need network
access. These model-free Checks are local and advisory, not CI gates. The
default devenv shell does not include the report tools or fixture runtime.
The pinned parser bundle does not support Intel macOS (`x86_64-darwin`).

From the repo root, enter `devenv --profile reports shell`. Run the fixture's
normal tests and both reports in a temporary copy of its two Python files:

```sh
(
  set -e
  cd fixtures/report-checks
  fixture=$PWD
  rm -f .metrics/crap.edn .metrics/dry.edn
  run=$(mktemp -d)
  trap 'rm -rf "$run"' EXIT
  cp example.py test_example.py "$run/"
  cd "$run"
  mkdir -p target/coverage/python
  coverage run --source=. -m unittest
  coverage lcov -o target/coverage/python/lcov.info
  test -s target/coverage/python/lcov.info
  grep -q '^SF:.*example\.py$' target/coverage/python/lcov.info
  crapper --use-existing-coverage example.py
  test -s .metrics/crap.edn
  dryer example.py
  test -s .metrics/dry.edn
  mkdir -p "$fixture/.metrics"
  cp .metrics/crap.edn .metrics/dry.edn "$fixture/.metrics/"
)
```

Crapper can also read `coverage/**/lcov.info`; the temporary copy isolates it
from stale reports without deleting any existing fixture coverage. Crapper's
default coverage mode can install dependencies or treat failed/missing
coverage as 0% and still emit a snapshot. Always verify fresh coverage from
the project's own tests before using `--use-existing-coverage`; the LCOV
path and content check above is specific to this fixture.

The recipe clears both old snapshots first and copies back the new, nonempty
reports only after both tools succeed. `No source files to analyze` is a
failed run even if the tool exits zero: it does not recreate the snapshot.
Inspect the ignored reports in `fixtures/report-checks/.metrics/` only after
the recipe succeeds. Do not commit reports.

`risk` is deliberately complex and barely tested; `invoice` and `receipt`
are deliberate duplicates. A standards reviewer should inspect the source and
tests: CRAP combines complexity and coverage, not correctness, and Dryer
reports structural candidates, not necessarily inappropriate duplication.
Findings are not failed runs. The commands above omit Crapper's optional
failure threshold; nonzero exit, diagnostics, or missing reports require
investigation rather than interpretation as findings.

Try these reports on the first suitable real module before deciding whether
thresholds make sense. The existing `setup-shell.sh` is not a supported source
language; no real module is available yet.

## Safe Git boundary

Track software, documentation, lockfiles, nonsecret configuration, and invented
fixtures, even when their domain resembles personal data. Never commit real
personal records, exports, credentials, machine-local state, or caches, even to
this private repository.

Prefer keeping sensitive material outside the checkout. If local work needs it
inside, use the ignored root directories `personal-data/`, `exports/`,
`credentials/`, `secrets/`, or `local/`, not directories containing software.
Environment secrets in `.env` and `.env.*` are ignored; only nonsecret
`.env.example` and `.env.*.example` templates are eligible for tracking.

The [.gitignore](../.gitignore) excludes those locations, `/.devenv/`,
`/.moon/cache/`, dependency installations, and common tool caches without
blanket-ignoring data, fixtures, configuration, or lockfiles. Ignore rules are
not a security scanner and do not untrack files already committed. Review
`git status`, the staged diff, and `git check-ignore -v <path>` before committing;
never force-add sensitive material. Place new machine-local artifacts behind
an appropriately narrow ignore rule.
