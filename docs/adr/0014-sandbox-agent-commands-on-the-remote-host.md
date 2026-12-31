---
status: accepted
date: 2026-12-30
---

# Sandbox agent shell commands on the remote host

Agents on the host have a shell and outbound internet access, so a confused or prompt-injected agent could open its own tunnel, for example with `opencode pair --remote --yes`, and expose the host without any inbound rule. Agent shell commands therefore run in an operating-system sandbox that reaches only approved sites and hides the server password. Known tunnel services are blocked, an alert fires if OpenCode's remote access is switched on, and the host holds only low-privilege, spend-capped keys. OpenCode's own web reading stays open, because the host exists for consulting.

The sandbox must pass a test on the owner's PC before the host relies on it. If it fails, the fallback is an approved-sites list for the whole OpenCode user.

## Considered options

- **OpenCode's managed policy (`experimental.server.pair` deny):** rejected. Tested on v2.6.7, it also refuses phone pairing and every non-loopback connection.
- **Detection only:** rejected as the main control. It covers OpenCode's own relay, not other tunnels.
- **Approved-sites list for the whole OpenCode user:** kept as the fallback. It is stronger, but blocks general web reading.
- **Separate VM for the agent:** rejected. It needs nested virtualization and more memory than `t3.micro` has.
- **A VPN alone:** Tailscale controls who connects in, not what the host connects out to.

## Consequences

An agent can still leak data through OpenCode's web reading or an approved site, so what the host stores matters. MCP servers may run outside the sandbox; the test must establish which do.
