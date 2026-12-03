# Local change verification

From the repository root in an OpenCode primary session, invoke:

```text
/verify-change Review the change from BASE_SHA to HEAD_SHA against SPEC; allowed paths: PATHS
```

Replace the placeholders with full commit SHAs, the actual request and
acceptance criteria (or a reference the coordinator can read), and the allowed
paths. For implementation, state the requested bounded task too. The command
runs in the current session and delegates to fresh role-specific children.
It requires a complete fixed diff and context from the fixed revisions. If work or
a fix is uncommitted, the coordinator pauses for the owner to supply a suitable
committed snapshot; it does not commit. It permits at most one authorized
bounded fix pass and one independent re-review, then escalates remaining
findings to the owner.

The implementer assesses documentation impact for domain terms, durable
decisions, and workflows or Checks, updating warranted docs or explaining no
change per category. Independent reviewers assess those categories against the
fixed diff and spec or standards using revision-labelled documentation context.
Missing context or assessments make the review INCOMPLETE. The report carries
the assessment and findings into PR evidence; documentation edits are not
required for every change.

For changes affecting `apps/vault-access`, the coordinator runs the Moon
`vault-access:format`, `vault-access:lint`, and `vault-access:test` Checks.
For other affected projects, it inspects their `moon.yml` and selects applicable
safe Checks. Vault-access is a lexical slice, not a complete Obsidian MCP.
Each Check runs from a fresh isolated detached worktree at the latest reviewed
head, after verifying its tracked contents and relevant inputs match that
revision. If that equality cannot be established, the Check is not run and
verification is INCOMPLETE. The coordinator preserves user files and removes
only its own temporary worktrees and directories when safe. Isolation is not a
hard sandbox: Checks and their dependencies must not perform an Operation or
destructively affect user data. Reports identify both the initial and latest
reviewed heads and the revision used for each Check.

This local workflow is advisory, not a CI gate or replacement for deterministic
CI and human review. Missing specifications, incomplete diffs, unavailable or
blocked children, failed or unrun Checks, and changed review snapshots are
reported as INCOMPLETE rather than a clean result. The reviewers cannot run
shell commands or obtain a diff themselves; the coordinator supplies it.
Implementer and fixer shell access has host authority, so their assigned scope
is an instruction, not a hard sandbox. See the
[role and evidence contract](bounded-review.md).
