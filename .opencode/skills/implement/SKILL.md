---
name: implement
description: "Implement a piece of work based on a spec or set of tickets."
disable-model-invocation: true
---

Implement the work described by the user in the spec or tickets.

Read [version control](../../../docs/agents/version-control.md) before
branching. If given a ticket reference, fetch it (and its spec, if any,
normally the parent issue) via the
[Linear tracker guide](../../../docs/agents/issue-tracker.md) and state its title. Ask
if the reference is ambiguous. Work in an isolated branch or worktree based
on the intended integration branch.

Before you change behaviour, call the Skill tool with "tdd".

Run the applicable repository [Checks](../../../docs/README.md#checks-operations-and-caching).
Start with the focused Check and run broader Checks as appropriate; keep
Operations separate.

Follow version control for the commit. Hand off the exact commit, spec source,
base ref, and Check results for independent `code-review`. Wait for both
review axes before recommending approval. Human approval remains separate;
implementation does not authorize publishing, changing issue status, or merging.
