---
status: accepted
date: "2026-12-18, 2026-12-31"
---

# Gate changes with local Git hooks, not CI

Moon's pre-commit and pre-push hooks run the `format`, `lint` and `test` Checks, and the repository has no CI workflow. The owner is the only engineer, so there is no one else's unchecked push to catch, and CI's Nix and Cachix bootstrap, macOS leg and pinned-action upkeep cost more than they returned. The first interactive `devenv shell` installs the hooks (`scripts/install-hooks.sh`), and `vcs.sync: true` makes every Moon task install or refresh them. A fresh clone has none until one of those runs.

Pre-push refuses to run while the working tree has uncommitted or untracked changes: the Checks read the working tree, but Git pushes commits, so stray edits could make a broken commit pass. Format and lint results come from Moon's cache when their inputs are unchanged; every `test` task sets `cache: false`, so tests rerun on every push.

Update 2026-12-31: after the Checks, pre-push also runs the [change report](../advisory-checks.md) on the functions the branch changed. Its findings never block, because some are false alarms and a gate would teach people to skip the hook. A report that could not run does block, so a missing report is never taken for a clean one. `change-report:test` is the one `test` task that Moon caches: it starts many processes, and only its declared inputs can change its result. The report's tools don't run on Intel Macs, so its tests fail there and a push would need `--no-verify`. Revisit if someone works on one.

## Considered options

- **Keep one small CI job:** a clean-environment backstop that also catches skipped hooks, at the price of the bootstrap and action pins. Revisit if a second contributor appears or a skipped hook ships a bug.
- **Keep the 30-path PR limit:** it protects reviewers, and there is no reviewer.

## Consequences

- `--no-verify`, a checkout that has not yet run a Moon task or entered an interactive `devenv shell`, or a branch that predates the hooks bypasses every Check. Commits from a plain shell are still checked: `scripts/hook.sh` enters devenv itself.
- Nothing verifies the repository on a clean machine or on macOS.
- Reintroducing CI means restoring the removed workflow and its helper scripts from Git history.
