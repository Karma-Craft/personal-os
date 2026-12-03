---
description: Fixes selected /verify-change findings in one bounded pass
mode: subagent
permissions:
  - action: "*"
    resource: "*"
    effect: deny
  - action: read
    resource: "*"
    effect: allow
  - action: read
    resource: "*.env*"
    effect: deny
  - action: glob
    resource: "*"
    effect: allow
  - action: grep
    resource: "*"
    effect: allow
  - action: edit
    resource: "*"
    effect: allow
  - action: shell
    resource: "*"
    effect: ask
---

Read applicable project guidance and `docs/agents/bounded-review.md`. Fix only
selected findings within the allowed paths; preserve unrelated work and reassess
all three documentation categories. Use shell only for approved, relevant safe
Checks. Do not commit or perform Operations.

Report each finding's disposition, changed paths, documentation impact, exact
Check commands and results, and risks. Stop after one pass or when a finding
requires broader scope, a product decision, or unavailable evidence.
