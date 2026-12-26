---
status: accepted
date: "2026-12-17"
---

# Manage JS projects as Bun workspaces

JavaScript and TypeScript projects are Bun workspaces of the root `package.json`, installed by Moon's `javascript`/`bun` toolchain. Shared tools (oxlint, oxfmt, TypeScript, Vitest) are root dev dependencies, and a single root `bun.lock` pins everything. Pulumi projects set `packagemanager: bun`. Bun runs dependency lifecycle scripts only for trusted packages: those in `trustedDependencies` plus Bun's built-in allow-list. One install and one lockfile keep tool versions identical across projects, and Bun's default of not trusting install scripts reduces supply-chain risk.

## Considered options

- **Per-project npm installs:** each project pins its own tool versions, which drift, and Moon must install each project separately.
- **npm workspaces:** one lockfile, but slower, and npm runs dependency install scripts by default, so each project had to block them with its own `allowScripts` setting.
- **pnpm:** similar strengths, but Bun's single binary is simpler to provide through devenv.

## Consequences

- Any change to `bun.lock` marks every JS project affected, so the pre-push hook reruns their Checks.
- Bun's isolated `node_modules` layout means a project sees the dependencies it declares plus the shared dev tools at the root.
- Installs use `--frozen-lockfile`, so run `bun install` at the root after editing any dependency, and commit the updated `bun.lock`.
