# Obsidian MCP server — implementation design

> **Unsigned snapshot, not approval or evidence of readiness.** This export derives from a clean implementation snapshot which cites a signed design and ADRs. Historical Remargin review threads and complete signed sources are not included in this export. Later user decisions may supersede those sources; this export does not establish exact authoritative history or change the signed realm. The snapshot records the user's Rust and Pulumi decisions. Hosting and operational choices are provisional and unverified unless stated otherwise. No product, deployment, provider, client or safety gate is established by this document. No AWS change, purchase, real-vault access or deployment is authorized here.

## Outcome and boundaries

The planned Rust Model Context Protocol (MCP) server serves one owner and one vault. It is an independently runnable app inside the Personal OS monorepo, not a separate repository or part of `nix-config`; its exact subdirectory is not established here. This snapshot does not require or authorize implementation now. The owner has one remote Sync vault, not an assumed second test vault. **MIT-38** starts with local synthetic read-only access; **MIT-67** plans subsequent synthetic validation and separately gated real-vault operations. **MIT-28** supplies the single-host infrastructure. A failed gate leaves the system at the last passed milestone.

| Stage | Delivery | Data and authority |
|---|---|---|
| M1 · MIT-38 | Rust stdio server: list, read, search | Synthetic, local, read-only |
| M2 · MIT-28 | Streamable HTTP, OAuth, infrastructure | Disposable host and synthetic vault; read-only |
| M3 · MIT-67 | Sync and recovery preparation | Local fakes and synthetic data; unresolved real-provider rehearsals remain blocked |
| M4 · MIT-67 | Edit safety preparation | Synthetic local edits and fakes; unresolved real-provider rehearsals remain blocked |
| M5 · MIT-67 | Real vault | Narrow read-only test, explicit owner Operation, only after all applicable gates |
| M6 · MIT-67 | Real-vault edits | Separately approved limited write test, then per-client approved edits if all gates pass |

A **Check** uses disposable data; an **Operation** is explicitly invoked on live systems or real data. There is no high availability, multi-user support, Windows support, MCP resources, frontmatter parsing, deletion, rename or attachment editing. All regular files can be listed; reading is UTF-8 text only. Search is plain text, not user-supplied regular expressions. Real-vault remote reads and M4/M6 writes are blocked pending the independent containment review and applicable gates; M1 accepts residual macOS concurrent-mutation risk only on synthetic data.

### Single-vault test sequence and unresolved gates

Run local generated synthetic filesystem, crash, conflict and Sync-fake tests first; fakes do not establish actual provider behavior. **Owner risk acceptance:** the owner confirms one month of Obsidian Sync version history and chooses to rely on it without requiring a verified independent backup or an actual restore as a go-live precondition. Verify available history, account configuration, retention and behavior in a future separately authorized operation; no operational verification is claimed here. History is not an independently restorable backup and must not be assumed to cover vault deletion, account loss or compromised credentials. An independent backup and isolated restore remain recommended but optional.

Independently gate containment and race safety, authentication/client authorization, security/secrets/logging, and operational controls including Sync mutation prevention, monitoring and rollback. The initial explicitly owner-invoked real-vault Operation is narrowly scoped MCP read-only, using a designated folder of invented notes; that folder is **not** a security isolation boundary and does not prevent Sync from affecting the rest of the vault. Do not connect unless an independently reviewed enforced boundary prevents unintended remote mutations, including setup, restart and cutover. If isolation or any applicable control cannot be established, stop.

After recording the read-only results, and only after every relevant write, conflict, containment, auth, security and operational control passes, request a **separate explicit human approval** for a defined limited real-vault write test: exact invented-note path, edit bytes, client, duration, expected result, observation, stop and rollback plan. Approval of planning or reading is not approval of this test. Per-edit approval remains mandatory. No test guarantees catastrophic or conflict safety.

**Why a disposable remote vault was proposed:** a real Sync connection can upload, delete or conflict outside the invented-note folder, including during restart or host replacement; isolated provider data reduces the blast radius while testing actual behavior that fakes cannot establish. The 14-day trial and specific two-device, interrupted-upload and replacement rehearsals are proposed evidence methods, not safety properties themselves. Possible alternatives include independently reviewed provider guarantees or another demonstrably isolated test environment, but availability and sufficiency are unknown; local fakes alone do not establish actual provider behavior. The specific existing requirements remain unresolved and affected rollout blocked until the owner approves a safe, evidence-backed resolution; no second remote vault is assumed and no safeguard is automatically waived. A real-vault test is not disposable and requires separate authorization and all applicable protections.

