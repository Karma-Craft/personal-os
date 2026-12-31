---
status: accepted
date: "2026-12-07, 2026-12-30"
---

# The remote host has no inbound rules and uses a public IPv4 address for egress only

The security group allows no inbound traffic. The owner reaches OpenCode over Tailscale, administers the host with Tailscale SSH, and uses AWS Session Manager when Tailscale fails. The host keeps a public IPv4 address for outbound traffic only.

## Considered options

- **Private subnet with a NAT gateway:** rejected. It costs about USD 32/month plus data charges (unverified), more than the instance itself.
- **IPv6-only egress:** rejected because GitHub's IPv6 support is incomplete (unverified).

## Consequences

Having no inbound rules does not stop software on the host from opening a tunnel outward. [ADR-0014](0014-sandbox-agent-commands-on-the-remote-host.md) covers that risk.
