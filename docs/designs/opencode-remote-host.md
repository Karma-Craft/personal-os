# OpenCode remote host — design

> **Provisional design, not approval or evidence of readiness.** Nothing here has been tested, and everything is unverified unless stated otherwise. This document authorizes no AWS change, purchase or deployment. Provisioning, configuration changes on a live host and restore rehearsals are **Operations**: each needs explicit owner approval, and no paid resource is created before the owner approves a dated cost estimate.

## Outcome

An always-on personal OpenCode server on one AWS EC2 instance in `us-east-1`, reachable only from the owner's Tailscale devices. The owner uses it from anywhere: from the OpenCode iPhone app when the laptops are off, from a browser, or from a macOS or Linux terminal with `opencode --server <url>`. The host is for consulting OpenCode, not heavy work. The owner's Linux PC and MacBook keep running OpenCode locally and do the heavy builds.

One owner, one instance. No high availability and no multi-user support.

The [Obsidian vault MCP server](obsidian-vault-mcp.md) is a separate project; see [Interface with the vault MCP project](#interface-with-the-vault-mcp-project).

## Non-goals

- **No public endpoint.** Access is only over the tailnet: no public domain, TLS proxy, open port or internet-facing identity provider.
- **No iOS builds or simulators.** The host runs Linux. Use EAS Build or the office Mac for iOS work.
- **No vault-specific logic.** Vault sync, the LiveSync CLI and the vault MCP server belong to the vault MCP project.

## Architecture

```mermaid
flowchart LR
  Phone[OpenCode iPhone app] --> TS[Tailscale tailnet]
  Browser[Browser web UI] --> TS
  TUI[opencode --server from macOS/Linux] --> TS
  TS -->|Tailscale IP only| Svc
  subgraph EC2[EC2 instance: no inbound security-group rules]
    Svc[OpenCode managed background service, bound to Tailscale IP]
    Svc --> Repos[Repos and toolchains]
    Svc --> MCP[Project-installed stdio MCP servers]
    Svc --> Data[(OpenCode data and config on encrypted EBS)]
  end
  EC2 -->|egress only| Net[Internet: AI providers, GitHub, package registries]
  Admin[Owner admin: Tailscale SSH; Session Manager break-glass] -.-> EC2
```

The security group has **no inbound rules**. The instance's public IPv4 address is used only for outbound traffic. Tailscale connections start from the host, so the tailnet needs no inbound rule either (per Tailscale's design; unverified on this host).

Rejected alternatives:

- A private subnet with a NAT gateway removes the public address but costs roughly USD 32/month plus data charges (unverified), more than the instance.
- IPv6-only egress, because GitHub's IPv6 support is incomplete (unverified).

## Instance and cost

