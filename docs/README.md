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
For the planned always-on OpenCode host, see the [OpenCode remote host design](designs/opencode-remote-host.md).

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
safe to restore. Never cache live status. This scaffold adds no cache
configuration; assess inputs and outputs before enabling caching for a future
task.

See [local advisory reports](advisory-checks.md) for optional fixture Checks.

## Local verification hooks

Moon installs the hooks automatically (`vcs.sync: true` in `.moon/workspace.yml`)
the first time you run a Moon task in a checkout, and sets `core.hooksPath` to
the checkout's `.moon/hooks` directory. They are the repository's only gate:
there is no CI. Record any existing hook path before the first run, and do not
install over custom or legacy file hooks without first migrating them:

```sh
git config --show-origin --show-scope --get-all core.hooksPath
git rev-parse --git-path hooks
```

Commit and push from the devenv shell so Git can find the pinned Moon and
project tools. Run `moon sync vcs-hooks` after changing the hook definitions.

- **Pre-commit:** Moon uses staged paths to select affected `format` tasks.
  Those tasks read the working tree, not the staged contents.
- **Pre-push:** Moon runs `format`, `lint`, and `test` tasks in the current
  checkout, after `scripts/require-clean-tree.sh` refuses a dirty tree, so the
  Checks see the committed files. It still tests `HEAD`'s checkout, not the
  exact commit of each ref in a multi-ref push.
- **Outside the devenv shell:** the hooks call `scripts/in-devenv.sh`, which
  enters `devenv shell` when `moon` is not on PATH. The first interactive
  `devenv shell` in a checkout installs the hooks.
- **Not checked by any hook:** Python (including `scripts/*.py` formatting),
  Markdown, JSON outside a project, and YAML (oxfmt ignores it). Only the
  `scripts` shell and test Checks and each project's own Checks run.
- **Exit 127 (`oxfmt: command not found`):** an empty `node_modules` left by a
  partial install stops Moon from reinstalling. Run `rm -rf node_modules` and
  retry.
- **Skipping:** `--no-verify`, a commit made outside the devenv shell, or a
  checkout where no Moon task has run yet skips the hooks. Run
  `moon run :format :lint :test` by hand before merging in those cases.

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
