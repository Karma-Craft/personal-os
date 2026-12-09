---
status: accepted
date: 2026-12-07
---

# Host secrets come from a 1Password service account scoped to one vault

1Password, which the owner already pays for, is the source of truth for the host's secrets. A service account can read only the `opencode-host` vault. Its token is the single bootstrap secret, placed by hand in a root-owned `0600` file. A root-owned unit hands each secret only to the Unix user that needs it. If the host is compromised, the attacker gets that one vault, not the owner's others.