An x86 `t3.micro` (2 vCPU, 1 GiB) with a swap file for short memory spikes. 1 GiB is tight for this workload (see [Risks](#risks)): `t3.micro` is a provisional starting size, not a verified fit. If the memory alarm fires repeatedly, resize up the same family, to `t3.small` (2 GiB, USD 15.18/month) and then `t3.medium` (4 GiB, USD 30.37/month); resizing needs a stop and start. `t3.micro` also earns CPU credits at half `t3.small`'s rate (AWS docs, unverified here), so sustained CPU work throttles sooner. x86 matches the owner's PC, which builds the system (see [Operating system](#operating-system)); on ARM, every package missing from the binary cache would build under emulation.

On-demand prices checked against the AWS Pricing API on 2026-12-21. Instance rates are identical in `us-east-1` and `us-east-2`. Not quotes:

| Item | Choice | Rough cost |
|---|---|---|
| Instance | `t3.micro` | USD 7.59/month |
| Storage | ~30 GB encrypted gp3 EBS | ~USD 2.5/month |
| Network | Public IPv4 address | ~USD 3.6/month |
| Backups | EBS snapshots | ~USD 1.50/month |
| **Total** | | **~USD 15/month** |

The instance is under half the bill; the IPv4 address and EBS do not shrink with instance size. The table omits CloudWatch custom metrics (USD 0.30 each per month beyond the free tier), alarms beyond the first ten, data transfer out, and any resize. A resize to `t3.small` or `t3.medium` changes the total materially, so it needs fresh owner approval under H1 rather than riding the original estimate.

No Savings Plan for now. Revisit after one to two months of real usage. The saving a one-year plan would yield is unverified and could not be checked: `savingsplans:DescribeSavingsPlans` is denied in this account by an explicit SCP deny (verified 2026-12-21), so even read-only Savings Plans calls fail. Treat the option as unavailable until that is resolved with the Organizations administrator.

Monitoring:

- An AWS budget alert on actual and forecast spend.
- CloudWatch alarms for instance status checks, disk and memory. Memory needs the CloudWatch agent.
- OpenCode health from `/api/info` with Basic auth, checked over the tailnet.

## Operating system

The host runs **NixOS** from a server-only `cloud-vm` host in the owner's nix-config repository (Linear MIT-106, which blocks MIT-105).

- **Ownership.** Pulumi in this repository owns everything outside the operating system: the instance type, region and pinned NixOS AMI ID, plus Tailscale and 1Password items. nix-config owns everything inside it.
- **Provider-neutral.** `hosts/cloud-vm/default.nix` has no cloud-provider settings. AWS specifics live beside it in `hosts/cloud-vm/hardware-aws.nix`, the way `hosts/nixos/hardware.nix` sits with the desktop host: the NixOS Amazon image module (boot, disks, drivers, EC2 metadata) and the Session Manager agent. Moving to another provider means a new hardware file and a new Pulumi stack, not changes to `cloud-vm`. The host record targets `x86_64-linux` because the owner's PC builds it.
- **Reuse.** The host imports nix-config's shared Home Manager layer, so it gets the same OpenCode configuration, MCP servers and skills as the laptops. nix-config's `modules/nixos` is a desktop configuration (Hyprland, Steam, Ollama, firewall off), so it is first split into a base layer and a desktop layer; `cloud-vm` imports only the base.
- **`cloud-vm` declares:** Tailscale with an auth-key file and Tailscale SSH; the firewall; the OpenCode service user with linger, so the service starts at boot without a login; `/proc` mounted with `hidepid=invisible`; the swap file; and the one-shot unit that reads secrets with `op read`.
- **Deployment.** The owner's PC builds the system and pushes it over Tailscale SSH (`nh os switch --target-host` or `nixos-rebuild --target-host`). The 1 GiB host never evaluates or builds the configuration. Patching means updating nix-config's pins and redeploying.

## OpenCode service

From the OpenCode V2 docs ([Web](https://opencode.ai/docs/cli/web/) and [CLI](https://opencode.ai/docs/cli/)), reviewed 2026-12-04; behavior on this host is unverified.

OpenCode runs as the **managed background service**, because pairing requires it. `opencode serve` runs the same server in the foreground under systemd or Docker but can't pair, so the iPhone app would need another way to connect (unverified).

Configure the service as the OpenCode service user:

```sh
opencode service set hostname <tailscale-ip>
opencode service set port <port>   # default 49374 on Linux
opencode service set password "$(op read 'op://opencode-host/OpenCode server/password')"
opencode service set remote false
opencode service start
```

Changing a setting stops the service; start it again to apply.

- **Password.** `opencode service set` accepts the value only as an argument (`opencode service set --help`, checked on the owner's workstation 2026-12-07). Reading it from 1Password keeps it out of shell history. It is briefly visible in the process arguments, which `hidepid=invisible` hides from other users. OpenCode stores the password in `~/.config/opencode/service.json`, mode `0600` on the owner's workstation. This is the private configuration file, distinct from the registration file at `~/.local/state/opencode/service.json`.
- **Clients.** `opencode pair` prints single-use links that expire after 5 minutes. Paired sessions stay signed in until the server password changes, which signs out every session; browser cookies expire after 400 days (OpenCode Web docs, reviewed 2026-12-21). A captured session is therefore long-lived, and a password change is the only revocation primitive. Terminals connect with `opencode --server <url>` and `OPENCODE_PASSWORD`. Other HTTP clients use Basic auth with username `opencode`.
- **Never run `opencode pair --remote`.** It exposes the server to the internet through OpenTunnel. Once its prompt has been accepted, later runs skip the prompt even after remote access is turned off, so the prompt is no safeguard. Keep `remote false`.

## Tailscale

- The instance joins the owner's free tailnet. Free-plan limits are unverified.
- Key expiry is disabled for the server node, so it doesn't drop off the tailnet.
- Tailscale access rules limit the OpenCode port to the owner's devices.
- **Admin access.** Day to day, the owner uses Tailscale SSH. AWS Session Manager is the break-glass path for when Tailscale fails on the node, for example after key expiry, a broken `tailscaled` upgrade, an access-rule mistake or a full disk. It needs only an instance IAM role with the SSM managed policy and the agent from `hardware-aws.nix`; no inbound rule.

## Secrets

The host concentrates secrets: AI provider API keys, a GitHub fine-grained token limited to specific repositories, the OpenCode password, and whatever installed projects need, such as the vault MCP project's S3 keys and LiveSync passphrase. Secrets never go in a repository, instance user data, command history or logs. Note that EBS snapshots do capture them: a whole-volume snapshot includes the service-account token file, every secret the one-shot unit wrote to disk, `service.json` with the OpenCode password, Tailscale node state, and the sessions database. Rotation does not reach snapshots already taken.

**1Password**, the owner's existing subscription, is the source of truth:

- A dedicated vault, `opencode-host`, holds only this host's secrets.
- A 1Password service account can read that vault and nothing else.
- The service-account token is the one bootstrap secret. The owner places it once, by hand, in a root-owned `0600` file.
- A root-owned unit reads secrets with `op` and gives each one only to the Unix user that needs it, as a `0600` file or a systemd credential.
- A host compromise exposes that one vault, not the owner's other vaults. On suspicion, rotate the token and the vault's secrets.

## Infrastructure as code

**Pulumi in TypeScript** manages AWS, Tailscale and 1Password items, per [ADR-0011](../adr/0011-manage-infrastructure-with-pulumi-in-typescript.md), which already records the CloudFormation rejection and the whole-tailnet `Acl` hazard. This section applies that decision; it does not re-make it.

- **State:** a self-managed S3 bucket (`pulumi login s3://<bucket>`) with versioning and public access blocked. Both of the owner's machines can use it, and Pulumi's lock files prevent concurrent updates. It costs cents per month (unverified). The owner creates the bucket by hand; the stack it stores doesn't manage it. The bucket now exists and already holds the vault sync stack; see the [obsidian-sync README](../../infra/obsidian-sync/README.md).
- **Secrets provider:** a passphrase stored in 1Password and supplied through `op run` as `PULUMI_CONFIG_PASSPHRASE`. Losing it makes the stack's encrypted config unreadable.
- **AWS** (`@pulumi/aws`): the security group, the instance (encrypted EBS, IMDSv2 only, pinned NixOS AMI), the IAM role for Session Manager and the CloudWatch agent, the Data Lifecycle Manager snapshot policy, CloudWatch alarms and the budget.
- **Tailscale** (`@pulumi/tailscale`, v0.30.0 as of 2026-12-07): `Acl` for the tailnet policy, `TailnetKey` for a single-use, pre-authorized, tagged auth key, and `DeviceKey` and `DeviceTags` for the server node. `Acl` replaces the **entire** tailnet policy: import the current policy first, then edit it only in this repository. The provider signs in with a Tailscale OAuth client, because API keys expire within 90 days.
- **1Password** (`@1password/pulumi-onepassword`, v1.2.1): only an `Item` resource plus `getItem` and `getVault` lookups. The stack reads its inputs from items and writes the generated auth key and OpenCode password into `opencode-host`. It can't create vaults or service accounts.
- Pulumi state holds every value the stack creates or reads, so the bucket keeps passphrase-encrypted copies of these secrets.

### Provisioning sequence

1. **By hand, once:** create the state bucket (done), the `opencode-host` vault, its read-only service account and a Tailscale OAuth client. Store the OAuth client and the Pulumi passphrase in 1Password.
2. **First `pulumi up`**, under `op run`: creates the AWS resources and tailnet policy, generates the auth key and OpenCode password, and writes both to 1Password.
3. **Bootstrap over Session Manager:** place the service-account token in its root-owned file. The host reads the auth key with `op read` and joins the tailnet. Then deploy `cloud-vm` from the PC.
4. **Second `pulumi up`:** reconciles the node resources. Note that a node joined with a tagged, pre-authorized key already has its tags, and Tailscale disables key expiry for tagged devices by default ([auth keys](https://tailscale.com/kb/1085/auth-keys), reviewed 2026-12-21), so this step may be a no-op. Confirm what it actually changes before relying on it, and note that changing tags through the API does not alter expiry state.

## Backups and recovery

- EBS snapshots, scheduled by Data Lifecycle Manager, cover the OpenCode data directory (including the sessions database) and configuration.
- Repositories are recoverable from their remotes; the system itself, from nix-config.
- Installed projects own their own data recovery; host snapshots don't replace it.
- A restore rehearsal is required once before the owner relies on the host, and again after major changes to backups.

## Risks

| Risk | Mitigation |
|---|---|
| One box holds many secrets and a full shell; a compromised session or agent can use all of them. | Narrow tokens (fine-grained GitHub token, provider keys with spend limits where available); separate Unix users per project service; no inbound rules; rotate on suspicion. |
| App and web access share a single password. | Bind only to the Tailscale IP; Tailscale access rules; a long random password. |
| `opencode pair --remote` exposes the server to the internet through the `opentunnel.xyz` relay. This is reachable by the OpenCode service user, so a misbehaving or prompt-injected agent can do it deliberately and non-interactively with `--yes`; the first-run prompt is not a control. | Keep `remote false` and check service status after upgrades. **Gate H2 cannot detect this:** the tunnel is established outbound, so no port opens on the instance and an external scan sees nothing either way. No control in this design currently prevents it; see [Open blocking questions](#open-blocking-questions). |
| Tailscale failure or node key expiry locks the owner out. | Key expiry disabled; Session Manager break-glass. |
| Memory pressure on 1 GiB from language servers, MCP servers and agents; `t3.micro` is unverified for this workload and may not hold it. | Swap; memory alarm; resize to `t3.small`, then `t3.medium`. |
| The 1Password service-account token leaks from the host. | Read-only, scoped to one vault; root-owned `0600` file; rotate on suspicion. |
| The Pulumi state bucket or passphrase is lost. | Bucket versioning; passphrase in 1Password. |
| EBS snapshots retain secrets that rotation does not reach, and Pulumi state holds every value the stack creates or reads. | Treat snapshots and state as secret material: restrict who can share or copy them, and re-snapshot after rotation. Gate H6 does not currently cover snapshots, the sessions database or Pulumi state. |
| The service doesn't start after a reboot. | Linger declared in Nix; gate H5. |
| Cost overshoot. | Approved estimate; budget alert; stop or downsize. |
| OpenCode changes pairing, service options or defaults between versions. | Pin the version; read release notes before upgrading; re-run the gates after upgrades. |

## Gates

All gates are **open**. The gate set is also incomplete: it has no gate for the Session Manager break-glass, and H2, H6 and H7 were each found not to establish what they are cited for (see [Open blocking questions](#open-blocking-questions)).

| Gate | Evidence required |
|---|---|
| **H1 Cost** | The owner approves a dated estimate before any paid resource. |
| **H2 No unsolicited inbound** | An external scan of the public IP finds no reachable ports. This proves only that the security group admits no unsolicited inbound traffic. It says nothing about the Tailscale data path, Session Manager, egress, or any relay the host establishes outbound (see Q3), so it must not be cited as evidence of no public exposure. |
| **H3 Tailnet only** | OpenCode is reachable from the owner's tailnet devices, and not from other networks or tailnet devices outside the access rules. |
| **H4 iPhone pairing** | The iPhone app pairs over Tailscale. |
| **H5 Reboot persistence** | After a reboot, the service starts and the iPhone app reconnects without manual steps. |
| **H6 Secret canaries** | Canary secrets don't appear in logs. |
| **H7 Restore rehearsal** | A snapshot restore produces a working host. |

## Interface with the vault MCP project

The host provides:

- an always-on Linux host reachable only over the owner's tailnet;
- Node.js for the LiveSync CLI. The `22.22+` figure previously recorded here is not supported by `vrtmrz/obsidian-livesync`, which declares no `engines` field; the only such constraint found was in a third-party repackage. Confirm the real requirement with the vault MCP project before treating it as an interface guarantee;
- separate Unix users for project services;
- secret delivery to one service user without exposing the secret in a repository, user data, command lines or logs;
- systemd units for project services;
- encrypted storage;
- OpenCode `mcp` configuration in which projects register stdio servers.

The [vault MCP project](obsidian-vault-mcp.md) owns its server binary, the LiveSync CLI service, its S3 bucket and IAM user (live in `us-east-2`, managed by [`infra/obsidian-sync`](../../infra/obsidian-sync/README.md)), the content of its secrets and its own gates. Neither project's gates block the other's, except that the vault project's remote stages (3, remote read-only MCP, and 4, edits) need the host to exist.

The OpenCode service user has a full shell. A project that needs a boundary against it, such as the vault project's LiveSync user, runs as a separate Unix user; the host provides the user, and the project specifies and verifies the boundary.

```mermaid
flowchart LR
  Owner["Owner devices on the tailnet"] -->|Tailscale| Svc
  subgraph EC2["EC2 instance, us-east-1"]
    subgraph OcUser["OpenCode Unix user"]
      Svc["OpenCode service"] -->|stdio| Server["Vault MCP server"]
    end
    subgraph CliUser["LiveSync Unix user"]
      CLI["LiveSync CLI + database"]
      Keys["S3 key + passphrase"]
    end
    Mirror[("Read-only mirror")]
    CLI -->|writes| Mirror
    Server -->|reads| Mirror
  end
  CLI <-->|"sync, egress only"| Bucket[("Vault S3 bucket, us-east-2")]
```

## Decisions

All decisions are made. Recorded by the owner:

| Topic | Decision | Date |
|---|---|---|
| Hosting | Always-on EC2 instance, Tailscale-only, separate from the vault MCP project | 2026-12-04 |
| Region | **Superseded and blocked.** `us-east-1` is impossible: EC2 is denied there by an explicit SCP deny, verified 2026-12-21 against `ec2:DescribeVpcs` and `ec2:DescribeInstanceTypes`. `us-east-2` is the only Region the account permits; `us-west-2` and `eu-west-1` are also denied. Awaiting an owner decision to re-record the Region, which also requires updating ADR-0007, ADR-0008 and both tickets. | 2026-12-07, blocked 2026-12-21 |
| Instance | x86 `t3.micro` to start; resize to `t3.small` or `t3.medium` if the memory alarm fires | 2026-12-07, 2026-12-21 |
| Operating system | NixOS: nix-config's `cloud-vm` host plus `hardware-aws.nix` | 2026-12-07 |
| Egress | Public IPv4, no inbound rules, no NAT gateway | 2026-12-07 |
| Admin access | Tailscale SSH; Session Manager break-glass | 2026-12-07 |
| OpenCode mode | Managed background service | 2026-12-07 |
| Secrets | 1Password service account scoped to one vault | 2026-12-07 |
| Infrastructure | Pulumi in TypeScript; S3 state; passphrase in 1Password; manages AWS, Tailscale and 1Password items | 2026-12-04, 2026-12-07 |
| Restore rehearsal | Required once | 2026-12-07 |
| Savings Plan | Not now; revisit after one to two months | 2026-12-07 |

## To confirm during setup

- 1Password service accounts work on the owner's plan. 1Password's docs list no plan restriction (reviewed 2026-12-07).
- The Tailscale free plan includes OAuth clients. If it doesn't, use an API access token from 1Password and rotate it before it expires.
- ~~Whether the NixOS Amazon image enables the Session Manager agent.~~ Answered: `nixos/modules/virtualisation/amazon-image.nix` sets `services.amazon-ssm-agent.enable = true`. Note this does not rescue the bootstrap, because the module only takes effect once `cloud-vm` plus `hardware-aws.nix` is deployed; see [Provisioning sequence](#provisioning-sequence).
- The OpenCode Home Manager module's `op run --environment` works with a service account.
- `opencode service set --wizard` prompts for the password without echo. If it does, prefer it to `op read` on the command line.

## Open blocking questions

Two adversarial reviews on 2026-12-21 found these unresolved. Each needs an owner
decision; none is a documentation fix, and the design is not ready to provision
until they are closed.

| # | Question | Why it blocks |
|---|---|---|
| **Q1 Region** | `us-east-1` is denied for EC2 by an explicit SCP deny, verified 2026-12-21. `us-east-2` is the only permitted Region. Confirm `us-east-2`, or resolve the SCP with the Organizations administrator. | Every Region statement in this design, ADR-0007, ADR-0008 and both tickets names an impossible Region. |
| **Q2 Bootstrap** | The [provisioning sequence](#provisioning-sequence) is circular: the host cannot read the Tailscale auth key before `cloud-vm` is deployed, because `op`, the secrets unit and the Tailscale service all arrive with `cloud-vm` — but the only stated deploy path is Tailscale SSH, which needs the tailnet. Choose how to break the cycle: deploy the first closure over Session Manager, bake Tailscale into a custom AMI, or pass the key through user data. | First boot has no inbound rules, no key pair and no tailnet. As written the host is unreachable from the moment it starts. |
| **Q3 Agent escape** | The OpenCode service user can run `opencode service set remote true` and `opencode pair --remote --yes`, publishing the server through the `opentunnel.xyz` relay with no interactive prompt and no AWS or Tailscale change. The same user can read or set the server password, and can set `cors` and `env` (including `OPENTUNNEL_API`). Decide the control: remove or wrap the binary, restrict the service user, or accept and detect. | Defeats ADR-0008 and the glossary's "reachable only from the Owner's private network" from inside, by the one principal the risk table already calls dangerous. Gate H2 cannot see it. |
| **Q4 Instance role** | `AmazonSSMManagedInstanceCore` grants `ssm:GetParameter(s)` on `*`, and `CloudWatchAgentServerPolicy` grants `logs:PutLogEvents`, `logs:PutRetentionPolicy` and `cloudwatch:PutMetricData` on `*`. Decide whether to replace them with scoped inline policies. | Gives any process on the host, including the agent, an authenticated AWS exfiltration channel, the ability to destroy log evidence account-wide, and the ability to forge the memory metric the resize plan depends on. |
| **Q5 Passphrase aggregation** | `scripts/pulumi-project.sh` uses one passphrase reference for every project, and this stack's state shares the bucket that already holds `obsidian-sync` state, which contains the vault bucket's write and delete key. Decide whether this stack gets a separate passphrase, and record which vault holds it. | One passphrase plus read access to one bucket yields the host's secrets and the vault bucket's credentials. If the passphrase lands in `opencode-host`, the host can read it and ADR-0010's containment claim fails. |
| **Q6 Restore vs the vault project** | H7 requires a snapshot restore that produces a working host. From vault stage 3 the LiveSync database is on that volume, and [the vault design](obsidian-vault-mcp.md) forbids ever connecting a restored database to the live bucket. Decide how H7 is rehearsed without that outcome. | The two projects' acceptance criteria currently require opposite actions, inside the interface ADR-0004 calls small. |

Related gaps the reviews raised that are not yet reflected above or in the gates:
no gate rehearses the Session Manager break-glass that every lockout mitigation
depends on; Tailscale access rules constrain traffic inbound to the host but not
the host's access to the owner's own devices; the host binds a literal Tailscale
IP with nothing ordering the service after `tailscaled`; snapshots are
same-account and same-Region with no stated retention, RPO or cross-account copy;
1Password is an unacknowledged single point of failure holding the Pulumi
passphrase, the Tailscale OAuth client and the vault passphrases; and a second,
write-capable 1Password credential is implied by the stack writing items but is
never specified. Egress is unrestricted with no flow logs, CloudTrail or
alerting, so "rotate on suspicion" presupposes a detection capability the design
does not build.

## Tracking and sources

- Linear project "OpenCode remote host": MIT-105 (the host) is blocked by MIT-106 (the nix-config `cloud-vm` host, in project Nix Config). MIT-28, which described the superseded public-host design, is canceled.
- OpenCode service, pairing, `serve` and Basic auth statements: OpenCode V2 docs, reviewed 2026-12-04.
- Pulumi provider versions: Pulumi Registry, reviewed 2026-12-07.
- Instance, gp3, snapshot and NAT gateway figures were checked against the AWS Pricing API on 2026-12-21. The Savings Plan percentage at [Instance and cost](#instance-and-cost) remains unverified and could not be checked from this account; see the Savings Plan decision note.
