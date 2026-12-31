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
2. If requested, launch `change-implementer` with the bounded task, spec, paths,
   and safe Checks; wait for its report. Use fresh children at every handoff.
   Never share one reviewer's findings with the other. Apply the role and
   reporting contract in `docs/agents/bounded-review.md`.
3. Obtain full base/head commit SHAs and the owner-designated absolute repository
   root. If the SHAs cannot represent the requested change, ask the owner for a
   committed snapshot; do not commit it yourself. Use the fixed evidence
   procedure in `docs/agents/verify-change.md` with an owner-approved, independently
   reviewed helper outside the reviewed checkout, passing `--repo` explicitly.
   Do not execute the candidate's helper. If the trusted helper or workflow
   definition is unavailable, report INCOMPLETE and ask the owner to arrange
   independent review and provisioning before running this procedure. Record
   helper provenance and use the same copy for capture and verification. Supply
   applicable repository instructions, domain and ADR guidance, workflow/Check
   docs, and applicable binary evidence. Record relevant absences at the fixed
   revision. Never substitute working-tree context or omit truncated material.
4. Run `scripts/change-report.sh` with the base on the reviewed head, as
   `docs/agents/bounded-review.md` says. Then launch `change-standards-reviewer`
   and `change-spec-reviewer` independently with the same complete evidence, the
   report's whole output with the answers to its findings, and the actual spec.
   Supply requested context from the fixed revisions to both; update and verify
   the bundle. Wait for both reports and check that each assessed its assigned axis and all three
   documentation categories.
5. If authorized and the reviews are complete, launch `change-fixer` at most
   once with selected findings, exact scope, and safe Checks. Wait for its
   report, including all three documentation categories. For any fix, obtain
   an owner-supplied new committed head against the same base; repeat steps 3–4
   once. Escalate remaining findings without another pass.
6. Run the applicable safe Checks independently at the latest reviewed head
   using the isolated worktree procedure in `docs/agents/verify-change.md`.
7. Verify the last bundle again, including that the supplied material still
   matches it, and recheck supplemental binary and absence evidence. Report
   the spec, base, initial and latest head, evidence, role reports and findings,
   documentation impact, Check commands and results, and remaining gaps.
   Missing, mismatched, or truncated evidence, a missing snapshot or required
   assessment, or a blocked, failed, or unavailable role or Check makes the
   result INCOMPLETE. Escalate uncertainty and product decisions to the owner.
   Carry documentation impact into any PR draft. Human approval and
   the Git hooks remain independent. Do not push or merge.
