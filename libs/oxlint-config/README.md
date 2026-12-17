# oxlint-config

The shared oxlint config for every JavaScript and TypeScript project in the
repo. `base.json` sets the rule categories and turns on the repo's custom
rules. `naming-plugin.ts` defines those rules as an oxlint JS plugin.

A project extends the base from its own `.oxlintrc.json` and adds only the
rules specific to it:

```jsonc
{
  "extends": ["../../libs/oxlint-config/base.json"],
  "rules": { "no-new": "off" },
}
```

## Custom rules

- `naming/pascal-case-namespace-imports`: namespace imports and re-exports
  use PascalCase, or all-caps acronyms like `AWS`, such as
  `import * as Pulumi from "@pulumi/pulumi"` or `export * as Pulumi from "..."`. Replace it with
  the built-in `naming-convention` rule once oxlint ships it
  ([tsgolint#186](https://github.com/oxc-project/tsgolint/issues/186)).
- `naming/typescript-file-extension`: code files use a TypeScript extension (`.ts`, `.tsx`, `.mts` or `.cts`), not
  JavaScript extensions. A file whose loader can't run TypeScript opts out
  with `/* oxlint-disable naming/typescript-file-extension -- <reason> */`.

Prefer a built-in rule; add a custom one only when none exists (see
`docs/agents/coding-conventions.md`). Add it to `naming-plugin.ts` (or a new
plugin listed in `jsPlugins`) with a `RuleTester` test, then turn it on in
`base.json`. `.moon/tasks/all.yml` lists this directory as an implicit input,
so a change here reruns every project's lint.
