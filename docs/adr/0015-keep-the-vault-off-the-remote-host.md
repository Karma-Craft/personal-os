---
status: accepted
date: 2026-12-31
---

# Keep the vault off the remote host

The remote host holds no copy of the owner's Obsidian notes, no LiveSync database and no vault keys. The notes already sync to S3 and the owner's devices. Another copy would sit on an always-on machine where agents have a shell and internet access. The vault MCP server therefore runs only on the owner's desktop.

This cancels the remote read-only stage (MIT-67) and the owner-approved edits that depended on it (MIT-83). It supersedes [ADR-0002](0002-vault-edits-go-through-the-livesync-cli.md) and [ADR-0005](0005-vault-writer-runs-as-a-separate-unix-user.md).

## Consequences

- OpenCode on the remote host can't read the notes. The S3 copy doesn't help, because it is in LiveSync's encrypted format and reading it would need the passphrase and a local copy.
- Away from home, the owner can ask about notes only through OpenCode on the desktop, while it is on.
- There is no plan for OpenCode to edit notes. If that is wanted later, design it for the desktop.
- Restoring a host snapshot can't damage the notes.
