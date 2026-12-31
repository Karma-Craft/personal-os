---
status: superseded by ADR-0015
date: 2026-12-04
---

# The vault writer runs as a separate Unix user from OpenCode

OpenCode launches the stdio server, so the server runs as the OpenCode user, and that user has a full shell the model can drive. The LiveSync CLI, the serialized writer, approval state and the S3 keys and passphrase therefore run as a separate Unix user. The OpenCode user may read the mirror but must not write to it, the CLI database, approval state or secrets. The mirror is bidirectional, so a stray write could reach every device.
