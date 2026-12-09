---
status: accepted
date: 2026-12-04
---

# Sync the vault with Self-hosted LiveSync over Amazon S3

The owner cancelled Obsidian Sync, so the vault syncs across macOS, iOS and Linux with the community plugin Self-hosted LiveSync in Object Storage mode, against an owner-controlled S3 bucket. This trades an official, managed service for owner control and a sync engine that a separate writer service can drive headlessly through the LiveSync CLI.

## Consequences

- The bucket holds encrypted, chunked journals that only LiveSync and the E2E passphrase can restore, so a separate plain-file copy of the vault is recommended. Losing the passphrase means losing the data.
- The earlier risk acceptance that relied on one month of Obsidian Sync history no longer applies.
- Statements about LiveSync, its CLI and S3 behavior come from its README and issue tracker as reviewed 2026-12-04 and are untested.
- LiveSync has effectively one maintainer, releases often and has known data-loss issues. Pin its versions everywhere and never run `fetch --force` or `rebuild --force` from automation.
- Object Storage mode is not real-time, so other devices see edits only when they next sync.

See [the vault MCP design](../designs/obsidian-vault-mcp.md).
