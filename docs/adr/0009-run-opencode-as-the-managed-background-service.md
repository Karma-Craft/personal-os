---
status: accepted
date: 2026-12-07
---

# Run OpenCode as the managed background service, not `opencode serve`

The host runs OpenCode's managed background service, bound to its Tailscale IP with `remote false`, because only that mode can pair with the iPhone app. A plain `opencode serve` unit under systemd would look like the obvious choice, but it cannot pair (per the OpenCode V2 docs, reviewed 2026-12-04; unverified on the host). Never run `opencode pair --remote`: it exposes the server to the internet, and after its prompt has been accepted once, later runs skip it.
