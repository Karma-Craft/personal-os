# Local change verification

In an OpenCode primary session with a trusted workflow definition, invoke:

```text
/verify-change Review the change in REPO from BASE_SHA to HEAD_SHA against SPEC; allowed paths: PATHS
```

Replace the placeholders with the absolute repository root, full commit SHAs,
the actual request and acceptance criteria (or a reference the coordinator can
read), and the allowed paths. For implementation, state the requested bounded
task too. The command runs in the current session and delegates to fresh
role-specific children.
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

## Fixed evidence procedure

Use an owner-approved, independently reviewed copy of `review_evidence.py`.
Set `trusted_helper` to its absolute path outside the reviewed checkout (for
example, a provisioned copy from a known, reviewed revision). Confirm its
provenance and resolved location before executing it; do not use the helper
from the current checkout or extract it from an unreviewed revision. Use the
same trusted copy for capture and verification, and record its provenance.
Set `repo` to the absolute root of the owner-designated repository; do not
infer it from the helper location or the current directory.

If the change first introduces the helper or trusted workflow definition, have
the owner arrange independent review and provision a trusted copy before using
it. Without one, report INCOMPLETE and request independent manual review; the
candidate cannot supply its own trust.

Use Python 3 and Git 2.45 or newer. The helper uses fixed-tree attributes and
disables lazy fetching; required objects must already exist locally. It rejects
a local `info/attributes` override (also in a linked worktree's common Git
directory) and Git config overrides for `diff.<driver>.binary`, `.algorithm`,
`.funcname`, and `.xfuncname`, including those from active config includes.
Either fails capture and verification as INCOMPLETE without modifying the
overrides or reporting config entries. Tracked `.gitattributes` still apply;
external diff and text conversion are disabled. Keep repository metadata and
applicable Git config stable during capture and verification. Run the helper
from a trusted directory with shell tools, not command-template shell
interpolation. Put `bundle` in a new temporary directory you own and keep it
local.

```sh
python3 -I "$trusted_helper" --repo "$repo" "$base" "$head" \
  --context "${head}:AGENTS.md" --context "${head}:GLOSSARY.md" > "$bundle"
python3 -I "$trusted_helper" --repo "$repo" "$base" "$head" \
  --context "${head}:AGENTS.md" --context "${head}:GLOSSARY.md" --verify "$bundle"
```

Replace the example context list with the files applicable to the change,
including base-version files when historical context is needed. Search the
fixed trees for additional instructions and verify absent files there (for
example, with `git ls-tree` at the full SHA). A selected but missing context
file is an error. Pass the same repository, SHA, and context arguments when
capturing and verifying. Use the full `diff`, `base`, `head`, and `context` from
the bundle in both handoffs. Use `binary_paths` to identify changes needing
revision-labelled before/after content or equivalent reviewable evidence. Do
not treat Git's binary markers as that evidence.

Verify the bundle before handing off and again before reporting. If reviewers
need additional context, regenerate with the expanded list and verify again.
The helper detects missing or mismatched mechanical evidence; it cannot
establish that context selection is sufficient, that a tool or handoff did not
truncate the evidence, or that either review was sound. Check those separately.
If a bundle cannot be made or read in full, or supplemental evidence cannot be
verified, report INCOMPLETE.

## Isolated Checks

For changes affecting `apps/vault-access`, the coordinator runs the Moon
`vault-access:format`, `vault-access:lint`, and `vault-access:test` Checks.
For other affected projects, it inspects their `moon.yml` and selects applicable
safe Checks. Vault-access is a lexical slice, not a complete Obsidian MCP.
Run each Check from the root of a fresh detached worktree at the latest
reviewed head in a new temporary directory. Verify HEAD and tracked contents,
and ensure no pre-existing untracked or ignored files can affect the Check.
Account for submodules, generated inputs, and checkout filters when relevant.
If required inputs cannot be established as matching the revision, do not run
the Check; report INCOMPLETE. Inspect the Check and its dependencies before
running: isolation is not a sandbox, and a Check must not perform an Operation
or destructively affect user data. Preserve user files and worktrees; remove
only the temporary ones created by this run when safe. Record each command,
checked SHA, exit status, relevant output, and any external setup.

Run the [change report](../advisory-checks.md) on the reviewed head too, as the
[review contract](bounded-review.md#change-report) says. In a new worktree, run
`bun install --frozen-lockfile` first. When the reviewed change edits
`scripts/change-report.sh` or `scripts/change-report/`, say so in the report: it
then reviews itself.

## Limits

This local workflow is advisory, not a replacement for the Git hooks or human
review. Missing specifications, incomplete diffs, unavailable or
blocked children, failed or unrun Checks, and changed review snapshots are
reported as INCOMPLETE rather than a clean result. The reviewers cannot run
shell commands or obtain a diff themselves; the coordinator supplies it.
Implementer and fixer shell commands use OpenCode's `ask` policy and run with
host authority. A matching saved project approval may satisfy `ask` without a
new prompt. Run only inspected, relevant safe Checks regardless of whether
OpenCode prompts. The allowed edit scope is an instruction, not a hard
sandbox. See the [role and evidence contract](bounded-review.md).
