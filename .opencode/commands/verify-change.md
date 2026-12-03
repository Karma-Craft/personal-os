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
   safe checks. Wait for its report. Never pass a prior child session ID.
   A missing, failed, or unavailable child makes the result INCOMPLETE.
3. Obtain a fixed base and head as full commit SHAs and the complete
   `git diff --no-ext-diff --no-renames BASE HEAD`, including all changed files.
   Check that the working tree used for context matches head for reviewed
   paths, including staged and untracked content. If the work is not committed
   or cannot be represented completely by those SHAs, stop and ask the user
   for a suitable snapshot; do not commit it yourself. Record the exact SHAs
   and diff. Do not call a truncated diff complete.
4. Launch fresh `change-standards-reviewer` and `change-spec-reviewer` children
   independently, each with the same complete fixed diff, both SHAs, the
   actual spec, applicable instructions and context needed to review. Do not
   give either the other's findings. Their permissions deny shell, edits,
   execute, MCP and delegation, so they cannot obtain a Git diff themselves.
   Wait for both reports. If either cannot access sufficient context, fails,
   is unavailable, or reports incomplete, mark the result INCOMPLETE.
5. If fixes are requested or authorized, launch at most one fresh
   `change-fixer` with only the selected findings, exact scope and checks; wait
   for its report. Never reuse a child session. A fix changes the review target:
   obtain a new committed head against the same base, then repeat steps 3–4
   exactly once with fresh reviewers. If a new snapshot cannot be obtained, stop
   INCOMPLETE. After that re-review, stop and escalate any remaining findings
   to the human; do not start another fix pass or review cycle.
6. Run applicable safe project Checks independently of the agents. For changes
   affecting `apps/vault-access`, run `moon run vault-access:format`,
   `moon run vault-access:lint`, and `moon run vault-access:test` from the
   repository root. The project is a lexical vault-access slice, not a full
   Obsidian MCP. For other affected projects inspect their `moon.yml` and run
   applicable checks; report any not run and why. Never run an Operation as a
   Check. Record each command, exit status and relevant output.
7. Recheck the base and head SHAs and the complete diff and confirm reviewed
   paths still match head. If anything changed, stop INCOMPLETE and escalate
   rather than starting another review cycle. Report spec, SHAs, diff evidence,
   both child reports and findings, commands and results, gaps, and whether
   the review is complete. Missing or failed checks or reviews are INCOMPLETE;
   human review is required in all cases. Deterministic CI remains independent:
   these agents do not gate or replace it. Do not push or merge.
