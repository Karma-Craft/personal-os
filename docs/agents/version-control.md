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

Use the [pull request template](../../.github/pull_request_template.md). Include the Multica issue key in the draft PR, share its URL with the owner, and move the issue to In Review when the PR is ready.
