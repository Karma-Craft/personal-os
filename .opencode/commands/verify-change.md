---
description: Coordinate bounded implementation and independent fixed-diff reviews
subagent: false
---

Coordinate in this primary session: $ARGUMENTS

1. Establish the actual user request, acceptance criteria, allowed paths, and
   whether implementation or review only is requested. Obtain missing facts
   from the user; do not invent a spec. Read AGENTS.md, domain guidance and
   applicable project instructions. Preserve unrelated changes, including
   untracked files.
2. If implementation is requested, launch a fresh `change-implementer`
   subagent with the complete bounded task, spec, allowed paths, and applicable
   safe checks and require the documentation impact assessment in
   `docs/agents/bounded-review.md`. Wait for its report. Never pass a prior child session ID.
   A missing, failed, or unavailable child or missing category assessment makes
   the result INCOMPLETE. Escalate unresolved product decisions to the owner.
3. Obtain a fixed base and head as full commit SHAs and the complete
   `git diff --no-ext-diff --no-renames BASE HEAD`, including all changed files.
   Do not use working-tree files as review context. Obtain necessary repository
   context, including applicable repository instructions, from the fixed head
   with `git show HEAD:path` (using the full head SHA), and label each supplied
   file with its path and revision. Supply `GLOSSARY.md`, applicable ADRs
   and ADR criteria, and relevant workflow/Check docs; establish and report
   absence at the fixed revision where applicable. Obtain historical context from the fixed
   base when needed, likewise labelled. If the work is not committed
   or cannot be represented completely by those SHAs, stop and ask the user
   for a suitable snapshot; do not commit it yourself. Record the exact SHAs
   and diff. Do not call a truncated diff complete. Detect binary changes with
   `git diff --numstat --no-ext-diff --no-renames BASE HEAD` and inspect all
   entries marked `-`; a "Binary files differ" line is not reviewable content.
   Supply both reviewers with revision-labelled, reviewable before/after content
   or equivalent evidence sufficient to assess each binary change and its
   criteria. If this is unavailable, mark the review INCOMPLETE.
4. Launch fresh `change-standards-reviewer` and `change-spec-reviewer` children
   independently, each with the same complete fixed diff, both SHAs, the
    actual spec, revision-labelled instructions and context needed to review,
    and binary evidence. Instruct them not to read repository files directly:
    their working tree may differ from head. If they need more context, obtain
    it from the appropriate fixed revision and provide it to both reviewers;
    if it cannot be supplied completely, mark the review INCOMPLETE. Do not
    give either the other's findings. Their permissions deny file access, shell,
    edits, execute, MCP and delegation, so they cannot obtain a Git diff themselves.
    Require each reviewer to independently assess all three documentation impact
    categories against the actual diff and its review axis, identifying missing
    or incorrect docs or giving a reasoned no-change assessment per category.
    Wait for both reports. If either cannot access sufficient context, fails,
   is unavailable, omits a category assessment, or reports incomplete, mark the result INCOMPLETE.
5. If fixes are requested or authorized, launch at most one fresh
   `change-fixer` with only the selected findings, exact scope and checks, and
   require its documentation impact assessment; wait
   for its report. Never reuse a child session. A fix changes the review target:
   a missing category assessment makes the result INCOMPLETE.
   obtain a new committed head against the same base, then repeat steps 3–4
   exactly once with fresh reviewers. If a new snapshot cannot be obtained, stop
   INCOMPLETE. After that re-review, stop and escalate any remaining findings
   to the human; do not start another fix pass or review cycle.
 6. Run applicable safe project Checks independently of the agents against the
    latest reviewed head (the initial head if there was no fix). For each Check,
    create a fresh, isolated detached Git worktree at that full head SHA in a
    newly created temporary directory; run it from that worktree's root, never
    from the user's working tree. Before running it, verify the worktree HEAD
    is the reviewed SHA, tracked checkout contents match that revision, and no
    pre-existing untracked or ignored files can affect the Check. Include
    submodules, generated inputs, and checkout filters where relevant: if the
    required inputs cannot be established as matching the reviewed revision,
    do not run the Check and mark the result INCOMPLETE. Inspect the Check and
    its dependencies for safety before running; a separate worktree is not a
    hard sandbox and must not be used to justify destructive or live actions.
    Do not overwrite, clean, or remove user files or worktrees. Remove only
    temporary worktrees and directories created by this workflow when safe.
    Record the checked SHA and any necessary external dependencies or setup.
    For changes affecting `apps/vault-access`, run `moon run vault-access:format`,
   `moon run vault-access:lint`, and `moon run vault-access:test` from the
    isolated worktree root. The project is a lexical vault-access slice, not a full
   Obsidian MCP. For other affected projects inspect their `moon.yml` and run
   applicable checks; report any not run and why. Never run an Operation as a
   Check. Record each command, exit status and relevant output.
  7. Recheck the base and latest reviewed head SHAs, the complete diff, binary evidence, and
    revision-labelled context supplied to the reviewers. If the target or
    evidence changed or cannot be verified, stop INCOMPLETE and escalate
    rather than starting another review cycle. Report the spec, base, initial
    head and latest reviewed head (even if they are the same), diff evidence,
   both child reports and findings, documentation impact for each category
   (changed paths or reasoned no-change, reviewer assessments and unresolved
   decisions), commands and results, gaps, and whether
   the review is complete. Missing or failed checks or reviews are INCOMPLETE;
   human review is required in all cases. Deterministic CI remains independent:
   these agents do not gate or replace it. Carry documentation impact evidence
   into any PR draft. Do not push or merge.
