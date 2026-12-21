---
status: accepted
date: "2026-12-18"
---

# Gate changes with local Git hooks, not CI

Moon's pre-commit and pre-push hooks run the `format`, `lint` and `test` Checks, and the repository has no CI workflow. The owner is the only engineer, so there is no one else's unchecked push to catch, and CI's Nix and Cachix bootstrap, macOS leg and pinned-action upkeep cost more than they returned. Moon installs the hooks itself (`vcs.sync: true`), so a fresh checkout gets them.

## Considered options

- **Keep one small CI job:** a clean-environment backstop that also catches skipped hooks, at the price of the bootstrap and action pins. Revisit if a second contributor appears or a skipped hook ships a bug.
- **Keep the 30-path PR limit:** it protects reviewers, and there is no reviewer.

## Consequences

- `--no-verify`, a checkout that never entered `devenv shell`, or a branch that predates the hooks bypasses every Check. Commits from a plain shell are still checked, because the hooks enter devenv themselves.
- Nothing verifies the repository on a clean machine or on macOS.
- Reintroducing CI means restoring the removed workflow and its helper scripts from Git history.
