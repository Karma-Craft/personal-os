---
status: accepted
date: 2026-12-04
---

# The vault MCP server and the remote host are separate projects

The always-on OpenCode host and the vault MCP server have independent designs, tickets and gates. They meet only at a small interface: the host provides Unix users, secret delivery, systemd units, encrypted storage and stdio MCP registration. The vault project owns its binary, the LiveSync CLI service, its bucket and its secrets. Neither project's gates block the other's, except that remote-deployment milestones M4–M6 need the host to exist.
