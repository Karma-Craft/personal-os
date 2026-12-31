<!-- Adapted from Matt Pocock's pr skill (bbadaa63):
https://github.com/mattpocock/skills/blob/bbadaa631c37af594e5a05c9cefacd9956136b18/skills/engineering/pr/SKILL.md
Keep prose lean; use GLOSSARY.md terms. Remove guidance and unused placeholders. -->
<!-- PR title must use Conventional Commits format, e.g. docs(onboarding): clarify shell setup. -->
## Summary

Linear: <!-- MIT-… and issue link -->

<!-- Smallest useful visual: diff-sketch, tree, diagram, or screenshot. -->

## Evidence

- **Before:** <!-- Concrete observed behavior or failing output. -->
- **After:** <!-- Concrete observed behavior or passing output. -->
- **Checks:** <!-- Exact commands and results; use disposable data. -->
- **Change report:** <!-- From `scripts/change-report.sh`: its `Change report` line, then each finding with one answer: fixed, test added, or accepted with a reason. Say what a missing, INCOMPLETE or FAILED report leaves unchecked. -->
- **Documentation impact:** <!-- For each: domain terms / GLOSSARY.md, durable decisions / ADRs, workflows or Checks / docs: changed paths or a reasoned no-change; include unresolved decisions and review findings. -->
- **Not run / gaps:** <!-- Explicit omissions, platforms, and remaining uncertainty; “None” if none. -->

<!-- Redact secrets and real personal data. Live Operations are not Checks;
record any explicitly authorized Operation separately, never as a Check dependency. -->

## Merge Danger

**Door:** <!-- One-way or two-way; why? -->

**Blast radius:** <!-- Affected apps, libraries, data, or workflows. -->

**Rollback:** <!-- Concrete reversal, or irreversible consequences and recovery. -->
