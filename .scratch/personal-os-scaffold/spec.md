# Personal OS scaffold

Status: ready-for-agent

## Problem Statement

One person needs an independent local repository for personal applications and reusable libraries. The first milestone should establish a reproducible workspace and clear classification rules without choosing an application stack or adding example projects.

## Solution

Extend the independent Git repository bootstrapped in MIT-72 with meaningful documentation in application, library, and documentation areas. Group future projects by purpose, not programming language. Concise top-level documentation presents the user-facing onboarding interface: enter `devenv shell`, then run `moon projects`; success with no projects is the expected result.

Use a locked devenv environment to supply tools, including a pinned moon executable. Moon owns project discovery, the dependency/task graph, and cross-project orchestration; native manifests own project-specific dependencies and commands. Keep these responsibilities separate without copying native configuration into moon or introducing wrapper commands that merely rename native commands. The workspace starts with zero application or library projects.

## User Stories

1. As a sole owner, I want an independent local Git repository, so that its history and lifecycle remain separate from my system configuration.
2. As a new checkout user, I want a documented `devenv shell` then `moon projects` path, so that I can recognize a successful empty workspace without guessing.
3. As a developer, I want Nix and devenv prerequisites documented, so that the reproducibility boundary is explicit.
4. As a developer, I want a pinned moon executable supplied by the development shell, so that I do not need a global moon installation.
5. As a developer, I want workspace discovery to work without global Node, so that onboarding does not depend on an undeclared runtime.
6. As a repository owner, I want an initially empty workspace, so that no sample project dictates future architecture.
7. As an application author, I want standalone CLIs and services classified as applications, so that applications are not mistaken for only graphical clients.
8. As a project author, I want a compact placement rule for runnable apps, app-local modules, and intended multi-app libraries, so that I can place code without requiring two existing consumers.
9. As a repository owner, I want applications and libraries grouped by purpose rather than language, so that domain intent guides navigation.
10. As a project author, I want native manifests to remain authoritative, so that workspace orchestration does not duplicate project configuration.
11. As a developer, I want moon to own workspace orchestration, so that cross-project commands have one consistent entry point.
12. As a repository owner, I want no mandatory root application language or duplicate version managers, so that future projects can choose their own tools without competing authorities.
13. As a developer moving between NixOS and macOS, I want the workspace designed for both platforms, so that onboarding follows the same model.
14. As a developer working locally, I want discovery to require no application or cloud credentials, so that workspace setup is independent of service accounts.
15. As a module caller, I want deep modules exposing useful behavior while hiding ordering steps, invariants, and corner cases, so that callers do not repeat the underlying protocol.
16. As an application owner, I want app-specific policy and wiring kept local, so that apps can evolve independently without shared libraries reaching into their internals.

## Implementation Decisions

- Use the independent repository, initial main commit, and owner-approved private `mitramejia/personal-os` origin established in MIT-72. Preserve its history and agent conventions. Commit the reviewed scaffold using Conventional Commits; remote setup belongs to MIT-72.
- Track software, documentation, lockfiles, nonsecret configuration, and invented fixtures in Git. Exclude real personal records, exports, credentials, machine-local state, and caches even if the repository is private.
- Commit meaningful guidance documents in `apps/`, `libs/`, and `docs/`; Git tracks files, not directories alone. These documents explain each area's purpose without becoming discoverable projects. No placeholder packages are needed.
- Use this placement rule: independently runnable clients, CLIs, and services belong in `apps/`; modules serving one app stay inside it; libraries with identified intended multi-app use belong in `libs/`. Two existing consumers are not required, but merely imaginable reuse is not a reason to extract a library. Group projects by purpose rather than language.
- Prefer deep modules: useful behavior behind a caller-oriented interface that spares callers ordering steps, invariants, and corner cases. Shallow modules merely pass through operations and leave callers repeating the underlying protocol. Depth is unrelated to lines of code or method count, and independent of whether intended multi-app reuse warrants placement in `libs/`. Keep app-specific policy, configuration, and wiring inside the owning app. Shared libraries must never reach into app internals; apps must not depend on another app's internals.
- Design for identified reuse, not speculative options, layers, adapters, or packages. For example, recurrence calculation intended for both a calendar and a planner could be a shared library. A deep interface answers “what is the next occurrence after this instant?” rather than making each caller parse rules, step through dates, and handle recurrence exceptions. Reminder delivery preferences and provider wiring stay within each app. This illustrates depth and placement, not required projects.
- When reviewing a wrapper, ask whether deleting it would force callers to reimplement a real decision. Otherwise combine or omit it, unless it provides a useful stable contract.
- Keep onboarding short: prerequisites, `devenv shell`, `moon projects`, the expected successful empty result, and how to add the first real project using its native tooling.
- Lock the development environment and pin moon through devenv as the single tool-version authority; do not repeat the same pins in another manager. Bootstrap may fetch pinned inputs and is not promised to work offline.
- Use moon for discovery, graph relationships, and orchestration only. Future projects retain their native manifests and commands as the source of truth; add moon tasks only where orchestration adds value, not to duplicate native configuration or wrap every command. Explicitly supply missing cross-project build and test edges in moon when native configuration does not expose them.
- Distinguish checks from operations using the root glossary. Checks may use temporary or disposable data, but must not deploy, publish, deliver, or mutate live systems or real personal data, even through transitive dependencies. Operations require explicit invocation and must not run as dependencies of checks.
- Cache only tasks whose relevant inputs explain their result and whose outputs are safe to restore. Never cache live status; add no new cache configuration in this milestone.
- Require no mandatory root application runtime or language, global moon, global Node, or duplicate version managers. Future apps choose their own stacks and can be developed and run without booting unrelated apps; shared environment tooling does not impose a shared application runtime.
- Configure discovery as marker-based opt-in: a per-project moon configuration within `apps/` or `libs/` marks a project. Directory-only globs, implicit README detection, and a central project list are not opt-in markers. Accept zero projects now; guidance documents alone must not register projects.
- Keep the environment suitable for NixOS and macOS without modifying either system's configuration.

