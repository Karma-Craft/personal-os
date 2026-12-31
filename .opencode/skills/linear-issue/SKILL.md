---
name: linear-issue
description: "Create or rewrite a Linear issue from this repo's issue template, with every field verified against live Linear data. Load before creating any Linear issue, ticket or sub-issue, before rewriting an issue's body, and when another skill such as to-tickets or to-spec publishes to Linear."
---

# Linear Issue

Use the Linear tools available in the session. [Linear calls](LINEAR-CALLS.md)
records their call shapes; read it first instead of looking each one up.

1. Read the [issue tracker guide](../../../docs/agents/issue-tracker.md) and
   [triage labels](../../../docs/agents/triage-labels.md). Run the tracker
   guide's search for an existing issue, closed ones included.
2. Draft the title and body from the [issue template](ISSUE-TEMPLATE.md).
3. **Verify** every field against live Linear data. Fetch the current values
   on every run and use the IDs Linear returns; a name or ID from memory, a
   doc, or an earlier conversation is unverified. Choose only from what the
   fetch returns: never invent or create a label, project, milestone, or user.
   - **Team:** Mitra Mejia (`MIT`) exists.
   - **Assignee:** the Owner (workspace user "Mitra Mejia") unless the Owner
     names someone else; confirm the user exists and is active. A delegate
     agent is a separate field: set it only when asked, alongside the assignee.
   - **Project:** chosen per the tracker guide; confirm it exists and is
     neither archived nor trashed. If none fits, ask the Owner.
   - **Milestone:** list the chosen project's milestones. Set one only when
     the Owner names it or the parent issue has one.
   - **Labels:** fetch the team and workspace labels with their descriptions,
     then apply [Labels](#labels).
   - **Parent and blockers:** native parent and blocking relations per the
     tracker guide; confirm each referenced issue exists.
4. Create only issues the Owner asked for or approved. A calling skill's
   approval step still applies. A direct request from the Owner is the
   approval: proceed, and put the recommended labels and anything unverified
   in the report instead of asking again.
5. Create the issue, then read it back from Linear. Confirm the title, body,
   assignee, project, milestone, labels, parent and relations match the
   draft; correct or report any that differ.
6. Report the identifier and URL, each label applied with a one-line reason,
   each label skipped because Linear lacks it, and anything left unverified.

## Labels

Recommend only from the fetched list, judging each label by its name and
description:

- **Work type:** at most one, the label that best names the kind of work
  (such as `bug` or `feature`; the fetched list is the authority).
- **Triage:** one, per the triage labels guide. `ready-for-agent` only when
  [Readiness](#readiness) passes; `ready-for-human` when the issue is fully
  specified but a human must do it; otherwise `needs-info` when it waits on
  an answer, else `needs-triage`.
- **Any other label:** only when the issue plainly matches the label's
  description, or the Owner or calling skill asks for it.

When a guide calls for a label Linear lacks, skip it and name it in the report.

## Readiness

`ready-for-agent` requires all of:

- The Outcome fits in two sentences, plus one for current behaviour.
- Every acceptance criterion is checkable.
- Verify names a runnable Check, or the evidence to produce when no automated
  Check exists.
- There are no open questions.
- The work fits one pull request.
- The Owner has approved every Operation listed in Boundaries as in scope;
  whoever implements the ticket still asks the Owner before running one.

A calling skill may replace rules in this list: `to-spec` replaces the two
size rules for a spec, per
[Spec readiness](../to-spec/SKILL.md#spec-readiness).

## Rewriting a body

Restructure the body to the template and keep everything the Owner wrote;
list anything you cut in the report. Verify only the fields you change. Get
approval as in step 4, then update the issue, read it back as in step 5, and
report as in step 6.
