---
status: accepted
date: "2026-12-07, 2026-12-31"
---

# Run OpenCode as the managed background service, not `opencode serve`

The host runs OpenCode's background service under systemd. It listens on localhost only, with remote access off, and Tailscale Serve publishes it to the tailnet over HTTPS. Remote access is off when `service.json` has no `remote` key. OpenCode's docs say pairing, which the iPhone app uses, requires this mode. Never run `opencode pair --remote`: it exposes the server to the internet, and after its prompt has been accepted once, later runs skip it.

Update 2026-12-31: this ADR originally said a plain `opencode serve` cannot pair, and bound the service to the Tailscale IP. Local tests on v2.6.7 showed that `opencode serve` can issue working pairing links, but the decision stands for another reason. With `opencode serve`, an ordinary `opencode` command on the host can start a second server on the same data, and [two servers can then drive the same chat](https://github.com/anomalyco/opencode/issues/51213). With the background service, commands reuse the running server.

Update 2026-12-31: this ADR also said `remote false`. In v2.6.7, remote access is off when `service.json` has no `remote` key, and OpenCode rewrites the older `"remote": false`, dropping the key (read in source, not run). The host's file therefore has no `remote` key, as the [design](../designs/opencode-remote-host.md#opencode-service) says.

## Consequences

- Restart with `systemctl restart`, because `opencode service restart` left the server outside the supervisor's control in the local test.
- systemd runs `opencode serve --service`, whose flag has no description in the CLI help, so pin the version and retest after upgrades.