## Architecture

```mermaid
flowchart LR
  Client[MCP client] -->|M1: stdio| Adapter[Rust MCP adapter]
  Client -->|M2+: HTTPS 443| Proxy[Caddy TLS proxy]
  Proxy --> Edge[HTTP edge: OAuth and scopes]
  Edge --> Adapter
  Adapter --> Vault[Vault Access: list / read / search / apply]
  Adapter --> Approval[Edit approval and journal]
  Approval --> Vault
  Approval --> Supervisor[Sync supervisor]
  Owner[Owner browser] -->|out-of-band decision| Edge
  Edge --> Approval
  Supervisor --> Sync[Headless Sync service]
  Vault --> Files[(Vault and staging on encrypted EBS)]
  Sync --> Files
  Sync <--> Remote[Obsidian Sync]
  Files -.-> Backup[Optional independent encrypted backup]
  Admin[Owner via AWS Session Manager] --> Sync
```

**Why these seams:** Vault Access owns all filesystem access and exposure rules; the shallow MCP adapter owns transport-specific result budgets and error mapping. Approval owns decisions and calls Vault Access; the supervisor coordinates Sync. Tests use real temporary filesystems, not a filesystem mock. Server and Sync run as separate Unix users. Infrastructure uses Pulumi; its language and state backend are undecided. Node is needed for Headless Sync. Rust descriptor-relative operations are useful but do **not** prove containment or writer exclusion (ADRs 0001, 0004–0006).

## Rust contracts and local data flow

Illustrative domain interfaces, not a claim that types or APIs exist:

```rust
trait VaultAccess {
    fn list(&self, dir: VaultPath, cursor: Option<Cursor>, limit: usize)
        -> Result<ListPage, VaultError>;
    fn read(&self, path: VaultPath, cursor: Option<Cursor>, max_bytes: usize)
        -> Result<ReadWindow, VaultError>;
    fn search(&self, dir: VaultPath, query: Query, cursor: Option<Cursor>, limit: usize)
        -> Result<SearchPage, VaultError>;
    // M4+, serialized per vault; requires reviewed containment and writer exclusion.
    fn apply(&self, edit: &Edit) -> Result<AppliedLocal, VaultError>;
}
trait EditApproval {
    fn propose(&self, edit: Edit) -> Result<EditId, EditError>;
    fn approve(&self, id: EditId, owner: Owner) -> Result<(), EditError>;
    fn reject(&self, id: EditId, owner: Owner) -> Result<(), EditError>;
    fn status(&self, id: EditId) -> Result<EditState, EditError>;
}
```

Validated values include `VaultPath`, `Cursor`, `Query`, `Edit` and closed `VaultError`/`EditError` types. Root is injected; calls are independent and parallel-safe except serialized apply. The entrypoint opens the configured root and chooses stdio or HTTP. Only Vault Access opens vault files.

| MCP tool | Arguments | Contract |
|---|---|---|
| `list_files` | `dir?`, `cursor?`, `limit?` 1–1000, default 200 | Exposed paths in segment-wise byte order; JSON-quoted one per text line; structured paths and optional cursor. |
| `read_file` | `path`, `cursor?`, `max_bytes?` | Positional, UTF-8-boundary-safe window; text plus cursor trailer; metadata includes path and byte counts, not a duplicate content copy. Invalid window returns `E_NOT_UTF8`. |
| `search_files` | `query` 1–256 characters, `dir?`, `cursor?`, `limit?` 1–100, default 20 | Literal Unicode simple-case-folded filename/path and content search; filename hits include exposed binary files by name/path only; content hits include JSON-quoted path/snippet, line and column. Ordered hits, scan counts, completeness and cursor remain bounded. |

Text ends in `-- next_cursor: "<cursor>"` or `-- end`; search also reports completeness. No `outputSchema`. Read tools advertise read-only hints, but tests enforce no mutation. The adapter validates types, required fields, unknown keys and bounds itself; schemas alone are insufficient. It measures the **serialized** result: 32 KiB default, 256 KiB hard cap with explicit `max_bytes`; JSON escaping and metadata count. Read metadata advertises `anthropic/maxResultSizeChars = 262144`. Named walk/scan budgets, search per-file cap and memory bound are selected by measurement during M1, not assumed.

