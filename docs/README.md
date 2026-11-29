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
access. These model-free Checks are local and advisory, not CI gates.

From a `devenv shell`, run the disposable Python fixture's normal test command
and export its coverage before analyzing it:

```sh
cd fixtures/report-checks
rm -f .coverage target/coverage/python/lcov.info
mkdir -p target/coverage/python
coverage run --source=. -m unittest &&
  coverage lcov -o target/coverage/python/lcov.info &&
  test -s target/coverage/python/lcov.info &&
  grep -q '^SF:.*example.py$' target/coverage/python/lcov.info &&
  crapper --use-existing-coverage example.py &&
  dryer example.py
```

Stop if the test, export, report verification, or either tool fails; do not
interpret an old snapshot. In particular, Crapper's default coverage mode can
install dependencies or treat failed/missing coverage as 0% and still emit a
snapshot. Always verify a fresh report from the project's own tests before
using `--use-existing-coverage`; the example's path and content check is
specific to this fixture. The successful commands replace ignored
`fixtures/report-checks/.metrics/crap.edn` and
`fixtures/report-checks/.metrics/dry.edn`; coverage data is ignored under
`fixtures/report-checks/target/` and `.coverage`. Do not commit reports.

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
