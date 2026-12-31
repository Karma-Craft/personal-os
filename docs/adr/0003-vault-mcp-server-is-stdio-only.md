---
status: accepted
date: 2026-12-04
---

# The vault MCP server is stdio-only and has no public endpoint

OpenCode starts the vault MCP server over stdio on whichever machine it runs on. Remote access comes only from the OpenCode host on the owner's Tailscale tailnet. This drops the Streamable HTTP transport, Caddy/TLS proxy, Cognito/OAuth identity and public domain from the earlier design, which removes a whole class of authentication and exposure work.

## Consequences

The edit-approval channel can no longer be an owner page behind the public OAuth edge. Choosing a new channel is still an open owner decision.

Update 2026-12-31: the server runs only on the owner's desktop and edits are no longer planned, per [ADR-0015](0015-keep-the-vault-off-the-remote-host.md). It is still stdio-only with no public endpoint.
