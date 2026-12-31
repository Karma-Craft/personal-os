---
status: accepted
date: "2026-12-30, 2026-12-31"
---

# Confine agents on the remote host with an approved-sites list and a sandbox

Agents on the host have a shell and outbound internet access, so a confused or prompt-injected agent could open its own tunnel, for example with `opencode pair --remote --yes`, and expose the host without any inbound rule. Two layers confine them:

1. **Approved-sites list, the main control.** A host firewall lets the OpenCode user, its spare user IDs and the Nix build users out only through a local proxy, which allows approved sites and checks the TLS server name.
2. **Sandbox plugin, the second layer.** Agent shell commands run under bubblewrap, which hides the server password and OpenCode's own server from them.

OpenCode's web reading therefore opens only approved sites. Web search and Context7 go through a local relay that passes on only searches and documentation questions, because both services can also read any page. Sites are added as each automation needs them. The host also holds only low-privilege keys, and an alert fires if remote access is switched on. Its Claude token has no spending cap, only the plan's limits; see [ADR-0016](0016-use-the-claude-subscription-on-the-remote-host.md).

This replaces the 2026-12-30 version of this decision, which relied on the sandbox alone and kept web reading open. A prototype on 2026-12-31 (OpenCode v2.6.7, `opencode-sandbox` commit `ca9f06e`, NixOS in a 1 GiB VM) showed why that isn't enough:

- **Sandbox alone fails.** A planted OpenCode plugin and a planted Git filter each ran code outside it and read the server password. An unapproved site was reachable through an approved one on the same CDN. If the plugin doesn't load, commands run unsandboxed.
- **Approved-sites list alone** stops the network attacks, apart from one unapproved GitHub host, but hides nothing on the machine.
- **Both together** refused all 26 attacks from the agent's shell.

## Considered options

- **Sandbox alone, with open web reading:** rejected; see above. No tested setup kept general web reading and passed every criterion.
- **OpenCode's managed policy (`experimental.server.pair` deny):** rejected. Tested on v2.6.7, it also refuses phone pairing and every non-loopback connection.
- **Detection only:** rejected as the main control. It covers OpenCode's own relay, not other tunnels.
- **Separate VM for the agent on this host:** rejected. It needs nested virtualization and more memory than `t3.micro` has.
- **An AWS Lambda MicroVM per session, with all sites allowed:** rejected. A VM protects the host, but a prompt-injected agent could still send out any private data its session can read, and most planned automations read some. OpenCode's support for remote machines is experimental (v2.6.7), and no AWS provider was found.
- **A VPN alone:** Tailscale controls who connects in, not what the host connects out to.

## Consequences

- An agent can still leak data through an approved site, such as a push to someone else's GitHub repository.
- Code that escapes the sandbox can read the server password and every login on the host. The planted Git filter has no tested fix.
- OpenCode's terminals, formatters, plugins and own Git commands run outside the sandbox, and so do remote MCP servers. Formatters and shell automations are therefore not used on the host.
- Local programs that work for other users, such as `tailscaled` and `nscd`, could get round a firewall based on user IDs, so the OpenCode user is kept away from them.
- Each project's own OpenCode configuration is turned off on the host, so automation agents must come from nix-config.
- With both layers on, agent commands can't download from the Nix cache.
- The full setup was never tested together. It must pass on the owner's PC before the host exists.
