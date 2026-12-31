# Issue template

**Title:** an imperative outcome in the words someone would grep for, about
20 words at most.

**Body:** the sections below, in this order.

- Replace every prompt line with real content.
- Acceptance criteria and Verify are always present. Delete any other section
  that would be empty.
- Carry only what varies per ticket. Anything true of every ticket belongs in
  `AGENTS.md` or a skill.
- Name types, function signatures, config shapes and glossary terms, never
  file paths or line numbers, which go stale while the ticket waits.
- Check, Operation and Owner carry their [glossary](../../../GLOSSARY.md)
  meanings.
- Priority, project, milestone, parent, blockers, labels and assignee go in
  Linear's native fields, never in the body.
- Non-code work (taxes, admin, health) uses the same template: Verify names
  the evidence that shows the task is done, and Boundaries and Context drop
  out when empty.

```markdown
## Outcome
Bug or change to existing behaviour only: one sentence on what happens now.
One or two sentences: what is true when this is done, and why it matters.
Describe behaviour, not implementation.

## Acceptance criteria
- [ ] An observable statement a reviewer can check
- [ ] The edge or failure case that matters

## Verify
The Check that proves it: exact command and expected result.
If no automated Check exists, name the evidence to produce instead.

## Boundaries
- Out of scope:
- Must not change:
- Operations: none (or list each one; the agent stops and asks the Owner)

## Context
Only what the repo can't tell you: decisions already made, a preferred
approach, links to the ADR or spec, and the key interfaces: the types,
function signatures or config shapes to look for or change.

## Open questions
None. (Anything listed here means the ticket is not ready-for-agent.)
```
