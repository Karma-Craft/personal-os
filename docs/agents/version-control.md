# Version control

## Commits

Use [Conventional Commits 1.0.0](https://www.conventionalcommits.org/en/v1.0.0/):
`type(optional-scope): short description`. Use `!` after the type or scope
and/or a `BREAKING CHANGE:` footer to identify a breaking change:

```text
feat(api)!: remove the legacy endpoint

BREAKING CHANGE: clients must use the new endpoint.
```

Keep commits atomic: each should represent one coherent, reviewable change.
For example, commit a workspace configuration change as
`build(workspace): opt in projects by marker` and a separate documentation
change as `docs: explain project setup`, rather than bundling them together.

## Branches

Use short-lived, descriptive branches for focused work. Base ordinary work on
the intended integration branch and target that same branch in the pull request.
For related child tickets, branch from the parent integration branch and target it
for review; merge the integration branch into its own base when the combined
work is ready. For example, a child branch `scaffold/mit-74` can use
`scaffold/mit-73` as its base and PR target, while `scaffold/mit-73` targets
`main`.

## Pull requests

1. **Verify locally.** In `devenv shell`, run applicable existing moon tasks or
   [project Checks](../README.md#checks-operations-and-caching). Get separate,
   independent reviews for spec compliance and repository standards. Before
   each push, make sure local verification passes and both reviews clear the
   exact commit you will push. If it changes, repeat verification and both reviews.
2. **Open a draft.** Push only your feature branch; never push directly to
   `main`, force-push, or bypass protections. Open a draft in GitHub (UI or
   `gh`) using the [PR template](../../.github/pull_request_template.md). Include
   the Multica issue key, apply the `agent-review` label, and share the draft
   URL with the owner immediately.
3. **Hand off for review.** GitHub is the source of truth for check results.
   Keep or return the PR to draft if checks are pending, failing, or absent.
   Mark it ready only when GitHub shows green checks for the current head and
   no blockers remain. Link the PR on the [Multica issue](issue-tracker.md) and
   move the issue to **In Review** once the PR is ready. Address review
   feedback when requested. Only the owner merges.

Use the existing tools; do not add a Python harness, hooks, webhooks, retry
loops, or a separate store for workflow state.
