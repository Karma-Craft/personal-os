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

Opt in from the locked `devenv shell`, and use that shell for commits and pushes.
Config hooks need **Git 2.54 or newer**; older Git (including clients using an
older embedded Git) may silently ignore the keys. Check `git --version` before
editing config. These hooks do not change `core.hooksPath` or replace file hooks.

**Only hooks that leave the index unchanged are supported with this setup.**
Git runs configured pre-commit hooks before the traditional pre-commit file
hook. The format Check reads a snapshot of the index when it runs; it cannot
attest to changes staged by a later hook. If an existing hook stages changes,
do not opt in without first changing that workflow to stage them before committing.

Review `scripts/verify.py` in a trusted commit and get its literal blob ID
(replace `HEAD` with that commit if needed):

```sh
git --no-replace-objects show HEAD:scripts/verify.py
git --no-replace-objects rev-parse HEAD:scripts/verify.py
```

Check the effective config for collisions before adding the two hook names:

```sh
git config get --includes --show-origin --regexp '^hook\.personal-os-verify-(commit|push)\.'
```

Only proceed if there are no matches (exit status 1). If a name is already in
use, leave it alone. Open the local config only if Git supports listing config
hooks (exit 1 here means there are no existing pre-commit hooks):

```sh
(
    status=0
    git hook list --show-scope pre-commit >/dev/null 2>&1 || status=$?
    case $status in
        0|1) git config edit --local ;;
        *) echo "Cannot list Git config hooks; use Git 2.54+ from devenv." >&2; exit 1 ;;
    esac
)
```

Add the following, replacing **both** `REVIEWED_BLOB` placeholders with the
reviewed ID:

```gitconfig
[hook "personal-os-verify-commit"]
    event = pre-commit
    command = "sh -c 'code=$(git --no-replace-objects cat-file blob \"$1\" </dev/null) && shift && exec python3 -I -c \"$code\" \"$@\"' personal-os-hook REVIEWED_BLOB pre-commit"
[hook "personal-os-verify-push"]
    event = pre-push
    command = "sh -c 'code=$(git --no-replace-objects cat-file blob \"$1\" </dev/null) && shift && exec python3 -I -c \"$code\" \"$@\"' personal-os-hook REVIEWED_BLOB pre-push"
```

Run `git hook list --show-scope pre-commit` and `git hook list --show-scope pre-push`
to confirm each configured name appears alongside any existing hooks. The
literal blob is independent of the index and working tree. Keep its reviewed
commit reachable so Git cannot prune the blob. To refresh, review the new blob
and update both IDs with `git config edit --local`. To remove, delete only the
two added sections in that editor.

The pre-commit hook runs format Checks on its staged snapshot in a temporary
checkout. The pre-push hook runs
format, lint, and test Checks and the 30-path limit on each pushed branch's actual
commit. Shared verification, including CI, requires every Moon project in the
snapshot to define the tasks required by that check. Moon still runs each
project's own tasks. Configure the intended PR base for each local branch:

```sh
git config --local branch.my-branch.verificationBase refs/remotes/origin/main
```

Keep that ref current. Missing or ambiguous bases and shallow history fail closed;
branch deletions need no base. Push from a named local branch to select its PR
base. Tag pushes are intentionally unsupported, including automatic tags and tag
deletions. For a branch-only push, omit explicit tag refspecs and use
`git push --no-follow-tags` to override `push.followTags`.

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
