# OpenCode remote host — design

> **Provisional design, not approval or evidence of readiness.** Nothing has run on AWS, and everything is unverified unless stated otherwise. This document authorizes no AWS change, purchase or deployment. Provisioning, configuration changes on a live host and restore rehearsals are **Operations**: each needs explicit owner approval, and no paid resource is created before the owner approves a dated cost estimate.

## Outcome

An always-on personal OpenCode server on one AWS EC2 instance in `us-east-2`, reachable only from the owner's Tailscale devices. The owner uses it from anywhere: from the OpenCode iPhone app when the laptops are off, from a browser, or from a macOS or Linux terminal with `opencode --server <url>`. Its main job is to run the owner's scheduled OpenCode automations while the PC and laptops are off; the owner also consults OpenCode on it. It is not for heavy work. The owner's Linux PC and MacBook keep running OpenCode locally and do the heavy builds.

One owner, one instance. No high availability and no multi-user support.

The [Obsidian vault MCP server](obsidian-vault-mcp.md) is a separate project. This host holds no copy of the owner's notes; see [No notes on this host](#no-notes-on-this-host).

## Non-goals

- **No public endpoint.** Access is only over the tailnet: no public domain, TLS proxy, open port or internet-facing identity provider.
- **No iOS builds or simulators.** The host runs Linux. Use EAS Build or the office Mac for iOS work.
- **No Obsidian notes.** The host runs no vault sync and no vault MCP server, and holds no vault keys.

## Architecture

```mermaid
flowchart LR
  Phone[OpenCode iPhone app] --> TS[Tailscale tailnet]
  Browser[Browser web UI] --> TS
  TUI[opencode --server from macOS/Linux] --> TS
  TS -->|Tailscale Serve, HTTPS| Svc
  subgraph EC2[EC2 instance: no inbound security-group rules]
    Svc[OpenCode background service, listening on localhost only]
    Svc --> Repos[Repos and toolchains]
    Svc --> MCP[Context7 MCP server]
    Svc --> Data[(OpenCode data and config on encrypted EBS)]
  end
  EC2 -->|outbound only, OpenCode limited to approved sites| Net[Anthropic API, GitHub, package registries, web search]
  Admin[Owner admin: Tailscale SSH; Session Manager break-glass] -.-> EC2
```

The security group has **no inbound rules**. The instance's public IPv4 address is used only for outbound traffic. Tailscale connections start from the host, so the tailnet needs no inbound rule either (per Tailscale's design; unverified on this host).

Rejected alternatives:

- A private subnet with a NAT gateway removes the public address but costs roughly USD 32/month plus data charges (unverified), more than the instance.
- IPv6-only egress, because GitHub's IPv6 support is incomplete (unverified).

## Instance and cost

