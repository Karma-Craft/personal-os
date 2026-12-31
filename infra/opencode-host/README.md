# opencode-host

Pulumi program (TypeScript) for what surrounds the **Remote host**: its AWS
network, DNS blocking, instance, role, daily snapshots, audit trail and email
alerts, its Tailscale sign-in and its first secrets in 1Password. nix-config
owns everything inside the operating system. See the
[design](../../docs/designs/opencode-remote-host.md) and ADRs
[0007](../../docs/adr/0007-run-opencode-on-an-always-on-ec2-instance.md),
[0008](../../docs/adr/0008-no-inbound-access-to-the-remote-host.md) and
[0011](../../docs/adr/0011-manage-infrastructure-with-pulumi-in-typescript.md).

**Status: nothing is deployed.** The stack doesn't exist yet, and no command
here has run against AWS, Tailscale or 1Password, including the recovery steps.

```mermaid
flowchart LR
  subgraph VPC["VPC, us-east-2"]
    Host["EC2 instance, encrypted 30 GB disk"]
  end
  Host -->|"outbound only"| Internet
  Host -->|"name lookups"| DNS["DNS Firewall"]
  DLM["Data Lifecycle Manager"] -->|"daily, kept 7 days"| Snapshots[("Snapshots")]
  Host -.-> Snapshots
  Host -.->|"metrics"| Alarms["CloudWatch alarms"]
  DNS -.->|"blocked lookups"| Alarms
  Snapshots -.->|"none for 36 hours"| Alarms
  DLM -.->|"policy error"| Topic
  Budgets["AWS Budgets"] -.->|"spend and credits"| Topic
  Alarms --> Topic["SNS topic"] --> Email["Owner's email"]
  Trail["CloudTrail trail"] -->|"kept 90 days"| Logs[("Log bucket")]
  Trail -.->|"account events"| Rules["EventBridge rules"] --> Topic
```

Each concern is one module, listed in `index.ts`; the comment at the top of
each says what it manages. `settings.ts` reads private values from 1Password,
and `tailscale.ts` signs in to Tailscale.

## Check

From the repo root, inside `devenv shell`:

```sh
moon run opencode-host:format opencode-host:lint opencode-host:test
```

The tests run the program against Pulumi mocks, with invented values and no
AWS, Tailscale or 1Password access. To run one file, name it:

```sh
moon run opencode-host:test -- snapshots
```

## Add a concern

Alarms, budgets and the like each get their own module:

1. `<concern>.ts` registers the resources. Import it in `index.ts`, and export
   any stack outputs there.
2. `stack.test.ts` lists every resource by concern, and every output. Add yours.
3. `<concern>.test.ts` checks behavior, starting from `runDev()`.

| A test says                                    | Do this                                                                      |
| ---------------------------------------------- | ---------------------------------------------------------------------------- |
| A `type::name` was registered but isn't listed | If you planned it, copy that key into `stack.test.ts`                        |
| `calls with no mock: <token>`                  | Add the token to `calls` in `test/run-dev.ts`, with an invented result       |
| `1Password item … has no "<label>"`            | Add the label to `settingsItem` in `test/run-dev.ts`, with an invented value |

### Send an alert

`alerts.ts` owns the topic. How to send to it depends on what notices the
problem:

| What notices it                                 | Use                                                                            |
| ----------------------------------------------- | ------------------------------------------------------------------------------ |
| A CloudWatch alarm                              | `alarmActions: [alertTopic.arn]`, and `okActions` for the "ended" email        |
| An AWS event, such as a call CloudTrail reports | `emailOnEvent`, which makes the EventBridge rule, its permission and the email |
| Another service that publishes, such as Budgets | `allowAlertPublisher`, then send to `alertTopic.arn`                           |

For an event, give the pattern, the values to take from the event and the text.
`account-alerts.ts` is a full example:

```ts
import { emailOnEvent } from "./email-on-event";

emailOnEvent({
  name: "opencode-host-disk-attached",
  pattern: {
    source: ["aws.ec2"],
    "detail-type": ["EBS Volume Notification"],
    detail: { event: ["attachVolume"] },
  },
  paths: { result: "$.detail.result" },
  lines: [
    "What: a disk was attached. Result: <result>",
    "First: check the disk in the EC2 console.",
  ],
});
```

For another service, add its permission in your module:

```ts
import * as AWS from "@pulumi/aws";
import { allowAlertPublisher } from "./alerts";

const rule = new AWS.cloudwatch.EventRule("opencode-host-example", {
  eventPattern: JSON.stringify({ source: ["aws.example"] }),
});

allowAlertPublisher({
  sid: "ExampleEvents", // unique, letters and digits
  service: "events.amazonaws.com",
  condition: { ArnEquals: { "aws:SourceArn": rule.arn } },
});
```

