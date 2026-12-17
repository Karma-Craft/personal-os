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

See [optional Git hooks](docs/README.md#local-verification-hooks) for local
Checks before commits and pushes. No hooks are installed by default.

### CodeGraph

The first interactive `devenv shell` in a checkout runs `scripts/setup-shell.sh`.
It runs `bun install` if the pinned CLI is missing or out of date, then
indexes the checkout if it has no `.codegraph/codegraph.db`. Setup installs
no Git hooks or editor integrations. Later entries reuse the local binary
and index; CI and noninteractive shells skip setup. After edits, refresh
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

### Run CI locally

Run `.github/workflows/ci.yml` in containers with
[act](https://github.com/nektos/act), from the devenv shell:

```sh
moon run scripts:act                       # every job
moon run scripts:act -- -j changed-paths   # one job; -l lists them
```

It runs the committed `HEAD` as a pull request against the branch's
upstream (else `origin/main`); for a stacked branch, set its parent with
`git branch -u <parent>`. The first run starts a
[Colima](https://github.com/abiosoft/colima) VM and pulls a 2.3 GB runner
image; each job then installs Nix and devenv from scratch, so `changed-paths`
takes about 2 minutes and `discovery` about 11. The VM keeps running; stop it
with `colima stop --profile personal-os-act`, or free its disk with
`colima delete --profile personal-os-act`.

act can't run macOS, so `checks` runs only its Ubuntu leg, natively on arm64
on Apple silicon rather than GitHub's amd64. If act hits GitHub's rate limit
fetching actions, add `-- -s GITHUB_TOKEN` with
`GITHUB_TOKEN="$(gh auth token)"` set.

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