Paths are vault-relative and byte-exact against on-disk directory entries, even on case-insensitive filesystems. Reject absolute paths, NUL, empty/`.`/`..` segments, paths over 1,024 bytes or 64 segments, hidden on-disk dot segments, symlinks, special files and regular files with link count other than one. Only an exact `..` component is traversal; `..notes` is an ordinary name and must not be rejected as traversal. It still fails the separate leading-dot exposure rule when present on disk, so `..notes/a.md` is not exposed. Listing, reading, searching and applying share this exposure rule. Enumerate from opened directory handles with no-follow checks; moved held directories remain an **unresolved** boundary. Hidden, missing, escaped, symlinked and otherwise unexposed targets share `E_NOT_FOUND` without host paths or existence clues.

Cursors are opaque, unsigned base64url, not secrets. Read cursors bind path, byte offset and truncated SHA-256 fingerprint of device, inode, size and modification time; search cursors also bind directory, query fingerprint and position; list cursors bind directory and last sort key. Decode and type-check, run the same path guard as a direct request, then compare fingerprints and UTF-8 offsets. Changed files produce `E_CURSOR_STALE`; mismatch, malformed and invalid offsets have distinct codes. Fingerprints reduce disclosure but are guessable.

Search escapes literal input before using the proposed linear-time Rust `regex` implementation; verify the library and an independent Unicode folding reference in M1. Filename/path matching includes exposed regular files regardless of binary content, returning names/paths only for filename hits, never binary bytes or snippets. Content search scans supported valid UTF-8 files only, skips oversized and non-UTF-8 files and reports counts. Both modes obey exposure, containment, pagination, serialized-result and walk/scan bounds; cap files, bytes and elapsed time even inside large files. A page that reaches the budget returns `complete: false` with a cursor and makes progress. Hits are non-overlapping, ordered by file then byte offset for content hits; lines and Unicode scalar columns are 1-based, snippets at most 160 characters. Define and test a deterministic combined order and cursor semantics in M1.

Errors are MCP tool errors (`isError: true`), bounded to 1,024 characters with a random correlation `ref`; at most 200 characters of caller input may be echoed only to that caller, never credentials. Logs contain neither raw paths nor note content. Map guard `ENOENT`, `ENOTDIR`, `ELOOP`, `EACCES`, `ENAMETOOLONG` and exposure rejection to fixed `E_NOT_FOUND`; resource exhaustion to `E_RESOURCE_EXHAUSTED`; other unexpected guard errors to `E_INTERNAL`; post-open I/O to `E_IO`. Preserve the full code table and protocol-error distinctions in the source. stdout carries protocol messages only.

Commit `Cargo.lock`, build/test `--locked`, pin `rmcp`, `rmcp-macros` and `schemars`; set product `serverInfo` explicitly and keep harness-only client features in dev dependencies. The spike used `rmcp` 3.10.0 and macros 3.12.1, not yet verified for the product. Re-run AC8 on dependency changes.

## Edits: approval is separate from application

```mermaid
sequenceDiagram
  participant C as MCP client
  participant A as Approval service
  participant O as Owner browser
  participant S as Sync supervisor
  participant V as Vault Access
  C->>A: propose_edit(kind, path, base hash, text)
  A-->>C: edit ID, bounded diff, approval URL, expiry
  O->>A: review exact path and old/new bytes; approve or reject
  A->>A: atomic pending-to-one-decision, expiry and binding check
  A->>S: stop Sync; verify stopped and restart exclusion
  A->>V: recheck base and apply under writer exclusion
  V->>V: journal, stage, durable publish and recovery
  V-->>A: applied_local or fail closed
  A->>S: resume only after safe classification
```

`propose_edit` and `get_edit_status` appear only when writes are enabled **and** the token has the write scope; no MCP apply or approve tool exists. `create`, `replace` and `append` target exposed `.md`/`.txt` files; **non-Markdown edits remain disabled** until conflict behavior is separately demonstrated. Replace/append require the whole-file SHA-256 base hash; create forbids it and requires absence. Replace's `old_text` must occur exactly once. `new_text` is at most 64 KiB, resulting file at most 1 MiB and must meet the verified account file-size limit. At most 20 pending edits, 60 proposals/hour, expiry 15 minutes. No hidden, symlinked or outside target is writable.

The owner page is outside model control: escape HTML and visibly represent bidi, invisible/control characters, line endings and trailing whitespace; use `frame-ancestors 'none'`. Bind immutable ID, exact path, old/new bytes and expiry to one atomic pending-to-decision transaction; enqueue at most one apply, recheck stop conditions, and make retries/recovery idempotent. Validate owner, callback, session, CSRF and expiry. Reuse of an existing owner multi-factor authentication (MFA) session is acceptable; do not claim fresh MFA for every edit.

