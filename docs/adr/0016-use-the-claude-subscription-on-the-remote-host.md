---
status: accepted
date: 2026-12-31
---

# Use the owner's Claude subscription on the remote host

Chats and scheduled automations on the remote host all use Claude, through OpenCode's built-in Claude Agent provider and the owner's existing Claude subscription. The host signs in with its own one-year token from `claude setup-token`. This adds no AI bill, needs one approved AI site (`api.anthropic.com`), and keeps the host on a provider the PC already uses.

## Accepted risk

Anthropic's terms don't clearly cover unattended jobs run through OpenCode. The owner accepted that risk after seeing the first two passages below. The third was found afterwards and raised with the owner:

- The [consumer terms](https://www.anthropic.com/legal/consumer-terms) forbid access "through automated or non-human means", except with an API key "or where we otherwise explicitly permit it".
- Claude Code's [authentication docs](https://code.claude.com/docs/en/authentication) offer the token "For CI pipelines, scripts, or other environments where interactive browser login isn't available".
- Claude Code's [legal page](https://code.claude.com/docs/en/legal-and-compliance) says subscription sign-in "is designed to support ordinary use of Claude Code and other native Anthropic applications". OpenCode starts the real `claude` program, but isn't an Anthropic application.

All were checked on 2026-12-31.

## Considered options

- **Pay-per-use API key with a spending cap:** rejected. The consumer terms allow automated access with a key, and a cap would limit a stolen one, but it would add an estimated USD 34-38 a month.
- **OpenAI subscription for automations, Claude for chats:** rejected for now. It means a second login on the host and two more approved sites. OpenAI's [terms](https://openai.com/policies/sign-in-with-chatgpt-terms) mention authorized automations, but also say stored tokens must not be in a remote environment.
- **Both providers for everything, as on the PC:** rejected for now, for the same reasons. OpenCode doesn't switch provider at a usage limit, so a second one wouldn't act as a fallback.

## Consequences

- The host shares the plan's limits with the PC. At a limit, jobs fail until it resets.
- Paid extra usage stays off, so there is no surprise bill. But nothing except the plan's limits caps a stolen token until it is revoked.
- No switch was found that turns off Anthropic's hosted web tools on a personal plan. Code that escapes the sandbox and holds the token could use them to get round the approved-sites list in [ADR-0014](0014-sandbox-agent-commands-on-the-remote-host.md). The planted Git filter described there must therefore be fixed before the host is deployed.
- The token can't be refreshed, so the owner must replace it by hand before it expires.
- If Anthropic refuses this use, the fallback is an API key. That needs a new decision, because it adds a monthly cost.
