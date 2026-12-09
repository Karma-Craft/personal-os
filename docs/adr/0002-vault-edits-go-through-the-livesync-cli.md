---
status: accepted
date: 2026-12-04
---

# Vault edits go through the LiveSync CLI, never through vault files

The MCP server only reads files, from a read-only mirror. It never writes them. Approved edits go to one serialized writer that holds a single lock across `sync` → `cat` → `put` → `sync` in the LiveSync CLI. Writing files directly would race LiveSync's bidirectional mirror, and only the database path lets the writer check the base hash and look for conflicts after syncing.

## Considered options

- **Obsidian CLI on the host:** rejected. It needs the desktop app to be running, and Obsidian Headless needs Obsidian Sync, which was cancelled.
- **Desktop app under Xvfb:** rejected as unsupported and fragile.
