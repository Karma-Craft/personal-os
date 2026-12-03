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

For the planned vault server, see the [Obsidian MCP implementation
specification](designs/obsidian-vault-mcp.md).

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

See [local advisory reports](advisory-checks.md) for optional fixture Checks.

## Local verification hooks

For locally trusted code, explicitly install the optional hooks with
`python3 scripts/install_hooks.py`. The installer refuses to overwrite existing
hooks or its installed verifier; integrate existing hooks manually. It copies a
trusted verifier into the Git hooks directory, so subsequent unstaged edits to
`scripts/verify.py` cannot bypass it. To update it, review the new verifier,
remove the three installed hook files, and reinstall. The pre-commit hook runs
format Checks on the staged tree in a temporary checkout. The pre-push hook runs
format, lint, and test Checks and the 30-path limit on each pushed branch's actual
commit. Shared verification, including CI, requires every Moon project in the
snapshot to define the tasks required by that check. Moon still runs each
project's own tasks. Configure the intended PR base for each local branch:

```sh
git config --local branch.my-branch.verificationBase refs/remotes/origin/main
```

Keep that ref current. Missing or ambiguous bases and shallow history fail closed;
deletions need no base. Unnamed pushes must be performed from a named local branch.
The temporary checkout is **not a sandbox**: project checks execute code with your
user's permissions and environment. Use these hooks only for locally trusted code;
verify untrusted PRs separately in an appropriately isolated environment. Git
hooks can be bypassed and CI configuration is PR-controlled; neither provides
independent enforcement against malicious changes.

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
