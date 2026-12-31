# Contributor guide

Start with [onboarding](../README.md), the [application placement
rules](../apps/README.md), and the [library interface and reuse
rules](../libs/README.md). Keep architecture and workflow documentation here;
documentation is not a discoverable moon project.

See [OpenCode skills](agents/opencode-skills.md) for the optional workflow, vendor
provenance, and clean-clone Check.

For implementation self-verification and independent change review, see the
[bounded review roles and evidence contract](agents/bounded-review.md).
For the local OpenCode command, see [change verification](agents/verify-change.md).

For vault sync and the planned vault MCP server, see the [Obsidian vault sync
and MCP design](designs/obsidian-vault-mcp.md).
For the daily vault backup to a second S3 bucket, see the
[obsidian-backup runbook](../infra/obsidian-backup/README.md).
For the planned always-on OpenCode host, see the [OpenCode remote host design](designs/opencode-remote-host.md)
and, for its AWS setup and recovery, the [opencode-host runbook](../infra/opencode-host/README.md).

Design docs live in `docs/designs/`. Durable decisions live as ADRs in
[`docs/adr/`](adr/), and domain terms in the root [glossary](../GLOSSARY.md).

## Ownership and dependency edges

Native manifests remain authoritative for project dependencies and commands.
Moon owns discovery, graph relationships, and orchestration; do not copy native
configuration into moon or wrap every native command. Supply explicit missing
cross-project build and test edges in moon when native configuration cannot
expose them.

Pin environment tools in devenv without duplicating their versions in another
manager. The root `bun.lock` pins CodeGraph and the JS workspaces' tools, installed
using devenv's Bun.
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
safe to restore. Never cache live status. Assess inputs and outputs before
enabling caching for another task.

See the [change report](advisory-checks.md) for what the tools say about changed code.

## Local verification hooks

The first interactive `devenv shell` in a checkout installs the hooks
(`scripts/install-hooks.sh`), and `vcs.sync: true` in `.moon/workspace.yml`
makes every Moon task install or refresh them, including after a hook command
changes. A fresh clone has no hooks until one of those runs. Moon sets
`core.hooksPath` to the checkout's `.moon/hooks` directory. They are the
repository's only gate: there is no CI. Record any existing hook path before you
first enter the shell, and do not install over custom or legacy file hooks
without first migrating them:

```sh
git config --show-origin --show-scope --get-all core.hooksPath
git rev-parse --git-path hooks
```

What each hook runs is defined in [`scripts/hook.sh`](../scripts/hook.sh); the
Moon wiring is in `.moon/workspace.yml`. Read those for behavior. Caveats the
scripts can't state:

- **Working tree, not staged contents:** pre-commit picks the affected
  `format` tasks from staged and modified paths (modified covers
  `git commit -a`, whose temporary index Moon does not see), and those tasks
  read the working tree. A partially staged file can pass while its staged
  version is unformatted, and an unrelated unformatted edit in the same
  project blocks the commit.
- **Markdown links:** both hooks first run
  [`check_links.py`](../scripts/check_links.py) over all tracked Markdown. It
  fails on a relative link or heading anchor that does not resolve to a tracked
  file, and skips external URLs.
- **Clean tree on push:** pre-push refuses to run while the working tree has
  uncommitted or untracked changes. The Checks read the working tree, but Git
  pushes commits, so stray edits could make a broken commit pass.
- **Caching on push:** `format` and `lint` reuse Moon's cache when their
  inputs are unchanged. Every `test` task sets `cache: false`, so tests rerun
  on every push. The one exception is `change-report:test`: its many processes
  would slow every push, and only its declared inputs can change its result.
- **Change report on push:** after the Checks pass, pre-push runs the
  [change report](advisory-checks.md). Findings never stop a push; a report that
  could not run does. `CHANGE_REPORT_SECONDS=0` skips only the report.
- **Multi-ref pushes:** pre-push tests `HEAD`'s checkout, not each pushed ref.
- **Worktrees and older branches:** `core.hooksPath` is one absolute path in
  the shared Git config, so every worktree runs this checkout's hooks. A branch
  without `scripts/hook.sh` prints a notice and skips them.
- **Not checked by any hook:** Python (including `scripts/*.py` formatting),
  Markdown, JSON outside a project, and YAML (oxfmt ignores it). Only the
  `scripts` shell and test Checks and each project's own Checks run.
- **Exit 127 (`oxfmt: command not found`):** an empty `node_modules` left by a
  partial install stops Moon from reinstalling. Run `rm -rf node_modules` and
  retry.
- **Skipping:** `--no-verify`, a checkout that has not yet run a Moon task or
  entered an interactive `devenv shell`, or a branch that predates the hooks
  skips them. Run `moon run :format :lint :test` by hand before merging in those
  cases.

To opt out, set `vcs.sync: false` and run `moon sync vcs-hooks --clean` while Git
still points at Moon's hooks. This removes the generated files and unsets the
hook path Moon configured; it does not restore a setting Moon overwrote. Check
the effective path again and restore the prior setting in its original scope if
needed.

These hooks are a convenience, not a sandbox or proof of what was committed
or pushed. Run them only on code you trust; the tasks run with your permissions.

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