**Unresolved safety work:** a path check followed by rename/link is not safe compare-and-apply against another host writer; a Sync pause alone excludes neither noncooperating writers nor restarts. Independently review kernel-enforced containment, writer exclusion and restart coordination before enabling writes. Durably journal intent, staged identity, old state and new hash; fsync the staged file, journal and both affected directories in a reviewed order. For create, recover a crash between link and unlink by reconciling the known two-link staged inode before normal link-count checks. Invalid journal, unknown hash, failed durability operation or ambiguous recovery means **Sync stays stopped, writes disabled, alarm raised**. No recovery algorithm is yet proven. Retain pre-images 30 days; restore through a new, approved, base-checked edit.

States: `pending_approval → approved → applying → applied_local`, with `rejected`, `expired`, `conflict`, `failed` and `sync_conflict` exits. **`applied_local` is the only success claim.** Sync logs, `sync-status`, unchanged local hash and “Fully synced” do not prove remote durability. Remote edits can arrive during a pause; the base hash proves only local freshness. Pin Headless Sync, verify conflict strategy `conflict`, never silently merge, and stop on ambiguity. One sync method per device; test interrupted uploads and two-device behavior. Actual Sync behavior and remote confirmation remain unverified.

## Remote edge and operations

- **Identity:** provisionally Cognito Essentials with managed login, explicitly approved pre-registered clients and exact callback URIs; disable open dynamic client registration (DCR) and unapproved client-ID metadata document (CIMD) routes, inventory previously registered clients and enforce a `client_id` allowlist. Public client IDs and Proof Key for Code Exchange (PKCE) do not authenticate the client instance. Never weaken checks for compatibility.
- **OAuth:** protected-resource metadata and resource-server identifier use the canonical MCP URL. Validate access-token signature, issuer, expiry, owner, `token_use`, allowed client ID, exact resource-bound audience (`aud`) and fully qualified scopes; no missing-audience fallback. Invalid token: 401 with `resource_metadata`; insufficient scope: 403 with `insufficient_scope`, required scopes and metadata. Maximum access-token lifetime one hour; offline validation cannot immediately revoke an unexpired token. Test emergency allowlist removal, propagation and restart. For supported public clients test refresh rotation, 30-day original validity, 10-second retry grace, reauthentication and races. Origin validation and provider/client compatibility remain unverified.
- **Host:** one always-on EC2 instance, encrypted persistent EBS, Caddy and no public SSH; Session Manager (SSM) for administration. Provisional `us-east-1`, `t4g.small`, Amazon Linux 2023, standard CPU credits, pinned AMI and Node, 8 GiB root plus separate 20 GiB data volume, Elastic IP, IMDSv2 and inbound TCP 443 only. TLS-ALPN issuance and renewal with port 80 closed require G2 rehearsal. Schedule and monitor patches. Pulumi defines infrastructure; its language and state backend remain undecided. SSM documents perform setup. Deployment is an Operation.
- **Isolation:** independently review a minimal filesystem namespace and Unix permissions. `ProtectSystem=strict` does not prevent reads; `InaccessiblePaths` is not a durable boundary after path recreation. Explicit shared group, setgid directories and compatible modes/umasks must work for both users on Sync-created, created and replaced files. Protect Sync home and secrets from the MCP user.
- **Secrets and logs:** Parameter Store `SecureString` for applicable OAuth/session secrets; owner types Obsidian credentials interactively via SSM, never command line, user data, repo or logs. Forward no tokens, note contents, clear paths, queries, snippets or diffs. Use keyed path HMAC, 30-day retention; filter or suppress all Headless Sync output before every sink and protect its raw files. Verify canaries in failure paths as well as success.
- **Recovery:** One-month Sync history is owner-confirmed, subject to future operational verification, and the owner accepts the limitations described above. Independent encrypted backup, e.g. snapshots and restic to versioned storage, and isolated restore testing are recommended but optional, not go-live conditions. If implemented, verify least-privilege access, retention, protected keys and dependencies, and trustworthy recovery points; missing or unverifiable evidence must not be represented as trusted recovery. No recovery capability is yet proven.
- **Host replacement:** quarantine old volume, journal and Sync state. Never connect an old restored tree to live Sync. Before connecting a fresh empty destination, independently demonstrate a boundary preventing remote uploads/deletions and other mutations during setup, restart and cutover; independently obtain owner-approved complete path/content/exclusion reference, enforce a stable remote snapshot or freeze, detect concurrent changes, compare the complete download and obtain owner approval. If any part cannot be established, stop without connecting live. No read-only remote capability is assumed.
- **Monitoring and cost:** CloudWatch/SNS alarms cover host/service failures, disk, memory, Sync, certificate, authentication abuse and failed apply/recovery; monitor backup/restore if implemented. USD 30/month is an all-in **target, not a cap**; include Sync, domain, DNS and all AWS costs. Budgets are delayed, may overshoot, and stopped instances still incur storage/IP costs. The owner owns `mitramejia.com` at Namecheap and wants to transfer its registration to AWS later; the transfer is not complete. The hosting domain or subdomain has not been selected. `mitraos.app` was previously considered, but its availability and price are unverified, and no purchase decision has been made. This is not authorization to make AWS changes. Present a full initial/renewal/DNS estimate for explicit owner approval before any registration or provisioning.

