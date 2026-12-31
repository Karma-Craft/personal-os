# Issue tracker

Use the [Mitra Mejia Linear workspace](https://linear.app/mitra-mejia) and
the Mitra Mejia (`MIT`) team for issues. GitHub is for code; Linear is the
source of truth for tickets.

Choose the project that matches the work. For Obsidian and Readwise workflow
work, use [Obsidian & Readwise Workflow](https://linear.app/mitra-mejia/project/obsidian-and-readwise-workflow-f6bfd389dc20)
(`P-MIT-9`). This repository can contain other work, so do not treat that
project as the default for the whole repo. If no project fits, ask which project
to use.

Before creating a ticket, search for an existing one, including closed issues.
Update an existing ticket if appropriate; otherwise create one in the selected
project.

## Creating issues

Create or rewrite every Linear issue with the `linear-issue` skill, which
holds the issue template. Issues are assigned to the Owner by default.

## Child tickets

When splitting an existing issue, publish approved slices in dependency order
and set the native parent issue. Record prerequisite issues as blocking
relationships; a parent link alone does not express a dependency. Leave the
parent unchanged.

## Labels

Use the exact names and meanings in [triage-labels.md](triage-labels.md).
The `linear-issue` skill pulls the team's labels from Linear at creation time
and verifies each one before applying it; a label is never assumed to exist.
For `/to-tickets`, apply `ready-for-agent` to each approved slice that passes
that skill's readiness check, unless instructed otherwise.
