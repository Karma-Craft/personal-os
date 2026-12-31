---
name: to-spec
description: "Turn the current conversation into a spec and publish it to the project issue tracker: no interview, just synthesis of what you've already discussed."
disable-model-invocation: true
---

This skill takes the current conversation context and codebase understanding and produces a spec. Do NOT interview the user; just synthesize what you already know.

Read the [issue tracker guide](../../../docs/agents/issue-tracker.md),
[triage labels](../../../docs/agents/triage-labels.md), and
[domain guide](../../../docs/agents/domain.md).

## Process

1. Explore the repo to understand the current state of the codebase, if you haven't already. Use the project's domain glossary vocabulary throughout the spec, and respect any ADRs in the area you're touching.

2. Sketch out the seams at which you're going to test the feature. Existing seams should be preferred to new ones. Use the highest seam possible. If new seams are needed, propose them at the highest point you can. The fewer seams across the codebase, the better - the ideal number is one.

Check with the user that these seams match their expectations.

3. Write the spec as an issue: draft the title and body from the
   [issue template](../linear-issue/ISSUE-TEMPLATE.md), filling each section
   as [Spec sections](#spec-sections) describes. Show the draft and publish
   it only with the Owner's approval, by calling the Skill tool with
   "linear-issue" for the duplicate search, verified metadata, default
   assignee, and labels. Apply `ready-for-agent` per
   [Spec readiness](#spec-readiness).

## Spec sections

The template's sections and rules apply. A spec puts this in each section:

- **Outcome:** the problem the Owner or the named actor faces now, then the
  solution, both from their perspective. It may run past the template's two
  sentences.
- **Acceptance criteria:** the distinct user stories covering the agreed
  scope, one per checkbox:

  `- [ ] As an <actor>, I want a <feature>, so that <benefit>`

  <user-story-example>
  - [ ] As a mobile bank customer, I want to see balance on my accounts, so that I can make better informed decisions about my spending
  </user-story-example>

- **Verify:** the testing decisions:
  - What makes a good test here: it tests external behaviour, not
    implementation details.
  - Which modules are tested, and at which seams.
  - Prior art for the tests: similar tests already in the codebase.
  - The Check that will prove the work.
- **Boundaries:** what is out of scope for this spec, what must not change,
  and any Operations.
- **Context:** the implementation decisions, then any further notes about the
  feature. Decisions can include:
  - The modules that will be built or modified
  - The interfaces of those modules that will be modified
  - Technical clarifications from the developer
  - Architectural decisions
  - Schema changes
  - API contracts
  - Specific interactions

  Do NOT include specific file paths or code snippets. They may end up being outdated very quickly.

  Exception: if a prototype produced a snippet that encodes a decision more precisely than prose can (state machine, reducer, schema, type shape), inline it within the relevant decision and note briefly that it came from a prototype. Trim to the decision-rich parts, not a working demo, just the important bits.

- **Open questions:** as in the template.

## Spec readiness

A spec may span several pull requests, which `to-tickets` slices. So for a
spec, the Owner's confirmation that the spec is ready replaces the two size
rules in the `linear-issue` [Readiness](../linear-issue/SKILL.md#readiness)
list: the Outcome's length and fitting one pull request. The rest of that
list still applies. Apply `ready-for-agent` once both hold: the Owner has
confirmed the spec is ready, and the remaining rules pass.