An x86 `t3.micro` (2 vCPU, 1 GiB) with a swap file for short memory spikes. 1 GiB is tight for this workload (see [Risks](#risks)). On the PC, OpenCode used about 300 MiB after one chat and one `claude` about 135 MiB in a trivial chat and 157-180 MB in real use (measured 2026-12-31), so 1 GiB would lean on swap and `t3.small` is the likely start. The memory test decides. If it fails on `t3.micro` before the first purchase, or the memory alarm fires later, use the smallest of `t3.small` (2 GiB, USD 15.18/month) and `t3.medium` (4 GiB, USD 30.37/month) that works. No protection is dropped to fit a smaller size, and a bigger size gets its own cost approval. Resizing a running host needs a stop and start. `t3.micro` also earns CPU credits at half `t3.small`'s rate (AWS docs, unverified here), so sustained CPU work throttles sooner. Set CPU credits to `standard`: T3 defaults to `unlimited`, which could bill a runaway agent roughly USD 66/month extra instead of slowing it down. x86 matches the owner's PC, which builds the system (see [Operating system](#operating-system)); on ARM, every package missing from the binary cache would build under emulation.

On-demand prices checked against the AWS Pricing API on 2026-12-21. Instance rates are identical in `us-east-1` and `us-east-2`. Not quotes:

| Item | Choice | Rough cost |
|---|---|---|
| Instance | `t3.micro` | USD 7.59/month |
| Storage | ~30 GB encrypted gp3 EBS | ~USD 2.5/month |
| Network | Public IPv4 address | ~USD 3.6/month |
| Backups | EBS snapshots | ~USD 1.50/month |
| Detection | DNS Firewall, CloudTrail storage | ~USD 1/month (estimate) |
| **Total** | | **~USD 16/month** |

The instance is under half the bill; the IPv4 address and EBS do not shrink with instance size. The table omits CloudWatch custom metrics (USD 0.30 each per month beyond the free tier), alarms beyond the first ten, data transfer out, and any resize. A resize to `t3.small` or `t3.medium` changes the total materially, so it needs fresh owner approval under H1 rather than riding the original estimate. With `t3.small` the total is ~USD 24/month, above the USD 20 monthly budget limit planned in MIT-270, so raise that limit first, to about USD 30. AI use adds no bill: it runs on the owner's existing Claude subscription.

No Savings Plan for now. Revisit after one to two months of real usage. The account's AWS-managed policy denies Savings Plans calls (verified 2026-12-21), so check the saving after upgrading the account plan.

### AWS account plan

Checked read-only on 2026-12-31:

- **Ownership.** The owner signed up through AWS's new experience, so [AWS manages the organization's policies](https://docs.aws.amazon.com/accounts/latest/reference/scps-and-rcps-for-projects.html); there is no separate administrator. The project account has no root user. Protect the owner's AWS Builder ID with two-step sign-in instead.
- **Free plan.** It ends on **2027-05-16**, or sooner if the credits (USD 99.97 left) run out. [AWS then closes the account](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/free-tier-plans.html) and deletes its content after 90 days, including the vault's sync and backup buckets. Stay on it for now and upgrade to the paid plan by **2027-05-01**. The host should use about USD 72 of credits by mid-May if it starts in January. With `t3.small` it would be about USD 107, more than is left: a start on 1 January would run out in early May, only days after the upgrade date.
- **What is allowed.** Dry runs passed for the instance (with `standard` credits, IMDSv2, hop limit 1 and termination protection), a VPC, default EBS encryption and the public-sharing blocks. AWS's published free-plan policy allows CloudTrail, DNS Firewall, CloudWatch, SNS, EventBridge, Budgets, Systems Manager and Data Lifecycle Manager. None of it has been created yet.
- **What is blocked.** GuardDuty and IAM Access Analyzer's analyzers, on the free and paid plans. Unlocking them means [activating advanced features](https://docs.aws.amazon.com/accounts/latest/reference/activate-advanced-features.html), which can't be reversed; the owner chose not to.

### Monitoring and detection

- **Spend.** One AWS budget alerts on actual and forecast monthly spend, and another when the free-plan credits get low.
- **Host.** CloudWatch alarms for instance status checks, disk, memory and `CPUCreditBalance`. Memory and disk need the CloudWatch agent.
- **OpenCode.** The host checks `/api/info` locally and publishes a heartbeat metric every minute; an alarm fires when it stops, which also covers a dead host. A second check opens OpenCode through its own Tailscale HTTPS address, because the local check still passes when Tailscale, Serve or the certificate is broken.
- **Automations.** Every few minutes the host reads each automation's status from OpenCode's API and publishes a metric when one failed, was paused after errors, is overdue, or started a session that failed or never finished. OpenCode's own record isn't enough, because `fired` only means a prompt automation started. The API is marked experimental, so retest it at each upgrade.
- **Upkeep.** Alerts for no completed snapshot in 36 hours, a snapshot policy in its [error state](https://docs.aws.amazon.com/ebs/latest/userguide/monitor-cloudwatch-events.html), a certificate, GitHub token or Claude token close to expiry, and no system update for 30 days. The error state alone isn't enough, because the policy can skip a volume without reporting it. The host can't read the Claude token's expiry date from the token (inferred), so the owner records the date beside it in 1Password. A Claude login that is refused anyway shows up as failed automations.
- **Errors.** A failed systemd service, a service that keeps restarting, a connection refused by the approved-sites proxy or its firewall, or OpenCode's remote access being switched on (`remoteAccepted: true`, or a `remote` route, in `service.json`) each publishes a metric with an alarm. All host metrics use the `CWAgent` namespace, the only one the instance role allows.
- **AWS account.** One CloudTrail trail to a private S3 bucket with expiry. EventBridge rules alert on Session Manager starts, snapshot sharing, security group changes and changes to the trail.
- **DNS.** Route 53 Resolver DNS Firewall blocks AWS's managed threat lists and known tunnel services, and alerts on blocks. It sees only queries sent to the VPC resolver, so a host firewall rule blocks plain DNS to other servers, and Tailscale's "Override DNS servers" stays off. It would also miss a tunnel reached through an approved site's name, so the [approved-sites list](#agent-confinement) remains the main control.
- **Alerts** go to the owner by email through SNS. Each says what is wrong and what to do first, except the budget emails, which AWS writes. A lasting problem sends one email when it starts and one when it ends. Budget emails and emails about a single event have no end email. A weekly test alarm shows the path still works. Combine related signals to stay near the free 10 alarms and 10 custom metrics; a few extra alarms should cost under USD 1/month (estimate, to confirm in H1).
- **Logs** stay on the host, with a size limit, because they can contain secrets or chat content. Shipping them to CloudWatch Logs can come later; it needs a role change.
- **Not detected.** Connections from agent commands that the sandbox refuses before they reach the proxy or firewall, data leaked through an approved site, and a stolen Claude, GitHub or 1Password token used elsewhere. The owner therefore replaces the host's Claude and GitHub tokens every 3 months, although the Claude token lasts a year. A new Claude token isn't known to cancel the old one, so the owner also revokes the old one in the Claude account. Anthropic's docs don't describe how, so test it with the first token.

Rejected: Datadog (costs about as much as the host, and its agent needs memory the host lacks), GuardDuty (blocked, see above) and NextDNS through Tailscale (another provider, and it is built for the whole tailnet).

## Operating system

The host runs **NixOS** from a server-only `cloud-vm` host in the owner's nix-config repository (Linear MIT-106, which blocks MIT-105).

- **Ownership.** Pulumi in this repository owns everything outside the operating system: the instance type, region and pinned NixOS AMI ID, plus Tailscale and 1Password items. nix-config owns everything inside it. The host's code stays in nix-config because that repository is private and already holds the code and its VM test; this one is public. The cost is that some changes, such as a new alert, need both.
- **Provider-neutral.** `hosts/cloud-vm/default.nix` has no cloud-provider settings. AWS specifics live beside it in `hosts/cloud-vm/hardware-aws.nix`, the way `hosts/nixos/hardware.nix` sits with the desktop host: the NixOS Amazon image module (boot, disks, drivers, EC2 metadata) and the Session Manager agent. Moving to another provider means a new hardware file and a new Pulumi stack, not changes to `cloud-vm`. The host record targets `x86_64-linux` because the owner's PC builds it.
- **Server-only Home layer.** The host doesn't import nix-config's shared Home Manager layer. On 2026-12-31 that layer would have added 17 MCP servers (including Gmail and Robinhood), permissions that allow everything, a model and web search that need the PC's own Claude Code login, and over 16 GiB of development tools. The host lists its own modules and sets its own model, search, permissions and MCP servers; a build check fails on any other MCP server. By Owner decision on 2026-12-31, the host does use the PC's agents, skills, commands and instructions, from one shared source in nix-config, as root-owned files the OpenCode user can't change. The PC's plugins, connected tools, permissions and model setup are still not copied. The shared agents keep their own permission rules, and some allow everything, so the limits that must hold against them are in root-owned `policies` and the sandbox. The host keeps the last three system versions and removes older ones; three must fit with 30% of the disk free. nix-config's `modules/nixos` is a desktop configuration (Hyprland, Steam, Ollama, firewall off), so it is first split into a base layer and a desktop layer; `cloud-vm` imports only the base.
- **Connected tools.** The host starts with the Context7 MCP server and web search through a [local relay](#agent-confinement). The automations need some of the owner's accounts, so those are added one at a time, by owner decision: Readwise first, Gmail near the end, and no Robinhood or bank accounts for now. Each automation runs as its own agent that is denied everything except the tools its job needs, read-only where possible, with Code Mode off because it has its own web access. This limits a prompt-injected agent, but not code that escapes the sandbox: every login on the host is readable by the OpenCode user, and remote MCP servers run outside the sandbox.
- **Automations.** They use OpenCode's built-in scheduler, which stores them in its database, so the daily snapshots cover them. One dedicated "Automations" session creates them all, because most pause if their creating session is deleted. OpenCode records that a prompt automation started, not that it succeeded, so a missing result needs its own alert. Shell automations aren't supported: OpenCode restores the configured shell after the sandbox plugin's hook, so the refusing script stops them. They are added one at a time once the host is running; none is needed to build it. One trial, a read-only Readwise digest, ran correctly on the PC on 2026-12-31. Still to test on the host: the sandbox with automations, and memory while one runs during a chat.
- **`cloud-vm` declares:** Tailscale with an auth-key file and Tailscale SSH; the firewall and the rest of the [agent confinement](#agent-confinement); the OpenCode service user, with lingering explicitly off; a systemd system service that runs OpenCode as that user from boot; Tailscale Serve; `/proc` mounted with `hidepid=invisible`; the swap file; the one-shot unit that reads secrets with `op read`; and a pinned `claude` (about 311 MiB) with its self-update off, plus the [wrapper](#opencode-service) that starts it.
- **Deployment.** The owner's PC builds the system and pushes it over Tailscale SSH (`nh os switch --target-host` or `nixos-rebuild --target-host`). The 1 GiB host never evaluates or builds the configuration. Patching means updating nix-config's pins and redeploying. Away from home, the owner deploys by connecting to the PC remotely, for example from the phone; the PC must be on. The owner considered a host large enough to build itself (`t4g.medium`, ~USD 32/month in total) on 2026-12-28 and kept this model to save money.

## OpenCode service

Based on the OpenCode V2 docs ([Web](https://opencode.ai/docs/cli/web/) and [CLI](https://opencode.ai/docs/cli/)) and local tests on v2.6.7 on 2026-12-30. Those tests used loopback only, with stand-ins for systemd and Tailscale Serve; behavior on this host is unverified. Statements marked *(source)* were read in the v2.6.7 source and not run.

OpenCode runs as the **background service**, supervised by systemd ([ADR-0009](../adr/0009-run-opencode-as-the-managed-background-service.md)). A systemd system service runs `opencode serve --service` as the OpenCode user and restarts it if it exits. It listens on `127.0.0.1` only. Tailscale Serve publishes it to the tailnet over HTTPS, so OpenCode doesn't depend on Tailscale being up at boot. Never use Tailscale Funnel, which publishes to the internet.

The service reads its settings from `~/.config/opencode/service.json`: `hostname` `127.0.0.1`, a fixed `port` and the password. Remote access is off because the file has no `remote` key; it is on when the key holds a route *(source)*. OpenCode v2.6.7 rewrites the older `"remote": false` on its next read, dropping the key, and turns an older `"remote": true` into a new route *(source)*.

- **Pairing.** A root command on the host makes pairing links by calling OpenCode's pairing endpoint, `POST /api/pair`, with Basic auth and the password read from its file *(source)*. It prints the link and a QR code under the host's HTTPS tailnet address, and fails when OpenCode isn't running. `opencode pair --url` can't be used: run as the OpenCode user, it is blocked by the firewall, which keeps that user from the server's port; run as root, it could start a second server when OpenCode is down *(source)*.
- **Restarts.** Use `systemctl restart`. In the local test, `opencode service restart` left the server running outside the supervisor's control.
- **Upgrades.** `--service` is listed without a description in `opencode serve --help`, and an [older version reportedly forked](https://github.com/georgernstgraf/opencode-helpers/issues/116) instead of staying in the foreground. Give this host its own OpenCode and plugin pins, separate from the laptops' routine updates, and change them together. Turn off self-updates and rerun the confinement test before deploying an upgrade.
- **Model.** Chats and automations use Claude, through OpenCode's built-in Claude Agent provider and the owner's Claude subscription ([ADR-0016](../adr/0016-use-the-claude-subscription-on-the-remote-host.md)). The default is `claude-agent/sonnet`, and each automation or chat can name another Claude model. `claude-agent/auto` isn't available, because it needs the PC's plugin and classifier. The plan's limits are shared with the PC. At a limit, jobs fail until it resets; there is no fallback.
- **Claude processes.** OpenCode starts one `claude` per active session and stops it after 5 idle minutes *(source)*. `OPENCODE_CLAUDE_PATH` points at a small root-owned wrapper that reads the token file, sets `CLAUDE_CODE_OAUTH_TOKEN` and the switches that limit [background traffic](#agent-confinement), then starts `claude`, so OpenCode's own environment never holds the token. The wrapper is planned (MIT-259), not tried.
- **HTTPS name.** Tailscale Serve needs HTTPS certificates enabled for the tailnet.
- **Password.** The root-owned secrets unit writes it to a file only the OpenCode user can read, and at every start a step running as that user writes the whole of `service.json` from a root-owned template, with mode `0600`. Root never writes into the user's home, where the user could swap the path. It never appears on a command line. This is the private configuration file, distinct from the registration file at `~/.local/state/opencode/service.json`.
- **Clients.** Pairing links work once and expire after 5 minutes. Paired sessions stay signed in until the server password changes, which signs out every session; browser cookies expire after 400 days (OpenCode Web docs, reviewed 2026-12-21). A captured session is therefore long-lived, and a password change is the only revocation primitive. Terminals connect with `opencode --server <url>` and `OPENCODE_PASSWORD`. Other HTTP clients use Basic auth with username `opencode`.
- **Never run `opencode pair --remote`.** It exposes the server to the internet through OpenTunnel. Once its prompt has been accepted, later runs skip the prompt even after remote access is turned off, so the prompt is no safeguard. Keep `service.json` without a `remote` key.

## Agent confinement

Two layers, per [ADR-0014](../adr/0014-sandbox-agent-commands-on-the-remote-host.md). A prototype tested the main parts on 2026-12-31. Two rounds of adversarial review then found further holes in OpenCode's, Tailscale's and the plugin's source; items marked *(source)* were read in source, most of them in those reviews, and haven't been run. The full set has not been tested together.

**Firewall and proxy.** The OpenCode user, its spare user IDs (100000-165535) and the Nix build users can reach only a local proxy, over IPv4 and IPv6. A rule for the OpenCode user alone leaked through both of the others.

- On loopback, these users reach only the proxy, the relay and replies to existing connections, which is what Tailscale Serve needs. EC2 metadata is blocked.
- The proxy checks the TLS server name as well as the requested name, because approved sites on a shared CDN also serve other sites.
- `cache.nixos.org` is reachable only by the Nix daemon.
- The rules live in their own atomically loaded table, because a failed reload of the NixOS iptables firewall can remove its extra rules *(source)*. `opencode.service`, the user's session manager and the Nix daemon all require the table.
- `nscd` and `systemd-resolved` are off, because either can look up any name on an agent's behalf.
- These users can't open Tailscale's local socket. In the pinned version (1.106.3), `tailscaled` checks only the first address of a name and then races all of them, so a name with a tailnet address and a public one can get a connection opened as root *(source)*.
- The sandbox plugin's proxy can't use another proxy, so a hosts-file redirect sends its traffic to a second listener. One list generates the proxy's, the redirect's and the plugin's lists. The plugin's list leaves out `api.anthropic.com`, so agent commands can't reach it.
- The list is one file in nix-config, but not part of the system build. On the host it is a root-owned file outside the system version, so approving a site needs no build or deploy, and a rollback doesn't change it. A command on the PC runs the shared-CDN test, shows the owner the site-fetching question to confirm, sends the file over Tailscale SSH and regenerates the three lists. It then restarts OpenCode when nothing is running, because the plugin reads its policy only when it loads *(source)*. Last, it checks that the new site opens and an unapproved one is refused; if not, it restores the previous list. Away from home, the owner runs it on the PC remotely, as with a deploy.
- OpenCode's own background calls are off, so they don't set off the refused-connection alarm. In v2.6.7 the model list download goes to `models.opencode.ai`, not `models.dev`, and `OPENCODE_DISABLE_MODELS_FETCH=1` turns it off *(source)*. For `claude`, the wrapper sets `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1`, `CLAUDE_CODE_DISABLE_FEATURE_FLAGS=1` and `ENABLE_CLAUDEAI_MCP_SERVERS=false`. In an offline test on the PC with all three, a fake API and a fake token, `api.anthropic.com` was the only host contacted.

**Sites.** The starting list is `api.anthropic.com`, GitHub and npm. OpenAI isn't used, so `api.openai.com` and `auth.openai.com` stay blocked. Before approving any site, test it for the shared-CDN problem and for features that fetch other sites. System services such as Tailscale, Session Manager, the CloudWatch agent and 1Password run as other users and aren't on this list.

**Relay.** Some services read any public page on request, so approving them would let a prompt-injected agent reach any site and carry data out in the address. Exa's MCP server offers [`web_fetch_exa`](https://docs.exa.ai/reference/exa-mcp), and Context7 has a [`/v3/fetch` API](https://context7.com/docs/api-reference/search/read-one-web-page-optionally-narrowed-to-a-question); both work without a key. A local relay, run as its own user, exposes only web search (a query and a result count), Context7's library lookup and its documentation query. OpenCode's built-in search is off. Anthropic's API offers the same feature, for example its [web fetch tool](https://platform.claude.com/docs/en/agents-and-tools/tool-use/web-fetch-tool). Agents can't use it through Claude Code: OpenCode starts `claude` with no built-in tools *(source)*, and its Bash, Write, WebFetch and WebSearch were all refused in the offline test. But no switch was found that turns it off for a personal plan, so code outside the sandbox could use it with the host's token or its own key. GitHub Actions can also run code with internet access.

**Sandbox.** The `opencode-sandbox` plugin, pinned to a reviewed commit, runs agent shell commands and local MCP servers under bubblewrap and guards OpenCode's file tools.

- OpenCode loads plugins separately for each project folder, only logs a failure, and can disable a plugin later *(source)*. A check at startup alone is therefore not enough.
- If the plugin is missing: OpenCode's `shell` is a root-owned script that refuses to run, and root-owned `policies` deny file tools the secret paths; see Settings below. Permissions alone aren't enough: an agent's own rules are applied after the general ones and can lift a general deny, but not a `policies` deny *(source)*. A repeating check covers every open folder, stops `opencode.service` and raises an alert. Automations and Tailscale Serve wait for its first pass.
- If the script itself is missing, OpenCode falls back to a real shell, so the check covers it too.
- Formatters are off, because they run outside the sandbox. Shell automations aren't supported, because OpenCode restores the configured shell after the plugin's hook *(source)*.

**Settings.** The shell, permissions, `policies` and automation agents are set in root-owned `/etc/opencode`.

- Single values there override the user's, but lists merge, so a user-level plugin or MCP server would still load. Root-owned `policies` deny every plugin, MCP server and search provider not named here (`plugin.use`, `mcp.use`, `websearch.use`), and deny file tools the secret paths (`tool.use`) *(source)*. Those paths include the Claude token file, `~/.claude*` and `/proc`, because the `claude` processes run as the OpenCode user with the token in their environment. Claude must stay denied as a search provider too: OpenCode would start `claude mcp serve` for it, with Claude's own tools on *(source)*.
- `service.json` can set environment variables that turn protections off *(source)*. Every start rewrites the whole file from a root-owned template, with no `env` entries and no `remote` key.
- The plugin's root-owned policy can only narrow the user's policy, and the default allows no sites. A matching user-owned copy is written at each start *(source)*.
- `OPENCODE_DISABLE_PROJECT_CONFIG=1` stops a planted project plugin. It also turns off each project's own OpenCode configuration, so automation agents come from nix-config.

**Still to solve:** a Git filter planted in a nested repository runs outside the sandbox when OpenCode checks Git status, and can read the server password. It could also read the Claude token and use Anthropic's hosted web tools to get round the approved-sites list, so this must be fixed before the first deployment. The first fix to try is running OpenCode's own Git inside the same sandbox. Agent commands also can't download from the Nix cache.

## Tailscale

- The instance joins the owner's free tailnet. Free-plan limits are unverified.
- Key expiry is disabled for the server node, so it doesn't drop off the tailnet.
- Tailscale access rules let only four named devices reach OpenCode, through Tailscale Serve on port 443: the owner's iPhone, iPad, MacBook and Linux PC. Everything else on the tailnet is refused.
- Device approval is on, so a new device can't use the tailnet until the owner approves it.
- The host has no access to the owner's other devices. Existing access between those devices is kept.
- Only the PC may use Tailscale SSH to the host, as root. It needs its own rule in the tailnet policy, plus a network rule on port 22, because Tailscale SSH rules can't name a device as the source.
- **Admin access.** Day to day, the owner uses Tailscale SSH. AWS Session Manager is the break-glass path for when Tailscale fails on the node, for example after key expiry, a broken `tailscaled` upgrade, an access-rule mistake or a full disk. It needs only the instance role and the agent from `hardware-aws.nix`; no inbound rule.
- **Instance role.** One inline policy written for this host, with no AWS-managed policies. Session Manager gets `ssm:UpdateInstanceInformation` and `ssmmessages:` `CreateControlChannel`, `CreateDataChannel`, `OpenControlChannel` and `OpenDataChannel`, [AWS's documented minimum](https://docs.aws.amazon.com/systems-manager/latest/userguide/getting-started-create-iam-instance-profile.html) without session logging. The CloudWatch agent gets `cloudwatch:PutMetricData`, limited to the `CWAgent` namespace. It has no Parameter Store or CloudWatch Logs access, so features such as Run Command or log shipping need their permissions added first.
- **Role credentials.** The approved-sites firewall stops the OpenCode user, its spare user IDs and the Nix build users from reaching the EC2 metadata service, which hands out the role's credentials. A Nix build reached a stand-in for it in the prototype.

## Secrets

The host concentrates secrets: a Claude subscription token, a GitHub fine-grained token limited to specific repositories, the OpenCode password, and whatever installed projects need. It never holds the vault bucket's keys or the LiveSync passphrase. Secrets never go in a repository, instance user data, command history or logs. Note that EBS snapshots do capture them: a whole-volume snapshot includes the service-account token file, `service.json` with the OpenCode password, any login OpenCode saves, Tailscale node state, the sessions database, and Claude Code's chat transcripts in `~/.claude`. Rotation does not reach snapshots already taken.

By Owner decision on 2026-12-31, agents may use the GitHub token: agent commands can clone, push and open pull requests with `gh` in the chosen repositories. A tricked agent could push bad code there, or open, comment on or merge pull requests; the limits are the short repository list, the token's few permissions and its expiry date.

**1Password**, the owner's existing subscription, is the source of truth:

- A dedicated vault, `opencode-host`, holds only this host's secrets.
- A 1Password service account can read that vault and nothing else.
- The service-account token is the one bootstrap secret. The owner places it once, by hand, in a root-owned `0600` file.
- A root-owned unit reads secrets with `op` and gives each one only to the Unix user that needs it, as a `0600` file or a systemd credential.
- The host never uses `op run --environment`, which the PC's OpenCode setup uses. That setup starts OpenCode under `op` as the OpenCode user, so on the host the service-account token would have to be readable by that user, where an agent could read it. Instead the token reaches only the `op` command in the root-owned unit.
- The Claude token is `op://opencode-host/Claude/credential`. The owner creates it with `claude setup-token` on the PC. It lasts one year, can't be refreshed and is separate from the PC's login. Paid extra usage stays off in the Claude account, so a stolen token can't run up a bill, but only the plan's limits cap its use.
- The Tailscale auth key is in the `password` field of its 1Password item, and so is the OpenCode password.
- To replace a key, change it in 1Password, rerun the unit, then restart OpenCode. The Tailscale key and the OpenCode password are different: Pulumi generates them, so replace them [through Pulumi](../../infra/opencode-host/README.md#the-hosts-first-secrets).
- A host compromise exposes that one vault, not the owner's other vaults. On suspicion, rotate the token and the vault's secrets.

## Infrastructure as code

**Pulumi in TypeScript** manages AWS, Tailscale and 1Password items, per [ADR-0011](../adr/0011-manage-infrastructure-with-pulumi-in-typescript.md), which already records the CloudFormation rejection and the whole-tailnet `Acl` hazard. This section applies that decision; it does not re-make it.

- **State:** a self-managed S3 bucket (`pulumi login s3://<bucket>`) with versioning and public access blocked. Both of the owner's machines can use it, and Pulumi's lock files prevent concurrent updates. It costs cents per month (unverified). The owner creates the bucket by hand; the stack it stores doesn't manage it. The bucket now exists and already holds the vault sync stack; see the [obsidian-sync README](../../infra/obsidian-sync/README.md).
- **Secrets provider:** a passphrase used only by this project, stored in the 1Password `Cloud Services` vault and supplied through `op run` as `PULUMI_CONFIG_PASSPHRASE`. Losing it makes the stack's encrypted config unreadable. It must never be in the `opencode-host` vault, which the host can read. Each project names its own 1Password item as `passphraseItem` in its `Pulumi.yaml`, and `scripts/pulumi-project.sh` uses only that item, with no default. This project's item is `pulumi-passphrase-opencode-host`; `obsidian-sync` and `obsidian-backup` keep `pulumi-passphrase-personal-os`. All projects share the state bucket.
- **AWS** (`@pulumi/aws`): a small dedicated VPC, the security group, the instance (encrypted EBS, IMDSv2 only with hop limit 1, `standard` CPU credits, a literal NixOS AMI ID), the IAM role for Session Manager and the CloudWatch agent, the Data Lifecycle Manager snapshot policy, the [monitoring and detection](#monitoring-and-detection) resources and the two budgets. It also turns on default EBS encryption and blocks public sharing of snapshots and AMIs in the Region.
- **Private values.** This repository is public. The owner's email address, device names and tailnet name come from 1Password or encrypted Pulumi config, never from code, tests or docs. That includes the tailnet policy. The AWS account ID is already public here, in the state bucket's name.
- **Guardrails.** `protect` and AWS termination protection on the instance, and `protect` on the Tailscale `Acl`. `aws:allowedAccountIds` stops a run against the wrong account. Mock tests cover no inbound rules, IMDSv2, the encrypted volume and the snapshot tag match.
- **Drift and recovery.** Run `pulumi refresh --preview-only --expect-no-changes` before each `up`. The project README covers `stack export`, `stack import`, `state repair` and `cancel`.
- **Tailscale** (`@pulumi/tailscale`, v0.30.0 as of 2026-12-07): `Acl` for the tailnet policy, `TailnetKey` for a single-use, pre-authorized, tagged auth key, and `DeviceKey` and `DeviceTags` for the server node. `Acl` replaces the **entire** tailnet policy: import the current policy before the first `up`, then edit it only in this repository. Leave `overwriteExistingContent` unset, and put the four-device rules in the policy's `tests`. The provider signs in with a Tailscale OAuth client, because API keys expire within 90 days. The host's tag is added to the live tailnet policy by hand before the OAuth client is created, because a client that makes auth keys must be given a tag that is already in the tailnet ([OAuth clients](https://tailscale.com/kb/1215/oauth-clients), reviewed 2026-12-31). The same tag stays in the policy in this repository.
- **1Password** (`@1password/pulumi-onepassword`, v1.2.1): only an `Item` resource plus `getItem` and `getVault` lookups. The stack reads its inputs from items and writes the generated auth key and OpenCode password into `opencode-host`, each in its item's `password` field: that is the only top-level secret field the provider can write, and custom fields must sit in a section. It can't create vaults or service accounts. It signs in through the owner's unlocked 1Password desktop app, as the two Obsidian stacks do, so no write-capable 1Password token exists. The host's own service account is read-only.
- Pulumi state holds resource inputs and outputs, including generated secrets, so the bucket keeps passphrase-encrypted copies of these secrets. The bucket also holds `obsidian-sync` state, which contains the vault bucket's write and delete key; separate passphrases mean one leak doesn't unlock both.

### Provisioning sequence

1. **By hand, once:** create the state bucket (done), the `opencode-host` vault, its read-only service account, the [Claude token](#secrets) and a Tailscale OAuth client. Store the OAuth client and the Pulumi passphrase in 1Password. Print the Emergency Kit (gate H10) and turn on two-step sign-in for the AWS Builder ID. After the first `up`, confirm the SNS email subscription.
   - Add the host's tag to the live tailnet policy by hand before creating the OAuth client, which needs it.
2. **First `pulumi up`**, under `op run`: creates the AWS resources and tailnet policy, generates the auth key and OpenCode password, and writes both to 1Password.
3. **Bootstrap over Session Manager:** first place the service-account token in its root-owned file from a Session Manager terminal, because without it the first deploy has no Tailscale key. The stock NixOS AMI already runs the Session Manager agent and `sshd`, and installs the instance's EC2 public key for root on first boot. From the PC, run the first `nixos-rebuild --target-host` with SSH tunnelled through Session Manager (`AWS-StartSSHSession`), which deploys `cloud-vm`; the host reads the auth key with `op read` and joins the tailnet. Later deploys use Tailscale SSH. `cloud-vm` turns `sshd` off, so afterwards Session Manager gives a terminal but no SSH. If a deploy breaks Tailscale, switch back to the previous system version from that terminal; the host keeps three. If it must rejoin the tailnet, force Pulumi to replace the used single-use key, remove the old device, then rerun the secrets unit and the Tailscale login. Once that works, **empty** `/root/.ssh/authorized_keys` but do not delete it: the image reinstalls the EC2 key at boot whenever the file is missing. Leave the key pair, which is only a public key, in AWS: removing it from the instance definition would replace the instance.
4. **Second `pulumi up`,** with the `hostJoined` setting on: reconciles the node resources, which are off until then because they look up the joined device by its tag. Note that a node joined with a tagged, pre-authorized key already has its tags, and Tailscale disables key expiry for tagged devices by default ([auth keys](https://tailscale.com/kb/1085/auth-keys), reviewed 2026-12-21), so this step may be a no-op. Confirm what it actually changes before relying on it, and note that changing tags through the API does not alter expiry state.

## Backups and recovery

- Daily EBS snapshots, kept for 7 days by Data Lifecycle Manager in the same account and Region, cover the OpenCode data directory (including the sessions database), Claude Code's transcripts and configuration.
- A restore can lose about a day of OpenCode sessions and unpushed code. Losing the AWS account loses the snapshots too; the owner accepts this, because code is on GitHub and secrets are in 1Password.
- Repositories are recoverable from their remotes; the system itself, from nix-config.
- Installed projects own their own data recovery; host snapshots don't replace it.
- A restore replaces the existing instance's root volume from a snapshot, so no second host shares its Tailscale identity and Pulumi keeps managing the same instance (unverified). [AWS requires](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/replace-root.html) a running instance and a snapshot taken directly from its current or a previous root volume. Keep the old volume until the restore is confirmed. Rerun the secrets unit afterwards, so the host uses the current Claude token and not one from the snapshot.
- The snapshot policy targets the instance, not the volume, so a replaced volume stays covered. Confirm that the next snapshot after a restore is of the new volume.
- If the instance is gone, remove the old Tailscale device and start a new instance from the latest snapshot. If there is no snapshot, rebuild from code and lose the sessions.
- A restore rehearsal is required once before the owner relies on the host, and again after major changes to backups.

## Risks

| Risk | Mitigation |
|---|---|
| One box holds many secrets and a full shell; a compromised session or agent can use all of them. | Narrow tokens (fine-grained GitHub token, Claude token with paid extra usage off); separate Unix users per project service; no inbound rules; rotate on suspicion. |
| App and web access share a single password. | Listen on localhost only; Tailscale Serve; Tailscale access rules; a long random password. |
| An agent opens its own tunnel out, for example with `opencode pair --remote --yes`, which exposes the server through the `opentunnel.xyz` relay. No inbound rule or external scan (gate H2) can catch this. | An approved-sites list for everything OpenCode does, sandboxed agent commands, an alert if remote access is switched on, and low-privilege keys, per [ADR-0014](../adr/0014-sandbox-agent-commands-on-the-remote-host.md); gate H8. Data can still leak through an approved site. |
| Tailscale failure or node key expiry locks the owner out. | Key expiry disabled; Session Manager break-glass. |
| Memory pressure on 1 GiB from MCP servers, agents and automations. The prototype used 143 MiB idle and 450 MiB during `npm install`, but a small `nix run` ran out of memory without swap, and real projects will use more. Each active session adds a `claude` process of up to about 180 MB (measured on the PC). | Swap; the memory test picks the starting size; memory alarm; resize to `t3.small`, then `t3.medium`. |
| Anthropic's terms don't clearly cover unattended jobs run through OpenCode, so Anthropic could refuse or limit them. | Accepted by the owner ([ADR-0016](../adr/0016-use-the-claude-subscription-on-the-remote-host.md)). Failed automations raise an alert. |
| A stolen Claude token, or a runaway agent, uses up the plan's limits, which the PC shares. | Paid extra usage off; token file hidden from agent commands and file tools; new token every 3 months; revoke on suspicion. |
| The 1Password service-account token leaks from the host. | Read-only, scoped to one vault; root-owned `0600` file; rotate on suspicion. |
| The Pulumi state bucket or passphrase is lost. | Bucket versioning; passphrase in 1Password. |
| EBS snapshots retain secrets that rotation does not reach, and Pulumi state holds the secrets the stack generates. | Treat snapshots and state as secret material: restrict who can share or copy them, and re-snapshot after rotation. Gate H6 does not currently cover snapshots, the sessions database, Claude Code's transcripts or Pulumi state. |
| The owner loses access to 1Password, which holds the Pulumi passphrase, the Tailscale OAuth client, this host's secrets and the vault passphrases. | Accepted as the one place for secrets. The owner keeps a printed Emergency Kit, with the account password and any two-factor recovery codes, somewhere safe offline; gate H10. |
| The service doesn't start after a reboot. | systemd system service, enabled at boot and restarted on exit; gate H5. |
| The AWS free plan ends on 2027-05-16, or its credits run out, and AWS closes the account. | Upgrade by 2027-05-01; low-credit alert; reminder on 2027-04-15. |
| Cost overshoot. | Approved estimate; budget alert; stop or downsize. |
| OpenCode changes pairing, service options or defaults between versions. | Pin the version; read release notes before upgrading; re-run the gates after upgrades. |

## Gates

All gates are **open**. The reviews found that H2, H6 and H7 each prove less than they are cited for: H2 says nothing about outbound tunnels (see H8), H6 doesn't cover snapshots, the sessions database, Claude Code's transcripts or Pulumi state, and H7 proves a restore only once.

| Gate | Evidence required |
|---|---|
| **H1 Cost** | The owner approves a dated estimate before any paid resource. |
| **H2 No unsolicited inbound** | An external scan of the public IP finds no reachable ports. This proves only that the security group admits no unsolicited inbound traffic. It says nothing about the Tailscale data path, Session Manager, egress, or any relay the host establishes outbound (see gate H8), so it must not be cited as evidence of no public exposure. |
| **H3 Named devices only** | OpenCode is reachable from the owner's iPhone, iPad, MacBook and Linux PC, and not from other networks or other tailnet devices. Only the PC can open Tailscale SSH. The host can't open connections to those devices. |
| **H4 iPhone pairing** | The iPhone app pairs over Tailscale. |
| **H5 Reboot persistence** | After a reboot, the service starts and the iPhone app reconnects without manual steps. |
| **H6 Secret canaries** | Canary secrets, including one in place of the Claude token, don't appear in logs or in OpenCode's own environment, and the host's 1Password token can read only the `opencode-host` vault. |
| **H7 Restore rehearsal** | Replacing the instance's root volume from a snapshot produces a working host, and Pulumi then shows no unexpected change. |
| **H8 Agent confinement** | With the full setup on one machine, first in a VM on the owner's PC, then on the host: agent commands, web reading, Code Mode, Nix builds, Tailscale's socket and automations can't reach or look up an unapproved site or open a tunnel; agent commands and file tools can't read the server password or the Claude token, or change the rules, including when the plugin is missing or fails in one folder; agent commands can't reach `api.anthropic.com`; Claude's own tools and Claude as a search provider are refused; planted user settings don't load; OpenCode stops if the plugin, the refusing script or the firewall rules are missing, and a failed firewall change leaves the rules in place; a chat and an automation fit together in the memory of the chosen instance size, with the real `claude` running against a fake Claude service in the VM; the planted Git filter is fixed; approved sites and web search still work; the host detects remote access being switched on and emits its metric (H11 tests the email). |
| **H9 Emergency access** | With Tailscale stopped on the host, the owner opens a Session Manager terminal from the PC. The owner switches to the previous system version from that terminal. The OpenCode user can't get the instance role's credentials from the metadata service, and the CloudWatch agent still reports memory and disk. |
| **H10 1Password recovery** | The owner confirms that a current printed Emergency Kit is stored offline, before any paid resource. |
| **H11 Alerts** | A test of each alert reaches the owner's email: a failed, a paused and an overdue automation, a stopped OpenCode service, a broken Tailscale address, a failed and a restarting service, low memory, disk and CPU credits, a missing snapshot, a snapshot policy error, an expiring key or Claude token, an overdue update, a connection refused by the proxy and by the firewall, remote access switched on, a blocked DNS lookup and a Session Manager start. Spend and credit alerts are checked by lowering their limits for the test. |

## No notes on this host

Decided 2026-12-31: the host holds no copy of the owner's Obsidian notes, no LiveSync database and no vault keys. The notes already sync to S3 and the owner's devices, and another copy would sit on a machine where agents have a shell. This cancels the earlier plan for the host to run the LiveSync CLI, a read-only mirror and the vault MCP server, per [ADR-0015](../adr/0015-keep-the-vault-off-the-remote-host.md).

The S3 copy doesn't help OpenCode on this host: it is stored in LiveSync's encrypted format, so reading it would need the LiveSync CLI, its passphrase and a local copy.

## Decisions

None is open; see [Open decisions](#open-decisions). Recorded by the owner:

| Topic | Decision | Date |
|---|---|---|
| Hosting | Always-on EC2 instance, Tailscale-only, separate from the vault MCP project | 2026-12-04 |
| Region | `us-east-2`, the only Region where the account's SCP permits EC2 (`us-east-1`, `us-west-2` and `eu-west-1` are denied, verified 2026-12-21). It is also the vault bucket's Region, and instance rates match `us-east-1`. Supersedes the 2026-12-07 choice of `us-east-1`. | 2026-12-07, 2026-12-28 |
| Instance | x86 `t3.micro` to start. If the memory test fails there, or the memory alarm fires later, use the smallest of `t3.small` and `t3.medium` that works. No protection is dropped to fit a smaller size, and a bigger size gets its own cost approval | 2026-12-07, 2026-12-21, 2026-12-31 |
| Operating system | NixOS: nix-config's `cloud-vm` host plus `hardware-aws.nix`; stays in nix-config, not moved to this repository | 2026-12-07, 2026-12-31 |
| Egress | Public IPv4, no inbound rules, no NAT gateway | 2026-12-07 |
| Admin access | Tailscale SSH; Session Manager break-glass | 2026-12-07 |
| Device access | iPhone, iPad, MacBook and Linux PC only; device approval on; no access from the host back to them | 2026-12-30 |
| Agent escape | Approved-sites list as the main control, sandboxed agent commands as the second layer, alert and low-privilege keys ([ADR-0014](../adr/0014-sandbox-agent-commands-on-the-remote-host.md)) | 2026-12-30, 2026-12-31 |
| Web access | Approved sites and web search only; no general web reading, and no VM per session to allow it ([ADR-0014](../adr/0014-sandbox-agent-commands-on-the-remote-host.md)) | 2026-12-31 |
| Bootstrap | First deploy from the PC over SSH through Session Manager to the stock NixOS AMI; no custom AMI, no secrets in user data | 2026-12-30 |
| Instance role | One minimal inline policy for Session Manager and `CWAgent` metrics; the OpenCode user can't reach the role's credentials | 2026-12-31 |
| AI provider | Claude for chats and automations, through OpenCode's Claude Agent provider and the owner's Claude subscription; no API key, and no OpenAI for now; default `claude-agent/sonnet` ([ADR-0016](../adr/0016-use-the-claude-subscription-on-the-remote-host.md)) | 2026-12-31 |
| OpenCode mode | Background service run by systemd, on localhost behind Tailscale Serve | 2026-12-07, 2026-12-31 |
| Secrets | 1Password service account scoped to one vault | 2026-12-07 |
| Infrastructure | Pulumi in TypeScript; S3 state; passphrase in 1Password; manages AWS, Tailscale and 1Password items | 2026-12-04, 2026-12-07 |
| 1Password dependence | Accepted, with a printed Emergency Kit kept offline | 2026-12-31 |
| 1Password writes | Through the owner's desktop app during `pulumi up`; no write-capable token | 2026-12-31 |
| Pulumi passphrase | Separate for this project, in the `Cloud Services` vault, never in `opencode-host`; shared state bucket | 2026-12-31 |
| Obsidian notes | None on this host: no mirror, LiveSync database or vault keys ([ADR-0015](../adr/0015-keep-the-vault-off-the-remote-host.md)) | 2026-12-31 |
| Backups | Daily snapshots kept 7 days, same account and Region | 2026-12-31 |
| Monitoring and detection | CloudWatch with SNS email, CloudTrail, DNS Firewall; logs stay on the host; new Claude and GitHub tokens every 3 months | 2026-12-31 |
| Main purpose | Scheduled OpenCode automations; consulting is secondary | 2026-12-31 |
| Automations | OpenCode's built-in scheduler, not separate programs or Claude's cloud scheduler; added one at a time after the host is running | 2026-12-31 |
| Connected tools | Context7 and web search, then accounts added one at a time for automations; no Robinhood or bank accounts for now | 2026-12-31 |
| GitHub access | Agents may use the host's GitHub token, and may open pull requests with `gh`, in the repositories the Owner chose | 2026-12-31 |
| Same way of working as the PC | The host uses the PC's agents, skills, commands and instructions, from one source in nix-config; the PC's plugins, connected tools, permissions and model setup are not copied | 2026-12-31 |
| Host packages | Every package on the host is installed declaratively with Nix, never by hand or by a script. `gh` is one of them | 2026-12-31 |
| AWS account plan | Stay on the free plan; upgrade by 2027-05-01; don't activate advanced features | 2026-12-31 |
| Restore rehearsal | Required once | 2026-12-07 |
| Savings Plan | Not now; revisit after one to two months | 2026-12-07 |

## To confirm during setup

- 1Password service accounts work on the owner's plan. 1Password's docs list no plan restriction (reviewed 2026-12-07).
- The Tailscale free plan includes OAuth clients. If it doesn't, use an API access token from 1Password and rotate it before it expires.
- ~~Whether the NixOS Amazon image enables the Session Manager agent.~~ Answered: `nixos/modules/virtualisation/amazon-image.nix`, which the stock AMI is built from, sets `services.amazon-ssm-agent.enable = true` and enables `sshd` (nixpkgs source, reviewed 2026-12-28; unverified on a running instance). The PC still needs the Session Manager plugin for the AWS CLI, which is not installed there (checked 2026-12-30).
- ~~The OpenCode Home Manager module's `op run --environment` works with a service account.~~ Dropped: the host never uses `op run --environment`; see [Secrets](#secrets).

## Open decisions

None. Two adversarial reviews on 2026-12-21 raised six questions, and two rounds of spec review on 2026-12-31 left two more. All were closed by 2026-12-31. The last two:

- **AI provider and model.** Claude, with the owner's subscription ([ADR-0016](../adr/0016-use-the-claude-subscription-on-the-remote-host.md)).
- **The planted Git filter.** It must be fixed; accepting it in writing is no longer an option. No fix has been tested yet, and this blocks the first deployment.

Provisioning also needs MIT-106 and the H1, H8 (on the PC) and H10 evidence.

## Tracking and sources

- Linear project "OpenCode remote host": MIT-105 (the host) is blocked by MIT-106 (the nix-config `cloud-vm` host, in project Nix Config). MIT-28, which described the superseded public-host design, is canceled.
- OpenCode service, pairing, `serve` and Basic auth statements: OpenCode V2 docs, reviewed 2026-12-04. The pairing endpoint, that `opencode pair` can start a server, the `remote` key, the model list address and its switch, and the order of permissions and `policies` were read in the v2.6.7 source on 2026-12-31 and not run.
- Claude facts, all 2026-12-31: the offline test ran OpenCode v2.6.7 and Claude Code 2.1.358 on the PC, with no real login. The token's one-year life is from Claude Code's [authentication docs](https://code.claude.com/docs/en/authentication). Nothing ran on the host.
- The 1Password item fields: the Pulumi Registry page for `Item`, provider v1.2.1, reviewed 2026-12-31.
- Pulumi provider versions: Pulumi Registry, reviewed 2026-12-07.
- Instance, gp3, snapshot and NAT gateway figures were checked against the AWS Pricing API on 2026-12-21. AWS account state was checked read-only, with EC2 dry runs, on 2026-12-31.
