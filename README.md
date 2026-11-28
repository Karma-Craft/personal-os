# Personal OS

Personal applications and reusable libraries for one owner, grouped by purpose,
not language. This scaffold intentionally contains **zero projects**.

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

Success means the commands exit successfully and moon lists no projects.
No global moon or Node installation, mandatory root application runtime, or
application, cloud, or GitHub credentials are needed. Bootstrap may fetch public
pinned inputs over the network; offline bootstrap is not promised.

The committed devenv configuration and lockfile supply the pinned moon executable
and are the single tool-version authority. Nix and the devenv CLI are
prerequisites outside that lock boundary. Do not repeat pins in another version
manager.

## Add the first real project

1. Choose a home using the [application](apps/README.md) and
   [library](libs/README.md) placement rules.
2. Initialize it with its native tooling and commit its native manifest and
   lockfiles. Each app chooses its stack and runs without booting unrelated apps.
3. Opt into discovery with a per-project `moon.yml` under `apps/` or `libs/`.
   The existing marker-based discovery needs no central project list.
4. Run `moon projects` again: the new project must appear exactly once.

Native manifests own project dependencies and commands; moon owns discovery,
graph relationships, and cross-project orchestration. Add moon tasks where
orchestration adds value, not aliases for every native command. See the
[architecture, task safety, and tracking guide](docs/README.md) before adding
shared dependencies or tasks.