## Verification and exact go-live gates

All gates are **open and unverified**. Record evidence; do not treat prototypes or documentation as product acceptance.

**Future deterministic self-verification:** Integrate the app's checks with the Personal OS monorepo's Moon workflows and CI. Pin a reproducible Rust toolchain and dependencies, and provide substantive format, lint, unit and integration checks, not placeholders or fake tests. Routine automated checks must run offline without credentials, secrets, cloud deployment or live systems, using generated per-run synthetic fixtures. These requirements describe future implementation, not existing checks or proof that any gate has passed. Offline infrastructure assertions do not replace separately authorized real disposable provider rehearsals.

### Self-verification and PR readiness — planned, not implemented

The source snapshot described the repository as an empty scaffold, but that inventory is historical and must not be treated as the current state. Inspect the actual checkout and existing workflows before implementing this plan. Native manifests own checks and Moon orchestrates them. Do not introduce empty scaffolding or a passing no-op suite to make this plan appear complete.

The separate [Self-verification and PR readiness milestone](https://linear.app/mitra-mejia/project/obsidian-and-readwise-workflow-f6bfd389dc20) complements M1–M6, rather than adding a product stage or replacing G1–G10. Deliver it incrementally alongside real M1 slices, before claiming their PRs ready: [MIT-93](https://linear.app/mitra-mejia/issue/MIT-93/wire-reproducible-offline-app-checks-into-moon-and-ci) owns orchestration, [MIT-94](https://linear.app/mitra-mejia/issue/MIT-94/make-synthetic-app-verification-substantive-and-safe) reusable test safety and substance, and [MIT-95](https://linear.app/mitra-mejia/issue/MIT-95/define-bounded-independent-pr-review-roles) the role and PR contract. MIT-38 retains the actual M1 acceptance; coordinate with existing MIT-61, MIT-62 and MIT-78 harness work rather than duplicate it.

```text
real app slice + spec
       |
       v
native app checks --> Moon task graph --> CI on macOS + Ubuntu
       |                  |                    |
       +--- redacted evidence and failures ----+
                          |
              independent review axes
               /                 \
       repo standards          issue/spec
               \                 /
        verified findings -> bounded fixes -> recheck changed diff
                          |
                 human PR approval
```

**Check contract.** Pin the Rust toolchain and dependency lockfiles; document reproducible environment bootstrap, integrity/provenance and dependency update review. Bootstrap may fetch reviewed pinned artifacts; the subsequent check phase runs offline from a pre-provisioned clean environment, without credentials, live systems or real data, including every child process and transitive dependency. Enforce isolation, not just intent. Fail if prerequisites are missing rather than silently fetching. Operations, including deployment and provider rehearsals, are explicitly invoked separately and never dependencies of checks.

When the real app exists, its native commands are the source of truth: for example `cargo fmt --all -- --check`, `cargo clippy --locked --all-targets -- -D warnings`, `cargo check --locked --all-targets`, and `cargo test --locked`, adjusted to the actual workspace and toolchain. Define separately observable unit and integration invocations for the real test targets. Moon tasks call those native commands; CI invokes the same required graph and reports each target. Cache keys must include relevant sources, toolchain, lockfiles and task inputs; do not cache nondeterministic fixture state or reuse untrusted artifacts. Test local/CI parity and deliberate failures. No required target may succeed when absent, empty, failed or unexpectedly skipped; explicit platform-specific exclusions such as AC12 subcases report their reason and never claim full coverage. Enforce expected test discovery/counts and artifact production rather than trusting an exit code alone.

Generate isolated, per-run synthetic vaults, manifests and outside sentinels, and clean up safely. Exercise app interfaces and real temporary filesystems, protocol-only stdout, positive and negative behavior, failure handling and no mutation. Trace tests to implemented requirements, use independent expectations where feasible and demonstrate that an intentional behavioral regression is caught. Avoid tautological constants, source-text assertions for user-visible behavior and success-only mocks; no fake tests. Add applicable app-level tests as each feature arrives. Property or mutation tests are optional tools for demonstrated risks, not arbitrary coverage thresholds.

For future Pulumi code, native offline tests may use Pulumi mocks to assert infrastructure configuration and failure cases; these are not a real provider preview and establish neither deployed IAM nor provider behavior. AC21's real disposable-provider rehearsal remains a separately authorized Operation after G1. Record command, environment/tool versions, revision, exit status, test counts, skips and reasons, sanitized logs and artifact links; report missing evidence and unrun checks explicitly. Never emit secrets, note contents or real paths. A green check proves only what actually ran.

### Proposed subagent definitions — design only

These are portable role contracts, not installed definitions or an assertion that any harness supports them. Each future definition supplies the following fields: `name`, `purpose`, `inputs`, `permissions`, `constraints`, `deliverables`, `stop_conditions`, and `acceptance`. The orchestrator supplies a resolved fixed base and target revision, repo instructions, scoped task, applicable spec and check evidence; it verifies the diff exists and identifies uncommitted changes rather than silently excluding them. Do not assume agent availability or mandate a universal count.

| Name / purpose | Inputs and permissions | Constraints and deliverables | Acceptance and stop conditions |
|---|---|---|---|
| `implementer` — bounded change | Scoped issue/spec, repo guidance, allowed paths; edit and run safe Checks only | Implement one slice with meaningful tests; return diff, commands, evidence, risks and unknowns. No live access, Operations, merges or out-of-scope edits. | Relevant checks actually run; if spec, prerequisites or safe isolation is missing, stop and report. |
| `standards-reviewer` — independent standards axis | Fresh isolated context, fixed diff, surrounding code and documented repo standards; read and safe Checks only | Do not delegate or edit. Return separately cited rule/heuristic, code location, impact and uncertainty; evaluate test substance and relevant security risks. | Invalid/empty diff or unavailable context is reported, not a pass. Findings are hypotheses requiring verification. |
| `spec-reviewer` — independent intent axis | Another fresh context, fixed diff and authoritative originating spec/issue; read and safe Checks only | Do not delegate or edit. Cite requirement and changed code for omissions, incorrect behavior and scope creep; distinguish unverified requirements. | Missing or inaccessible spec means **not reviewed**, never inferred compliance; invalid diff or unavailable context stops the axis. |
| `reviewer-fix` — bounded corrections | Verified findings, diff, task scope and permitted paths; edit and safe Checks only | Correct validated, in-scope findings, preserve safety, report changed files and rerun results. No autonomous merge or recursive review. | Stop on uncertainty, safety conflict, unavailable evidence or agreed retry/time budget; request human decision. Recheck affected tests and independently review the changed diff. |

Risk warrants a separate appropriately qualified security review where relevant; no agent review proves containment or replaces MIT-86. If isolated reviewers cannot be provided, report that explicitly and require human review; do not relabel the author as independent. Keep standards and spec findings distinct and verify citations against actual files before acting. Limit fix/review iterations to an agreed budget and escalate nonconvergence rather than looping until no findings. A human must approve the PR; checks or agents cannot approve on the owner's behalf.

The PR deliverable states the change and requirements, fixed base/target, evidence with exact commands and outcomes, missing/skipped checks, unresolved findings, assumptions, reversibility, blast radius, security implications and required owner decisions. An illustrative diagram may clarify flow; it is not proof. Demonstrate the workflow on a real slice, including a deliberately seeded meaningful defect and missing-spec case, and record what actually happened. Adoption begins with native checks and real tests, then independent review where available, then bounded fix/retro improvements as justified; no fixed threshold, fixed fleet size or benchmark claim is implied.

**Design influences, not evidence of effectiveness:** Matt Pocock's [code review skill](https://www.aihero.dev/skills-code-review) separates standards and spec reviews in fresh contexts and explicitly reports missing specs; his [PR bottleneck talk](https://ai.engineer/talks/LlgiOCmFG_w-fixing-pr-bottleneck) discusses meaningful tests, separate review and risk-aware PRs. Robert Martin's [Swarm Forge demonstration](https://cleancoders.com/episode/agentic-discipline-6) illustrates specialized roles; his later [Aviator interview](https://www.aviator.co/podcast/uncle-bob-martin-ai-clean-code) describes changed views, relaxed thresholds and human responsibility. These are practitioner perspectives, not measured benchmarks or prescriptions to adopt a fixed swarm, stop human code review, or treat mutation testing as proof.

**M1 acceptance (AC1–AC13):** generated per-run fixture and manifest on macOS and Ubuntu; prove no escape, symlink/special-file/hard-link exposure, exact on-disk name matching including APFS normalization, serialized budgets, UTF-8 pagination and forged/stale cursors, stable bounded errors, and no fixture mutations. Test list/search completeness, deterministic ordering and search folding/budgets with an independent reference; use a sparse large-file memory test where supported. AC12 exercises actual Rust list, search, pagination and apply, outside-name/content sentinels, ancestor swaps after final checks and moved held directories; assert hooks fired and no outside/hidden names, content or mutations. Tests alone are not proof. The `rmcp` Rust client drives both protocol eras; raw JSON-RPC and a stdout tee independently check negotiation, errors and protocol-only stdout. Claude Code smoke is recorded but not gating. Device-node and sparse-file subcase skips require stated reasons.

**Later acceptance:** AC14 tests actual OAuth edge, audience, scope, token types, deny propagation and precise 401/403 challenges. AC15 tests actual browser rendering, byte binding, expiry, concurrent decisions, retries and restarts. AC16 injects crashes and failed fsyncs at journal, staging, link/unlink and directory durability boundaries, including repeated recovery and AC12/exclusion. AC17 proves pause failure leaves data unchanged, safe-only resume and `applied_local` semantics. AC18 checks secret/name/content canaries in all local/forwarded logs, metrics and alarms, including response middleware and failures. AC19 backup restore checks are optional unless an independent backup is implemented. AC20 tests exact client/account/platform/version. AC21 checks Pulumi infrastructure security assertions and tests real disposable provider IAM behavior; restic tests apply if implemented, not mocked infrastructure alone. Automated tests must not deploy to the cloud or use secrets; real provider rehearsal is a separate, explicitly authorized Operation on disposable resources after G1.

| Gate | Required before | Evidence required |
|---|---|---|
| **G1 Cost/account** | Any paid resource | Dated regional estimate includes Sync, domain purchase/renewal, DNS, IPv4, storage, retained versions, backup checks and transfer; account eligibility, actual-spend alerts and tested stop action; disclose overshoot and residual storage/IP charges. |
| **G2 Host baseline** | Exposing any endpoint | AC21; external Elastic IP scan shows only 443; Session Manager works; no SSH daemon. Rehearse TLS issuance and renewal with port 80 closed. |
| **G3 Auth** | Exposing MCP endpoint | AC14 and disposable-pool discovery, S256, approved registration/callback, resource on authorization and token requests, audience/scopes and exact 401/403 headers. Test managed login, approval owner/session expiry, native callback and refresh rotation; retain no tokens. Failed clients unsupported. |
| **G4 Confinement** | M3 | Reviewed minimal namespace and permissions; direct MCP service-user denial of unrelated files, Sync secrets and `.obsidian` after deletion/recreation. Test common group and both users on Sync-created, new and replaced notes and actual Sync updates. Independently reviewed containment and AC12 remain separate blockers for real-vault reads and writes. |
| **G5 Headless Sync** | Real-vault connection | Synthetic fakes first; actual two-device and provider behavior, interrupted setup/restarts and host-loss rehearsal remain blocked pending an owner decision on a safe procedure, not replaced by fakes. Verify canary absence in local/forwarded logs and alarms, and protect raw Sync files. Before any real connection, independently demonstrate an enforced remote-mutation boundary, stable independent trusted path/content/exclusion reference, change detection and safe cutover. Any unverified boundary or evidence blocks progress; no read-only Sync capability is assumed. |
| **G6 Pause/resume/offline** | Enabling writes, M4 | 100 pause/apply/resume cycles; interrupted uploads; enforced exclusion of all restarts and writers; two-user create/replace/Sync updates; fail-closed recovery. Restore exercises remain isolated and unsynced. |
| **G7 Conflicts/status** | M4 | Verify `conflict` strategy and two-device behavior; unexpected merge or ambiguity stops writes. Status/logs do not prove remote durability; success is only `applied_local`. |
| **G8 Recovery decision** | Planning and future operations | Record the owner's acceptance of relying on one-month Sync history and its limitations. Verify available history, account configuration, retention and behavior in a future separately authorized operation; no verification or restore is claimed. The owner made independent backup and isolated restore optional, but reconciliation with MIT-86 remains open. Do not designate an unverified recovery point trusted. |
| **G9 Client** | Listing a client supported | AC20 for exact product, account, platform and version; inspect actual native callback host/path/port, session/consent, resource audience/scopes, refresh rotation, retry races, expiry and reauthentication. Redact tokens; failed clients unsupported. |
| **G10 Real vault** | M5, then M6 | G1–G8 as applicable. Reconcile the MIT-86 recovery conflict before treating the affected rollout as cleared. The previously required 14-day disposable remote write trial remains unresolved pending a safe evidence-backed owner decision, not waived. Owner explicitly starts narrow invented-note-folder read-only M5 only when applicable gates are resolved. After recorded M5 results, separate human approval of a defined limited write test and G9 per client precede M6; the folder is not isolation. |

**Stop conditions:** S1 client needs weakened authentication → unsupported. S2 no provider satisfies server/owner token binding → no endpoint. S3 lost/unexplained change → disable writes until explained and fixed. S4 failed optional restore → do not claim recoverability; investigate and inform owner, without imposing a restore-test go-live requirement. S5 forecast exceeds budget → stop and re-plan before additions. S6 unconfirmed pause/restart/writer exclusion, failed durability, invalid journal or unknown recovery → Sync stopped, writes disabled, alarm. S7 Sync release breaks a gate or terms exclude use → pin old version, remain read-only. S8 G4 fails → do not expose endpoint. S9 secret, token or note content in repo/logs/alarms → stop, rotate secret, purge data before resuming.

## Open details and source conflicts

- **MIT-86 recovery conflict:** MIT-86 requires an independent backup and restore verification; the newer owner decision makes both optional for go-live and accepts reliance on one month of Sync history with the limitations above. This spec records the decision but does not amend or close MIT-86. The owner still needs to reconcile the ticket and the affected rollout gate before rollout can be cleared; no backup, restore, or recovery capability has been verified.
- Actual Rust containment, race handling, writer exclusion, durable recovery, server/client protocol compatibility, OAuth provider behavior, Sync conflict/restart behavior, client support, TLS, IAM, pricing and recovery remain **unverified**. The owner has one remote vault. Real-vault operations are not disposable fixtures; provider tests lacking a safe approved procedure remain blocked.
- **User decisions supersede conflicting source fixture/search wording:** reject exact `..` traversal components, not ordinary `..notes` as traversal; the independent leading-dot exposure rule still hides `..notes/a.md`. Filename search may include exposed binary files by name/path only; content search is restricted to supported text files. Acceptance must exercise both distinctions without relaxing exposure, containment or budgets. A window-only UTF-8 check does not establish whole-file validity; preserve the stated per-window read behavior and whole-file search check. The signed source retains its historical conflicting wording and review anchors.
- Budgets and memory bound require measured values. Root/ancestor movement must fail closed under the eventual reviewed design. Exact protocol/client-specific behavior must be tested, not inferred from spike results.
- **Acceptance staging is unresolved:** M1 is read-only, but AC12 also calls for exercising apply. Do not infer that M1 exposes writes; define when the apply subcase becomes applicable without weakening the later write gates.
- **Gate ordering needs resolution:** M3/M4 preparation allows local fakes and synthetic data, while G4–G7 name M3/M4 as thresholds and require some actual provider behavior that has no approved safe procedure. Treat provider-dependent requirements as blockers for the affected rollout, not as already satisfied or as permission to connect a real vault. Clarify which purely local preparation can proceed.
- **Error-table dependency:** the snapshot refers to a complete error and protocol distinction table in the signed source, which is not included here. Obtain it or resolve the missing contract before implementing those distinctions; the abbreviated mapping above is not claimed complete.

## Provenance

Source for this repository export: the unsigned clean snapshot `FINAL-obsidian-mcp-spec.md`. It identifies a signed Remargin design (`realm/designs/obsidian-mcp.md`, revision 12 safety supersession and later operational corrections) and sibling ADRs 0001–0007 as its sources. The snapshot says ADR 0005's former TypeScript decision was withdrawn while its containment blockers remain active. Those signed sources, their detailed acceptance/error tables, and historical review threads are not included in this export; consult them if available for implementation-level detail, and report missing source evidence rather than claiming full spec review. The snapshot records Pulumi and the explicit user decisions above as superseding conflicting provisional wording; all other safety constraints remain active. MIT-88 is cited for the exposure and search decisions and remaining implementation and acceptance work.
