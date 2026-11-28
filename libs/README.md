# Reusable libraries

Put libraries with identified intended multi-app use here, grouped by purpose
rather than language. Two existing consumers are not required, but merely
imaginable reuse is insufficient: a module serving one app stays in that app.
Shared libraries must never reach into app internals; app-specific policy,
configuration, and wiring remain with the owning app.

Placement and interface depth are separate decisions. Prefer useful
caller-oriented behavior that hides ordering steps, invariants, and corner
cases. A shallow module passes operations through while leaving callers to
repeat the protocol. Depth is not lines of code or method count.

For example, recurrence calculation intended for both a calendar and a planner
could answer “what is the next occurrence after this instant?” rather than make
each caller parse rules, step through dates, and handle exceptions. Reminder
delivery preferences and provider wiring stay in the apps. This illustrates a
boundary; it does not require creating those projects.

When reviewing a wrapper, ask whether deleting it would force callers to
reimplement a real decision. Otherwise combine or omit it, unless it provides a
useful stable contract. Design for identified reuse, not speculative options,
layers, adapters, or packages.

Use native tooling and the per-project `moon.yml` marker when adding a real
library; see [onboarding](../README.md) and the [task guide](../docs/README.md).
This guidance alone does not register a project.
