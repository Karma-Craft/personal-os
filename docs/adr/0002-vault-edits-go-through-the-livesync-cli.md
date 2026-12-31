---
status: superseded by ADR-0015
date: 2026-12-04
---

# Vault edits go through the LiveSync CLI, never through vault files

The MCP server only reads files, from a read-only mirror. It never writes them. Approved edits go to one serialized writer that holds a single lock across `sync` → `cat` → `put` → `sync` in the LiveSync CLI. Writing files directly would race LiveSync's bidirectional mirror. Going through the CLI database lets the writer hold one lock and run a base-hash and post-sync conflict check. LiveSync CLI behavior is unverified (per its README).

## Considered options

- **Obsidian CLI on the host:** rejected. It needs the desktop app to be running, and Obsidian Headless needs Obsidian Sync, which was cancelled.
- **Desktop app under Xvfb:** rejected as unsupported and fragile.