A topic has one access policy. `index.ts` writes it after importing every
module, so your module never edits it. Give a `condition` wherever the service
supports one.

If AWS may refuse your resource until it can publish, export a function that
takes the topic policy and call it at the end of `index.ts`, as `budgets.ts`
does.

Alarms on the `CWAgent` and `AWS/EC2` namespaces must use a metric name from
MIT-262's table, which `host-alarms.test.ts` holds.

## Private values

This repository is public. Private values live in the 1Password item
`opencode-host settings` (vault "Cloud Services"), in a section named
`settings`. Code reads one with `setting("<field label>")`, and
`project.test.ts` fails if a file here holds an email address, a tailnet name,
a Tailscale address or an SSH key.

| Field            | Used for                                                                                          |
| ---------------- | ------------------------------------------------------------------------------------------------- |
| `ssh public key` | The instance's key pair: the PC's **public** key. Don't change it after the first `up`; see below |
| `alert email`    | The one address that receives alerts                                                              |

Sign-in items, such as the Tailscale OAuth client, are separate items in the same
vault, read with `credential("<item title>", "<username or password>")`.

A new SSH key would replace the key pair and so the instance, which `protect`
refuses. Add further keys through nix-config.

## Set up

These steps change live systems, so they are **Operations**. The design's
gates H1 (cost) and H10 (1Password recovery) come first.

1. In the 1Password vault "Cloud Services", create `opencode-host settings` as
   above, and `pulumi-passphrase-opencode-host` with a long random `password`.
   **Losing that passphrase makes the stack's secrets unreadable.** Never put
   either item in the `opencode-host` vault, which the host can read.
2. Create the empty 1Password vault `opencode-host`. Pulumi can't create vaults.
3. In Tailscale, add `tag:opencode-host` to the tailnet policy. Then create an
   OAuth client with that tag and write access to **Devices > Core** and
   **Keys > Auth Keys**. Save it in "Cloud Services" as a Login item named
   `opencode-host Tailscale OAuth client`: the client ID as `username`, the
   client secret as `password`.
4. Sign in with `aws login` and unlock the 1Password desktop app.
5. Find the ID of AWS's threat list, which differs per Region. This command
   only reads. Put the ID it prints in `Pulumi.dev.yaml`, as
   `opencode-host:threatListId`, and commit it:

   ```sh
   aws route53resolver list-firewall-domain-lists --region us-east-2 --output text \
     --query "FirewallDomainLists[?Name=='AWSManagedDomainsAggregateThreatList'].Id"
   ```

6. From this directory, inside `devenv shell`, create the stack, then commit
   the encryption salt it adds to `Pulumi.dev.yaml`:

   ```sh
   scripts/pulumi stack init dev
   ```

7. Read the preview, then apply it:

   ```sh
   moon run opencode-host:preview
   moon run opencode-host:up
   ```

8. Open the email from AWS and confirm the subscription. No alert arrives
   until then.

