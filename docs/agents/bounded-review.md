# Bounded review roles and evidence

This is a portable handoff contract, not a review runner or an acceptance claim.
An existing harness may supply these roles; the contract does not require a
particular tool or model. The owner chooses the change, review base, scope,
available Checks, and any tighter permissions before work starts.

## Self-verification

Use this at the implementation and TDD seam, before independent review:

1. **Work:** confirm the requested outcome and acceptance criteria against the
   issue or specification. Identify the affected domain terms and boundaries;
   ask the owner about missing requirements rather than inventing them.
2. **Right:** for behavior changes, write a focused behavior test and observe it
   fail for the intended reason before implementing, then pass after the change.
   Exercise relevant domain invariants and boundary cases with disposable data.
   Diagnose the underlying cause and fix it within scope; escalate if the cause
   requires a broader change. If a red/green cycle is impractical, explain why
   and record the alternative evidence.
3. **Practice:** run the narrowest relevant safe Checks and inspect the diff.
   Once the work is committed, run the [change report](../advisory-checks.md),
   which reads only the commit, and answer each finding: fixed, test added, or
   accepted with a reason. The coordinator does this for an implementer that may
   not commit. Judge a finding against the source and tests, not a score: no
   score is a pass mark. A Check and its dependencies must never perform an
   Operation.
4. **Documentation impact:** assess each category against the actual change:
   domain terms and boundaries in `GLOSSARY.md`; durable decisions in the
   relevant `docs/adr/` decision, using
   [ADR criteria](../../.opencode/skills/domain-modeling/ADR-FORMAT.md);
   and workflows or Checks in their relevant documentation. Update what is
   warranted within scope, or record a specific reason no change is needed for
   each category. Escalate unresolved product decisions and out-of-scope
   documentation rather than inventing decisions. A code change does not
   automatically require a documentation edit.
5. **Evidence:** record actions and reasons, exact commands and results, relevant
   test failures and passes, findings and dispositions, exclusions, and Checks
   not run with reasons. Report uncertainty and remaining risks to the owner.

Self-verification supports the roles below; it does not replace independent
review. Issue tracking remains in Linear, and branch and PR actions follow
[version control](version-control.md). Push and merge require explicit direction.

## Change report

Before either review starts, the coordinator runs the
[change report](../advisory-checks.md) on the reviewed commit, in a checkout of
it, and gives both reviewers the whole output and the answers given so far.
Reviewers use it as evidence and check that every finding has one answer: fixed,
test added, or accepted with a reason. If the report is missing, `INCOMPLETE`, `FAILED` or `SKIPPED`, the review
says so and names what wasn't checked; it never calls the report clean. For a
large change, raise `CHANGE_REPORT_SECONDS` to finish it.

## Roles

Each role receives the change scope, repository guidance, review base, and
applicable permissions. Role outputs use the evidence contract below. A role
performs its assignment directly; no role may recursively delegate. A role
stops when its assignment is complete or a stop condition is reached.

### Implementer

- **Input:** task and available specification, including acceptance criteria.
- **Permission:** edit within the assigned scope and run safe, relevant Checks.
- **Output:** change summary, files changed, Checks and results, and open risks.
- **Documentation:** perform and report the three-category assessment above.
- **Stop:** report missing requirements or a blocked Check rather than inventing
  acceptance criteria or claiming verification.

### Standards reviewer

- **Input:** the diff against the fixed review base and applicable repository
  standards.
- **Permission:** inspect the change and run safe, relevant Checks; do not edit.
- **Output:** actionable standards findings with locations and evidence, or
  explicitly report none, plus unverified areas.
- **Documentation:** independently assess the actual diff and supplied context
  for missing or incorrect documentation under applicable standards.
- **Stop:** if the diff or applicable standards are unavailable, report the
  limitation rather than a clean review.

### Spec reviewer

- **Input:** the same diff and the originating specification and acceptance
  criteria.
- **Permission:** inspect the change and run safe, relevant Checks; do not edit.
- **Output:** actionable spec findings with locations and evidence, or explicitly
  report none, plus unverified criteria.
- **Documentation:** independently assess the actual diff and spec for missing
  or incorrect documentation, including whether documented behavior fits.
- **Stop:** if the specification or acceptance criteria are missing or
  insufficient, report spec review as blocked; never infer a clean result.

The two reviewers are separate from each other and from the implementer and fix
role. Each starts in a fresh context and independently examines the diff, not
just another role's summary. If separate reviewers with fresh contexts are
unavailable, stop and request human review; do not substitute self-review or
 claim both reviews passed.

For a fixed-revision review, context must come from the applicable fixed
revision, not an unrelated dirty working tree. Label context with its revision
and path; if necessary context cannot be verified or supplied, report the review
incomplete. A binary-diff marker alone is not reviewable: supply reviewable
before/after content or equivalent evidence sufficient for both review axes,
or report incomplete. A truncated diff is never complete.

### Bounded fix role

- **Input:** review findings, supporting evidence, original scope, and fixed
  review base.
- **Permission:** make one focused fix pass for actionable findings within
  scope and run relevant Checks. Do not expand the task.
- **Output:** each finding addressed, disputed, or blocked, with changed files,
  Checks, results, and remaining risks.
- **Documentation:** reassess and report the three categories for the fix.
- **Stop:** after that pass, or sooner if a finding needs a product decision,
  broader scope, unsafe action, or unavailable information. Escalate to a
  human instead of starting another fix/review cycle.

Reviewers verify the fix against the same base when available; they report
remaining findings without triggering recursive fix passes. A reviewer must not
verify their own implementation or fixes. If independent verification cannot
be arranged, hand the outstanding evidence to a human.

## Evidence contract

Each handoff records:

- Task and scope; fixed review base and the revision or working-tree state
  reviewed; specification and standards references, or what is missing.
- Role and independence, including who implemented, reviewed each axis, and
  fixed findings.
- Findings with location, rationale, and disposition; distinguish no findings
  from blocked or unperformed review.
- The change report of the reviewed commit and the answer to each finding, or
  why it is missing or unfinished.
- Exact Checks attempted, their results, and Checks not run with reasons.
- Changed files, unresolved questions, limitations, and risks for the owner.
- Documentation impact for domain terms, durable decisions, and workflows or
  Checks: changed paths or a reasoned no-change assessment for each; include
  reviewer findings and unresolved decisions. Carry this evidence into the PR.

Checks have the meaning in the [glossary](../../GLOSSARY.md); Operations require
explicit invocation and are not dependencies of Checks. This contract grants no
permission to perform an Operation. It does not merge, approve, publish, or
replace human judgment. The owner decides the next step from the evidence.