## Testing Decisions

- There are no pre-existing tests in the target repository.
- During implementation, verify the documented onboarding from a clean disposable committed checkout of the scaffold, not the working tree or index. Record the source commit; verify that expected configuration and meaningful `apps/`, `libs/`, and `docs/` guidance files are committed.
- Create the disposable checkout locally from the committed repository, without contacting the private origin or requiring GitHub credentials. Start with an empty `git status --porcelain --untracked-files=all`.
- With the documented Nix and devenv prerequisites, enter `devenv shell` and run `moon projects`. Both must succeed, with discovery reporting no projects, without global moon, global Node, a root app runtime, or application/cloud/GitHub credentials. Allow network access to fetch public pinned environment inputs; do not claim offline bootstrap.
- In that disposable acceptance checkout, compare `git status --porcelain --untracked-files=all` before entering the shell and after successfully listing zero projects and exiting the shell. The output must be identical: no lockfile rewrites or untracked residue. Ignored caches and pinned-input fetches are allowed.
- Check that onboarding explains the prerequisites, exact commands, expected empty result, placement rules, and native-tool workflow for the first project. Review that tool pins have one authority and discovery uses the per-project marker rather than guidance documents. When the first real project is added, verify discovery adds exactly its new entry once; do not add a fixture project today.
- At the first real cross-project dependency requiring explicit build or test edges, verify that changing the dependency's contract selects its real consumer for the relevant checks and excludes an unrelated project when one is available. This is future acceptance, not a reason to add projects now.
- Review written check and operation guidance for transitive live side effects, and the tracking boundary for excluded personal and machine-local data. Confirm any future cacheable task has sufficient relevant inputs and safely restorable outputs; live status must not be cached.
- Review the project's written guidance for two distinct outcomes: callers understand deep-versus-shallow interfaces and the wrapper-deletion heuristic; authors can independently decide app-local versus intended multi-app reuse placement. The recurrence example is optional, not mandatory wording. Assess the explanation, not lines-of-code or method-count metrics; do not test private internals or add example projects.
- Do not add source-text snapshot tests or example projects as test fixtures.
- Treat NixOS and macOS as intended platforms; report which platforms were actually verified and any remaining coverage gap.
- These checks are planned acceptance criteria, not claims of completed execution. Run them during implementation, not during this specification task.

## Out of Scope

- Sample applications, sample libraries, or implementation of the first real project.
- Application stacks, Expo, SDKs, OpenClaw, or AWS integrations.
- CI, cloud resources, changes to the MIT-72 private remote, credentials, and remote caches.
- System configuration changes or modifications to the existing Nix configuration repository.
- Publishing, deployment, collaborative workflows, or additional version managers.

## Further Notes

The target repository is `~/Documents/projects/personal-os`, separate from `/home/mitra/nix-config`. Its initial scaffold contains no application or library projects; workspace configuration and documentation are expected.

MIT-73 owns scaffold implementation and its acceptance checks. This specification update under MIT-72 authorizes no scaffold implementation or additional tickets; those remain separate from repository bootstrap.
