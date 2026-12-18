# Obsidian vault sync and MCP server

The owner's **Vault** syncs across a Mac, a Linux desktop and an iPhone with
[Self-hosted LiveSync](https://github.com/vrtmrz/obsidian-livesync) in Object
Storage mode, against an S3 bucket the owner controls
([ADR-0001](../adr/0001-sync-the-vault-with-livesync-over-s3.md)). On top of that
sync, a Rust MCP server lets OpenCode list, read and search notes. It runs over
stdio only and never writes vault files
([ADR-0003](../adr/0003-vault-mcp-server-is-stdio-only.md),
[ADR-0006](../adr/0006-build-the-vault-mcp-server-in-rust.md)). It runs locally on
a desktop first, then on the [OpenCode remote host](opencode-remote-host.md)
against a read-only **Mirror** that the LiveSync CLI keeps current. Edits come
later, and only through one serialized LiveSync CLI writer after per-edit owner
approval ([ADR-0002](../adr/0002-vault-edits-go-through-the-livesync-cli.md)).

Statements about LiveSync, its CLI and OpenCode's MCP and permission behavior
come from their docs and issue trackers, reviewed 2026-12-04. They are untested
unless this doc says otherwise.

## Architecture

```mermaid
flowchart LR
  subgraph Devices["Owner devices"]
    Mac["Mac: Obsidian + LiveSync"]
    Linux["Linux desktop: Obsidian + LiveSync"]
    Phone["iPhone: Obsidian + LiveSync"]
  end
  Bucket[("S3 bucket, us-east-2: encrypted LiveSync data")]
  Mac <--> Bucket
  Linux <--> Bucket
  Phone <--> Bucket

  subgraph Host["Remote host (stage 3+)"]
    subgraph CliUser["LiveSync Unix user"]
      CLI["LiveSync CLI + local database"]
    end
    Mirror[("Read-only mirror: plain files")]
    subgraph OcUser["OpenCode Unix user"]
      OC["OpenCode"] -->|stdio| Server["Vault MCP server"]
    end
  end
  Bucket <-->|sync| CLI
  CLI -->|mirror| Mirror
  Server -->|reads| Mirror

  subgraph Desktop["Local desktop (stage 2)"]
    LocalOC["Local OpenCode"] -->|stdio| LocalServer["Vault MCP server"]
    LocalServer -->|reads| LocalVault[("Local vault folder")]
  end
```

## Stages

Linear project P-MIT-9. Each stage starts only when the previous one works.

| Stage | Linear | What it delivers | Vault access |
|---|---|---|---|
| 1. Vault sync | MIT-158 | LiveSync on every device against the S3 bucket. Obsidian Sync is cancelled. | Devices only |
| 2. Local read-only MCP | MIT-38 | The stdio server on a desktop, reading a local vault folder. | Read-only, synthetic vaults only |
| 3. Remote read-only MCP | MIT-67 | The LiveSync CLI on the remote host keeps a read-only mirror; the server reads it. | Read-only |
| 4. Edits (later) | MIT-83 | Owner-approved edits through one serialized LiveSync CLI writer. | Create first, then replace and append |

Any access to the **Real vault**, including a read, is an **Operation**: the
owner starts it explicitly. Stage 2 runs against synthetic vaults only.

**Gates** before any Real vault read: MIT-86 (containment review), then MIT-87
(go/no-go).

Rehearse stages 3 and 4 on a **Disposable vault** first: its own bucket, keys
and passphrase. A second Pulumi stack with its own `namePrefix` creates that
bucket and IAM user (see the [infra README](../../infra/obsidian-sync/README.md#add-a-stack)).
Until the remote host exists, stages 1 and 2 run on the owner's own machines
([ADR-0004](../adr/0004-vault-mcp-and-remote-host-are-separate-projects.md)).

## Sync setup

Live since 2026-12-14, created by [`infra/obsidian-sync`](../../infra/obsidian-sync/README.md)
with Pulumi in TypeScript ([ADR-0011](../adr/0011-manage-infrastructure-with-pulumi-in-typescript.md)):

- **Bucket** in `us-east-2`, named `<prefix>-<account>-<region>-an`. The
  account's service control policy only allows account-regional bucket names in
  that region. Versioned, public access blocked, and protected from
  `pulumi destroy`, as are its versioning and public-access block.
- **CORS** for `app://obsidian.md`, `capacitor://localhost` and
  `http://localhost`, so desktop and mobile Obsidian can call S3.
- **IAM user**, named after the prefix, with one inline policy: list the
  bucket, and get, put and delete its objects. It covers the whole bucket, not a
  key prefix. One access key, shared by the devices for now.
- **1Password item**, managed by the stack, holding the connection values
  (endpoint, region, bucket) and the access key. Devices copy them from it,
  as the infra README's [Connect LiveSync](../../infra/obsidian-sync/README.md#connect-livesync)
  section describes.
- **Pulumi state** in a separate, versioned S3 bucket in the same account.

The [infra README](../../infra/obsidian-sync/README.md) lists the exact names.

The bucket holds encrypted, chunked LiveSync journals, not plain notes. Only
LiveSync with the end-to-end passphrase can restore them. Keep the passphrase in
1Password, outside every device and host. Pin the LiveSync plugin version on
every device.

### Recovery

Status: verified by a restore test on 2026-12-17 (init, one backup,
`restic check`, restore matching the vault). Not yet observed: the first 7-day
prune and lifecycle expiry, and the bad-prune recovery commands.

Keep an independent copy of the plain files with a daily [restic](https://restic.net/) backup of the
**Real vault** to a second S3 bucket, kept for 7 days. restic encrypts and
deduplicates, and its snapshots are separate from LiveSync's journals, so a
bad sync cannot overwrite them. A plain `aws s3 sync` of `plain/` was
considered and dropped: it would copy a damaged vault over a good copy, and
it stores notes unencrypted. Setup, restore test and risks (same AWS account,
key on the desktop, losing the restic password is unrecoverable) are in the
[obsidian-backup runbook](../../infra/obsidian-backup/README.md).

## MCP server

A Rust app in this repo, built with `rmcp`. OpenCode starts it from its `mcp`
configuration (`type: "local"`, a `command` array). That configuration holds no
secrets: the server needs none. The first slice, lexical path validation, is
[`apps/vault-access`](../../apps/vault-access/README.md).

### Modes

- **Local desktop (stage 2).** Reads a local synthetic vault folder; the Real
  vault waits for MIT-86 and MIT-87. Obsidian may change files during a read;
  stale cursors report it.
- **Remote host (stage 3).** Reads the mirror that the LiveSync CLI maintains.
  It is the only mode that will ever offer edit tools.

### Tools

| Tool | Arguments | Returns |
|---|---|---|
| `list_files` | `dir?`, `cursor?`, `limit?` (1–1000, default 200) | Exposed paths in byte order, one JSON-quoted path per line, and a cursor. |
| `read_file` | `path`, `cursor?`, `max_bytes?` | A UTF-8-safe window of a text file, and a cursor. |
| `search_files` | `query` (1–256 chars), `dir?`, `cursor?`, `limit?` (1–100, default 20) | Literal, case-folded matches on paths and text content, with line, column and a snippet of at most 160 characters. |

Rules the server enforces:

- **Read-only.** No create, delete, rename, attachment editing, frontmatter
  parsing or MCP resources. Read tools advertise read-only hints; tests prove no
  mutation.
- **Paths** are vault-relative and match on-disk names byte for byte. Reject
  absolute paths, NUL, empty, `.` and `..` components, hidden (dot) entries,
  symlinks, special files, hard-linked files, and paths over 1,024 bytes or 64
  components. `..notes` is not traversal, but it is hidden. Unexposed targets
  return the same `E_NOT_FOUND` as missing ones.
- **Search** is literal text, never a user-supplied regex. Path hits may include
  binary files by name; content search covers UTF-8 text only.
- **Budgets.** Results are measured after serialization: 32 KiB by default,
  256 KiB at most. Walk, scan and memory limits are set by measurement in
  stage 2. A page that hits a budget returns `complete: false` and a cursor.
- **Cursors** are opaque and unsigned. They bind the path, offset and a file
  fingerprint, so a changed file returns `E_CURSOR_STALE`.
- **Errors** are MCP tool errors, at most 1,024 characters, with a correlation
  `ref`. stdout carries protocol messages only. Logs never contain note content,
  raw paths, queries or snippets.

Descriptor-relative file operations in Rust help with containment but don't
prove it. Containment needs its own review before the server reads the Real
vault.

## Edits (later)

Stage 4 adds `propose_edit` and `get_edit_status`, in remote mode only. There is
no approve tool: approval happens outside the model's reach. An **Edit** is a
`create`, `replace` or `append` on one `.md` or `.txt` note, bound to its exact
path and bytes.

```mermaid
stateDiagram-v2
  [*] --> pending_approval: propose_edit
  pending_approval --> approved: owner approves
  pending_approval --> rejected: owner rejects
  pending_approval --> expired: after 15 minutes
  approved --> applying: writer takes the lock
  applying --> applied_local: put and sync succeed
  applying --> conflict: base hash differs
  applying --> sync_conflict: conflict branch or merge after sync
  applying --> failed: CLI error or unclear state
  applied_local --> [*]
  rejected --> [*]
  expired --> [*]
  conflict --> [*]
  sync_conflict --> [*]
  failed --> [*]
```

The writer holds one lock across `sync` → `cat` → `put` → `sync`. Before `put`,
it compares the note's whole-file SHA-256 with the edit's base hash (`create`
requires the note to be absent). After the final `sync`, it checks the expected
hash and that no conflict branch or merge appeared.

**`applied_local`** means: the LiveSync CLI's local database holds the new
content, and the following `sync` exited cleanly with a passing check. It does
not claim the upload reached S3, and it never claims other devices have the
edit. They get it when they next sync.

Rules:

- **Create only at first.** Enable `replace` and `append` only after a conflict
  rehearsal on a Disposable vault, and only with owner approval.
- **Never merge silently.** Turn off LiveSync's automatic conflict merging.
  Any conflict on a target note disables writes.
- **Fail closed.** A non-zero CLI exit, a stopped journal or an unclear state
  disables writes and raises an alarm. Never auto-skip a journal.
- **Journal intent first.** Record each edit's ID, path, base hash, new hash and
  current CLI step before running the CLI, so a retry recognizes an edit it
  already applied.
- **Limits.** `new_text` up to 64 KiB, resulting note up to 1 MiB, at most 20
  pending edits and 60 proposals per hour.

## Security

- **Two Unix users** ([ADR-0005](../adr/0005-vault-writer-runs-as-a-separate-unix-user.md)).
  OpenCode launches the server, so the server runs as the OpenCode user, which
  also has a full shell the model can drive. The LiveSync CLI, its database,
  the writer, approval state, the S3 key and the passphrase belong to a separate
  LiveSync user. The OpenCode user may read the mirror through a shared group
  and must not write to any of those.
- **The mirror is bidirectional.** The CLI's `mirror` copies directory changes
  back into the database, so one stray write could reach every device. Only the
  LiveSync user writes there.
- **Secrets** reach the LiveSync user only, through the host's 1Password service
  account ([ADR-0010](../adr/0010-host-secrets-come-from-a-scoped-1password-service-account.md)).
  Never put them on a command line, in user data, in the repo or in logs.
  LiveSync settings files likely contain credentials; never commit or log them.
- **No inbound access.** The host is reachable only over Tailscale
  ([ADR-0008](../adr/0008-no-inbound-access-to-the-remote-host.md)).
- **Never run `fetch --force` or `rebuild --force`** from automation. They
  have caused data loss.
- **Host replacement.** Never connect an old, restored CLI database to the live
  bucket. Start from an empty database.

## Risks

| Risk | Mitigation |
|---|---|
| LiveSync has one maintainer and frequent releases. | Pin plugin and CLI versions everywhere. Read release notes before upgrading. If an upgrade breaks something, stay pinned and read-only. |
| Known data-loss issues: CLI `fetch --force` emptying the database, "Auto-Conflict causes lost data", files deleted after rebuilds. | Never force-fetch or rebuild from automation. Keep bucket versioning and a plain-file copy. |
| Conflict race: a phone edit can land between the writer's first `sync` and `put`. | Base-hash and post-sync checks; automatic merging off; create-only edits first. |
| Not real-time: Object Storage mode syncs on a schedule or on events. | Claim only `applied_local`. Never claim delivery to other devices. |
| Blast radius: one write-capable key, with delete, can corrupt or delete every note on every device. | Versioning; key readable by the LiveSync user only. Later: an alarm on unexpected deletions, per-device keys, prefix scoping, and no delete if LiveSync works without it. |
| Opaque storage: restoring needs LiveSync and the passphrase. Losing the passphrase loses the data. | Passphrase in 1Password; an independent restic backup of the plain files (see [Recovery](#recovery)). |
| Bidirectional mirror: a stray write to the mirror propagates. | Only the LiveSync user can write to it. |
| Approval bypass: a durable "Allow always", a permissive policy, or a shell call to the writer skips per-edit approval. | Choose an approval channel the OpenCode user can't bypass, and test bypass attempts before enabling edits. |

## Open questions

- **Approval channel** for stage 4: a tailnet-only approval page on the host,
  with its own owner authentication, or OpenCode's `ask` permission prompt. The
  prompt is simpler but weaker: OpenCode permissions can't match on tool
  arguments, "Allow always" ends per-edit approval, and it may not show the
  exact bytes.
- **Local interface** between the stdio server (OpenCode user) and the writer
  (LiveSync user), and how it authenticates callers.
- **Host key:** whether the remote host gets its own access key, and when to
  move to per-device keys scoped to a prefix.
- **Backups:** how to keep the plain-file copy, and whether a restore test is
  required before stage 3. The restic backup in [Recovery](#recovery) covers
  the copy, and its restore test passed on 2026-12-17; the first 7-day prune
  and the bad-prune recovery commands are still unobserved.
- **Obsidian's own MCP:** Obsidian's roadmap lists MCP support. Whether to slow
  stage 3+ work until its details are public.

For how changes to this project are checked and reviewed, see the
[bounded review roles and evidence contract](../agents/bounded-review.md).
