# Obsidian vault sync and MCP server

The owner's **Vault** syncs across a Mac, a Linux desktop and an iPhone with
[Self-hosted LiveSync](https://github.com/vrtmrz/obsidian-livesync) in Object
Storage mode, against an S3 bucket the owner controls
([ADR-0001](../adr/0001-sync-the-vault-with-livesync-over-s3.md)). On top of that
sync, a Rust MCP server lets OpenCode list, read and search notes. It runs over
stdio only and never writes vault files
([ADR-0003](../adr/0003-vault-mcp-server-is-stdio-only.md),
[ADR-0006](../adr/0006-build-the-vault-mcp-server-in-rust.md)). It runs locally on
a desktop only. The [OpenCode remote host](opencode-remote-host.md) holds no copy
of the notes, and there is no plan for OpenCode to edit them
([ADR-0015](../adr/0015-keep-the-vault-off-the-remote-host.md)).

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

Any access to the **Real vault**, including a read, is an **Operation**: the
owner starts it explicitly. Stage 2 runs against synthetic vaults only.

**Gates** before any Real vault read: MIT-86 (containment review), then MIT-87
(go/no-go).

Rehearse sync behavior on a **Disposable vault**: its own bucket, keys and
passphrase. A second Pulumi stack with its own `namePrefix` creates that bucket
and IAM user (see the [infra README](../../infra/obsidian-sync/README.md#add-a-stack)).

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

The server reads a local synthetic vault folder; the Real vault waits for MIT-86
and MIT-87. Obsidian may change files during a read; stale cursors report it.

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

## Security

- **Secrets.** Never put the S3 key or the passphrase on a command line, in the
  repo or in logs. LiveSync settings files likely contain credentials; never
  commit or log them.
- **Never run `fetch --force` or `rebuild --force`** from automation. They
  have caused data loss.

## Risks

| Risk | Mitigation |
|---|---|
| LiveSync has one maintainer and frequent releases. | Pin plugin and CLI versions everywhere. Read release notes before upgrading. If an upgrade breaks something, stay pinned. |
| Known data-loss issues: CLI `fetch --force` emptying the database, "Auto-Conflict causes lost data", files deleted after rebuilds. | Never force-fetch or rebuild from automation. Keep bucket versioning and a plain-file copy. |
| Blast radius: one write-capable key, with delete, can corrupt or delete every note on every device. | Versioning; the key stays off the remote host. Later: an alarm on unexpected deletions, per-device keys, prefix scoping, and no delete if LiveSync works without it. |
| The AWS free plan ends on 2027-05-16, or sooner if its credits run out. AWS then closes the account and later deletes the sync and backup buckets. | Upgrade the account by 2027-05-01 (see the [account plan](opencode-remote-host.md#aws-account-plan)). |
| Opaque storage: restoring needs LiveSync and the passphrase. Losing the passphrase loses the data. | Passphrase in 1Password; an independent restic backup of the plain files (see [Recovery](#recovery)). |

## Open questions

- **Device keys:** when to move to per-device keys scoped to a prefix.
- **Backups:** the first 7-day prune and the bad-prune recovery commands are
  still unobserved (see [Recovery](#recovery)).
- **Obsidian's own MCP:** Obsidian's roadmap lists MCP support, which could
  replace this server.

For how changes to this project are checked and reviewed, see the
[bounded review roles and evidence contract](../agents/bounded-review.md).
