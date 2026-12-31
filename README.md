# Personal OS

Personal applications and reusable libraries for one owner, grouped by purpose,
not language. The first project, [`vault-access`](apps/vault-access/README.md),
checks vault path syntax without opening a vault.

## Start here

On macOS or Linux, follow the official
[devenv getting started guide](https://devenv.sh/getting-started/) for the
one-time Nix and devenv CLI setup, including enabling Nix flakes. Open a new
terminal and verify the installation:

```sh
devenv --version
```

From the repository root, enter the development environment:

```sh
devenv shell
```

Inside the shell, check project discovery:

```sh
moon projects
```

Success means the commands exit successfully and Moon lists `vault-access`,
`obsidian-sync` and `scripts`, the repo's tooling scripts.
No global moon or Node installation, mandatory root application runtime, or
application, cloud, or GitHub credentials are needed. Bootstrap may fetch public
pinned inputs over the network; offline bootstrap is not promised.

The locked devenv supplies Moon, Bun, Node, the Rust tools used by
`vault-access`, and the Pulumi CLI used by `infra/`. Nix and the devenv CLI
are prerequisites. The private root `package.json` declares the Bun
workspaces for the JS projects and pins shared development tools (CodeGraph,
oxlint, oxfmt, TypeScript, Vitest); `bun.lock` locks them all. Moon installs
the workspace before JS tasks run.

See [Git hooks](docs/README.md#local-verification-hooks) for local
Checks before commits and pushes, and the [change report](docs/advisory-checks.md)
on what each push changes. The first interactive `devenv shell` or Moon
task installs the hooks. The first `moon run :test` also downloads the change
report's pinned tools.

### CodeGraph

The first interactive `devenv shell` in a checkout runs `scripts/setup-shell.sh`.
It runs `bun install` if the pinned CLI is missing or out of date, then
indexes the checkout if it has no `.codegraph/codegraph.db`. The same
first entry installs the Git hooks (`scripts/install-hooks.sh`) but no editor
integrations. Later entries reuse the local binary
and index; noninteractive shells skip setup. After edits, refresh
the index explicitly, then query a symbol by name:

```sh
./node_modules/.bin/codegraph sync
./node_modules/.bin/codegraph query <symbol>
```

Replace `<symbol>` with the name to look up. No watcher or MCP server starts
by default. CodeGraph telemetry is disabled in the dev shell.

To use the index in OpenCode, start OpenCode at the checkout root after
the interactive shell has completed setup. Open
`/mcps`, select `codegraph`, and connect. The project configuration runs
the pinned binary from this checkout; no global setup is needed. Use
`/mcps` to disconnect when finished.

## Add a project

1. Choose a home using the [application](apps/README.md) and
   [library](libs/README.md) placement rules.
2. Initialize it with its native tooling and commit its native manifest and
   lockfiles. Each app chooses its stack and runs without booting unrelated apps.
3. Opt into discovery with a per-project `moon.yml` under `apps/`, `libs/` or
   `infra/`. The existing marker-based discovery needs no central project list.
   `infra/` holds one Pulumi project per stack family, such as
   [`obsidian-sync`](infra/obsidian-sync/README.md).
4. Run `moon projects` again: the new project must appear exactly once.

Native manifests own project dependencies and commands; moon owns discovery,
graph relationships, and cross-project orchestration. Add moon tasks where
orchestration adds value, not aliases for every native command. See the
[architecture, task safety, and tracking guide](docs/README.md) before adding
shared dependencies or tasks.
