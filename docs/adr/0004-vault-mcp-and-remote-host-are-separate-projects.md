---
status: accepted
date: 2026-12-04
---

# The vault MCP server and the remote host are separate projects

The always-on OpenCode host and the vault MCP server have independent designs, tickets and gates. They meet only at a small interface: the host provides Unix users, secret delivery, systemd units, encrypted storage and stdio MCP registration. The vault project owns its binary, the LiveSync CLI service, its bucket and its secrets. Neither project's gates block the other's, except that the vault project's remote stages need the host to exist.

Update 2026-12-31: the two projects no longer meet. [ADR-0015](0015-keep-the-vault-off-the-remote-host.md) keeps the vault off the remote host, so there is no interface and no remote stage.