The [obsidian-sync README](../obsidian-sync/README.md#use) describes
`scripts/pulumi` and the `preview`, `up` and `outputs` tasks, which all the
Pulumi projects share.

## Alerts

Each host alarm emails when its problem starts and when it ends. The email says
what is wrong and what to do first. A test email arrives every Monday at 15:00
UTC; if one doesn't, alerts are broken. To send one now, which is an
**Operation**:

```sh
aws cloudwatch set-alarm-state --region us-east-2 \
  --alarm-name opencode-host-alert-test --state-value ALARM --state-reason test
```

### Account alerts

One email arrives each time a Session Manager session opens or reconnects, and
for each snapshot sharing change, security group change and audit trail change.
These are single events, so there is no "ended" email. Your own `pulumi up` can
cause the last two.

The weekly test email doesn't cover these alerts. After the first deployment,
open a Session Manager session and check that its email arrives.

They cover `us-east-2` only. The trail records every Region, and keeps its logs
in S3 for 90 days.

### Backups and money

| Email about            | Sent when                                                                                                    |
| ---------------------- | ------------------------------------------------------------------------------------------------------------ |
| Missing snapshot       | No snapshot has completed for 36 hours, and again when one does                                              |
| Snapshot policy error  | The policy enters its error state; the email gives AWS's cause                                               |
| Spend and free credits | Actual or forecast spend passes the monthly limit, or 80% of the free credits are used in this calendar year |

Both budgets cover the whole AWS account and count usage before credits. AWS
checks spend about once a day and needs about 5 weeks of usage before it can
forecast. It also writes the budget emails, so they don't say what to do first:

- **Monthly spend:** find the service that costs more in Cost Explorer.
- **Free credits:** upgrade to the paid plan before they run out, or AWS closes
  the account.

The limits are in `Pulumi.dev.yaml`. To test a budget, which is an **Operation**:

1. Set its limit below the current spend, run `up` and wait for the email.
2. Put the limit back.
3. Delete the budget and create it again. AWS sends an actual-spend alert only
   once per period, which is a year for the credits, and doesn't say that a new
   limit resets that. For the monthly budget, the name ends in `monthly-spend`:

   ```sh
   scripts/pulumi destroy --target \
     'urn:pulumi:dev::opencode-host::aws:budgets/budget:Budget::opencode-host-free-credits'
   moon run opencode-host:up
   ```

### After a first deployment

Emails sent before you confirm the subscription are lost, so also check the
alarm states in the CloudWatch console.

- `opencode-down` fires until the host sends its heartbeat.
- `cpu-credits-low` fires once, then clears.
- `snapshot-missing` fires, then clears within about an hour of the first
  completed snapshot, which starts at 08:00 UTC. If it doesn't clear although a
  snapshot completed, the alarm isn't counting snapshots: check the
  `MatchedEvents` metric of the `opencode-host-snapshot-completed` rule.
- Each host alarm sends one "OK" email when its first healthy data arrives,
  although nothing was wrong. AWS counts that as the end of a problem.
  `status-check-failed` and `dns-blocked` do so within minutes; the `CWAgent`
  ones once the host sends their metrics. Until then, those but `opencode-down`
  show insufficient data and send nothing.

## DNS blocking

Lookups of known threat domains and of tunnel services answer "no such name",
and `dns-blocked` emails when the first one happens and about an hour after the
last. AWS keeps the threat list; the tunnel services are in `dns-firewall.ts`.
This is a second layer: it sees only names, and only those asked of AWS's
resolver. The approved-sites list in nix-config is the main control.

**Keep "Override DNS servers" off in Tailscale.** With a global nameserver set,
it would send the host's lookups there instead, past this blocking. MagicDNS
alone is fine.

**Which list matched?** In the CloudWatch console, open Metrics, Route 53 VPC
Resolver, and graph `FirewallRuleQueryVolume` for both lists. The one whose ID
is `threatListId` in `Pulumi.dev.yaml` is the threat list; the other is the
tunnel services. AWS doesn't record the name, so look in the host's logs for
what ran at that time.

**Is an approved site blocked by AWS's list?** Ask the Owner to decide. An
`ALLOW` rule would let the site through, but the alarm counts every match, so
each lookup of that site would set it off.

**Do all lookups fail?** If DNS Firewall itself fails, AWS refuses every lookup
from the host (`SERVFAIL`). OpenCode, Tailscale and Session Manager can then all
fail to make new connections at once. `dns-blocked` stays quiet, but
`opencode-down` should fire, because the heartbeat can't be sent, while the EC2
console shows a healthy instance. The way out is to let lookups through
unchecked, which is an **Operation**:

```sh
vpc="$(aws ec2 describe-vpcs --region us-east-2 \
  --filters Name=tag:Name,Values=opencode-host --query 'Vpcs[].VpcId' --output text)"
aws route53resolver update-firewall-config --region us-east-2 \
  --resource-id "$vpc" --firewall-fail-open ENABLED
```

Or edit the VPC under "VPCs" in the
[VPC Resolver console](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/resolver-dns-firewall-vpc-configuration.html).
Once AWS has recovered, run the second command again with `DISABLED`. Pulumi
doesn't manage this setting, so the drift check won't remind you.

**Add a tunnel service** to `tunnelDomains`, with the page that names its
domains. Subdomains are included.

**Test it on the host.** This is an **Operation**, because it sends an alert.
Never open a tunnel to test this. Use AWS's test domain, which prints `1.2.3.4`
if it isn't blocked and nothing if it is:

```sh
getent hosts controldomain1.aggregatelist.firewall.route53resolver.us-east-1.amazonaws.com
```

**Cost:** about USD 0.12 a month, plus USD 0.60 per million lookups, so well
under USD 1 at 10 lookups a minute. That is USD 0.0005 for each entry in the
tunnel list, two per domain, and USD 0.10 for the alarm. AWS's own list is free.
Prices for `us-east-2` on 2026-12-31, from
[Route 53](https://aws.amazon.com/route53/pricing/) and
[CloudWatch](https://aws.amazon.com/cloudwatch/pricing/).

## The host's first secrets

`up` generates two secrets and writes them to the `opencode-host` vault. Change
them only as below: Pulumi can undo an edit made in 1Password.

Turning on `hostJoined`, replacing the key and replacing the password are each an
**Operation**. Run them from this directory, inside `devenv shell`.

| Secret             | Where the host reads it                          |
| ------------------ | ------------------------------------------------ |
| Tailscale auth key | `op://opencode-host/Tailscale auth key/password` |
| OpenCode password  | `op://opencode-host/OpenCode server/password`    |

### After the host joins

Add `opencode-host:hostJoined: true` to `Pulumi.dev.yaml` and run
`scripts/pulumi up`. Pulumi then turns off the host's Tailscale key expiry and
records its tag.

`up` alone doesn't notice if someone turns key expiry back on. The
[drift check](#change-it) does; to turn it off again, run
`scripts/pulumi refresh`, then `scripts/pulumi up`.

Pulumi finds the host by its tag. If the host loses the tag, `up` stops: put
`tag:opencode-host` back in the Tailscale admin console.

Taking the setting out again changes nothing on the device.

### Replace the Tailscale key

The key works once, and expires after 90 days if unused. Pulumi leaves a used
or expired key alone, so ask for a new one when the host must join again:

1. Replace the key. This also updates the 1Password item:

   ```sh
   scripts/pulumi up --replace \
     'urn:pulumi:dev::opencode-host::tailscale:index/tailnetKey:TailnetKey::opencode-host'
   ```

2. Remove the old device, if there is one, from the Tailscale admin console.
3. On the host, read the secrets again and repeat the Tailscale login.
4. If `hostJoined` is on, run `scripts/pulumi up` again to cover the new device.

### Replace the OpenCode password

**This signs out every device.** Each one must then be paired again.

1. Replace the password. This also updates the 1Password item:

   ```sh
   scripts/pulumi up --replace \
     'urn:pulumi:dev::opencode-host::random:index/randomPassword:RandomPassword::opencode-server-password'
   ```

2. On the host, read the secrets again and restart OpenCode.

## Change it

Before every `up`, check that nothing changed outside Pulumi. This fails if
something did, and changes nothing:

```sh
scripts/pulumi refresh --preview-only --expect-no-changes
```

- **Don't change the AMI ID or the SSH key to update the host.** Either one
  would replace the instance and its disk, so `protect` refuses. Update the
  system from nix-config.
- **To delete the audit trail and its bucket on purpose,** work in
  `audit-trail.ts`, in this order, because the trail keeps writing to the bucket
  and AWS deletes only an empty one:
  1. Set both `protect` options to `false` and run `up`.
  2. Remove the trail and run `up`.
  3. Empty the bucket, which deletes the record for good. Then remove the bucket
     and its settings, and run `up`.
- **To delete the instance on purpose,** first set `protect` and
  `disableApiTermination` to `false` in `host.ts` and run `up`.

### Resize the host

Get a fresh cost approval first. Then set `opencode-host:instanceType` in
`Pulumi.dev.yaml` to `t3.micro`, `t3.small` or `t3.medium` and run `up`. This
stops and starts the host, which also gives it a new public address.

## Fix the state

Run these from this directory. State and exports contain secrets, encrypted
with the passphrase: keep exports out of the repository and delete them after.

| Problem                                   | Command                                                            |
| ----------------------------------------- | ------------------------------------------------------------------ |
| Back up the state before any repair       | `scripts/pulumi stack export --file ~/opencode-host-state.json`    |
| Put an exported or corrected state back   | `scripts/pulumi stack import --file ~/opencode-host-state.json`    |
| Pulumi says the state is invalid          | `scripts/pulumi state repair`                                      |
| An interrupted `up` left the stack locked | `scripts/pulumi cancel`, once you're sure no other `up` is running |

After any of them, run the drift check. The state bucket is versioned, so an
older state can also be recovered from there.

## Recover the host

Every recovery is an **Operation**. A restore can lose about a day of OpenCode
sessions and any unpushed code. List the snapshots, newest first:

```sh
aws ec2 describe-snapshots --region us-east-2 --owner-ids self \
  --filters Name=tag:Name,Values=opencode-host Name=status,Values=completed \
  --query 'reverse(sort_by(Snapshots,&StartTime))[].[SnapshotId,StartTime,VolumeId]' \
  --output table
```

### The instance still exists: replace its disk

The instance keeps its ID, addresses and Tailscale identity. AWS needs it to be
running, and accepts only snapshots of its current or earlier root disks, not
copies of them. It reboots the instance.

1. Start the replacement, then repeat the second command until it says
   `succeeded`:

   ```sh
   instance="$(scripts/pulumi stack output instanceId)"
   aws ec2 create-replace-root-volume-task --region us-east-2 \
     --instance-id "$instance" --snapshot-id <snapshot ID>
   aws ec2 describe-replace-root-volume-tasks --region us-east-2 \
     --filters Name=instance-id,Values="$instance" \
     --query 'ReplaceRootVolumeTasks[].[StartTime,TaskState]' --output table
   ```

2. Check that OpenCode works and your sessions are there.
3. Run `scripts/pulumi refresh` to record the new disk. It should show no other
   change. Then run the drift check.
4. The next day, list the snapshots again: the newest must have the new disk's
   volume ID.
5. Only then delete the old disk. AWS keeps it, detached, and bills for it:

   ```sh
   aws ec2 describe-volumes --region us-east-2 --filters Name=status,Values=available
   aws ec2 delete-volume --region us-east-2 --volume-id <old volume ID>
   ```

6. AWS keeps the last snapshot of a deleted disk for good. After 7 days, once
   the older ones have expired, delete the one that still has the old volume ID:

   ```sh
   aws ec2 delete-snapshot --region us-east-2 --snapshot-id <old snapshot ID>
   ```

### The instance is gone: start a new one from the latest snapshot

AWS keeps the last snapshot of a terminated instance until you delete it.

1. Remove the old host from the Tailscale admin console, so that two devices
   never share its identity. Take `hostJoined` out of `Pulumi.dev.yaml` until
   the new host has joined, or `up` stops because it can't find the device.
2. Turn the latest snapshot into an image. The options match the NixOS image:

   ```sh
   aws ec2 register-image --region us-east-2 \
     --name "opencode-host-restore-$(date +%F)" \
     --architecture x86_64 --virtualization-type hvm --boot-mode legacy-bios \
     --ena-support --imds-support v2.0 --root-device-name /dev/xvda \
     --block-device-mappings 'DeviceName=/dev/xvda,Ebs={SnapshotId=<snapshot ID>}'
   ```

3. Put the new image's ID in `host.ts` and `host.test.ts`, and commit it. It
   stays there: changing it back would replace the new instance.
4. Run `scripts/pulumi refresh`, which drops the missing instance from the
   state, then `moon run opencode-host:up`.
5. The restored disk still holds the removed device's login.
   [Replace the Tailscale key](#replace-the-tailscale-key), then open a Session
   Manager terminal and join the tailnet again, as in step 3 of the design's
   [provisioning sequence](../../docs/designs/opencode-remote-host.md#provisioning-sequence).
6. Once the new disk has its own snapshot, deregister the image, because AWS
   can't delete the snapshot behind it before that:

   ```sh
   aws ec2 deregister-image --region us-east-2 --image-id <image ID>
   ```

7. AWS keeps the last snapshot of the old disk for good. Once the older ones
   have expired, delete the one that still has the old volume ID:

   ```sh
   aws ec2 delete-snapshot --region us-east-2 --snapshot-id <old snapshot ID>
   ```

### There is no snapshot: rebuild from code

This loses every OpenCode session.

1. Remove the old host from the Tailscale admin console, and take `hostJoined`
   out of `Pulumi.dev.yaml` until the new host has joined.
2. If the instance still exists, delete it and its disk. Otherwise Pulumi finds
   nothing to rebuild. **This can't be undone:** list the snapshots first, to be
   sure there is none to restore.

   ```sh
   instance="$(scripts/pulumi stack output instanceId)"
   aws ec2 modify-instance-attribute --region us-east-2 \
     --instance-id "$instance" --no-disable-api-termination
   aws ec2 terminate-instances --region us-east-2 --instance-ids "$instance"
   aws ec2 wait instance-terminated --region us-east-2 --instance-ids "$instance"
   ```

3. Run `scripts/pulumi refresh`, then
   [replace the Tailscale key](#replace-the-tailscale-key), whose `up` also
   creates the new instance. This starts from the NixOS image in `host.ts`. If
   AWS no longer offers it, pick the newest stable x86_64 image for `us-east-2`
   from the [NixOS list](https://nixos.github.io/amis/) and update
   `host.test.ts` too.
4. Repeat the first deployment from step 3 of the design's
   [provisioning sequence](../../docs/designs/opencode-remote-host.md#provisioning-sequence).
   Secrets come from 1Password and code from GitHub.
