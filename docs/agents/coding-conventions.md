# Coding conventions

## Prefer TypeScript

Write new JavaScript-ecosystem code in TypeScript (`.ts`), including config
helpers, scripts, tests and oxlint JS plugins. Use JavaScript (`.js`, `.mjs`)
only when the tool that loads the file can't run TypeScript. The
`naming/typescript-file-extension` rule enforces this; opt such a file out
with `/* oxlint-disable naming/typescript-file-extension -- <reason> */` at
the top.

Oxlint and Node 24 strip types at load time, so a TypeScript file needs no
build step. Keep such files to erasable syntax (no `enum`, `namespace` or
parameter properties) and use `import type` for type-only imports. The
`typescript/consistent-type-imports` oxlint rule and TypeScript's
`erasableSyntaxOnly` option enforce this.

## Every convention needs an automated check

Add a coding convention only if an automated check can enforce it, preferably
an oxlint rule. A compiler option or Git hook check is acceptable when oxlint can't
express it. A check that runs automatically costs nothing to follow: it flags
the problem before review. A convention that only lives in a doc must be
remembered by every author and caught by every reviewer, and it drifts as
people forget.

To enforce a convention:

1. Look for a built-in oxlint rule first (`oxlint --rules` lists them).
2. If none exists, write a small custom rule in a plugin in
   `libs/oxlint-config/`, with a `RuleTester` test. Link the upstream issue
   for the missing built-in rule, so the custom rule can be swapped out when
   it lands.
3. If neither works, leave the convention out.

Turn on shared rules in `libs/oxlint-config/base.json`. A project's
`.oxlintrc.json` extends that file and adds only rules specific to it.
