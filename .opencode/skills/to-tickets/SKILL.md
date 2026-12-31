---
name: to-tickets
description: Slice a plan or spec into independently verifiable Linear tickets with explicit blockers.
disable-model-invocation: true
---

# To Tickets

1. Read the [issue tracker guide](../../../docs/agents/issue-tracker.md),
   [triage labels](../../../docs/agents/triage-labels.md), and
   [domain guide](../../../docs/agents/domain.md). For a referenced issue, read
   its body and relevant comments before drafting.
2. Draft **tracer bullets**: narrow end-to-end slices, each independently
   demonstrable or checkable and small enough for one context. Draft each
   from the [issue template](../linear-issue/ISSUE-TEMPLATE.md) and note its
   real prerequisites.
   Wide mechanical refactors are the exception: expand, migrate in bounded
   batches, then contract after all callers have migrated.
3. Ask the owner to approve the slice boundaries and blocking edges. Show
   which tickets can start immediately; iterate until approved.
4. Publish only approved tickets, in dependency order, by calling the Skill
   tool with "linear-issue"; it covers duplicate checks, project selection,
   and verified metadata. Set native parent linkage and blocking relationships
   per the tracker guide. Label each slice `ready-for-agent` when it passes
   that skill's readiness check. Keep the parent unchanged. Report the created
   IDs and unblocked frontier.
