---
name: pr
description: Draft the Personal OS pull request body with evidence and merge risk.
---

# Pull Request

1. Read the [PR template](../../../.github/pull_request_template.md) and
   [version-control guide](../../../docs/agents/version-control.md). Draft
   against the proposed commit, with the Linear issue linked.
2. **Summary:** Use the smallest view that makes the change legible: a
   diff sketch for a local edit, tree for ownership, diagram for flow, or
   screenshot for visible behavior. Use the project's glossary terms.
3. **Evidence:** Show before and after with observed results where available.
   Give exact Check commands and results, and report gaps rather than
   filling them with expectations. Copy the `Change report` line and answer
   each of its findings. Carry the documentation impact assessment
   and review findings into the template; if unavailable, report the gap.
   Redact secrets and real personal data.
4. **Merge danger:** Say whether this is a one-way or two-way door, what
   could be affected, and how to roll back or recover.

Drafting alone does not authorize publishing or merging. See [credits](CREDITS.md)
for the upstream visual guidance attribution.
