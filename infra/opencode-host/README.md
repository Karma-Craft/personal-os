# opencode-host

Pulumi program (TypeScript) for the AWS side of the **Remote host**: its
network, instance, role and daily snapshots. nix-config owns everything inside
the operating system. See the
[design](../../docs/designs/opencode-remote-host.md) and ADRs
[0007](../../docs/adr/0007-run-opencode-on-an-always-on-ec2-instance.md),
[0008](../../docs/adr/0008-no-inbound-access-to-the-remote-host.md) and
[0011](../../docs/adr/0011-manage-infrastructure-with-pulumi-in-typescript.md).

**Status: nothing is deployed.** The stack doesn't exist yet, and no command
here has run against AWS, including the recovery steps.

```mermaid
flowchart LR
  subgraph VPC["VPC, us-east-2"]
    Host["t3.micro, encrypted 30 GB disk"]
  end
  Host -->|"outbound only"| Internet
  DLM["Data Lifecycle Manager"] -->|"daily, kept 7 days"| Snapshots[("Snapshots")]
  Host -.-> Snapshots
```

| File                 | What it manages                                                                |
| -------------------- | ------------------------------------------------------------------------------ |
| `network.ts`         | VPC, public subnet, route out, and a security group with no inbound rules      |
| `instance-role.ts`   | What the host may do in AWS: Session Manager and `CWAgent` metrics             |
| `host.ts`            | The instance and the PC's public SSH key                                       |
| `snapshots.ts`       | The daily snapshot policy and its own role                                     |
| `region-defaults.ts` | Encryption of new disks, and no public snapshots or AMIs, for the whole Region |
| `settings.ts`        | Reads private values from 1Password                                            |

## Check

From the repo root, inside `devenv shell`:

```sh
moon run opencode-host:format opencode-host:lint opencode-host:test
```

The tests run the program against Pulumi mocks, with invented values and no
AWS or 1Password access.

## Private values

This repository is public. Private values live in the 1Password item
`opencode-host settings` (vault "Cloud Services"), in a section named
`settings`. Code reads one with `setting("<field label>")`, and
`project.test.ts` fails if a file here holds an email address, a tailnet name,
a Tailscale address or an SSH key.

| Field            | Used for                                         |
| ---------------- | ------------------------------------------------ |
| `ssh public key` | The instance's key pair: the PC's **public** key |

## Set up

These steps change live systems, so they are **Operations**. The design's
gates H1 (cost) and H10 (1Password recovery) come first.

1. In the 1Password vault "Cloud Services", create `opencode-host settings` as
   above, and `pulumi-passphrase-opencode-host` with a long random `password`.
   **Losing that passphrase makes the stack's secrets unreadable.** Never put
   either item in the `opencode-host` vault, which the host can read.
2. Sign in with `aws login` and unlock the 1Password desktop app.
3. From this directory, inside `devenv shell`, create the stack, then commit
   the encryption salt it adds to `Pulumi.dev.yaml`:

   ```sh
   scripts/pulumi stack init dev
   ```

4. Read the preview, then apply it:

   ```sh
   moon run opencode-host:preview
   moon run opencode-host:up
   ```

The [obsidian-sync README](../obsidian-sync/README.md#use) describes
`scripts/pulumi` and the `preview`, `up` and `outputs` tasks, which all the
Pulumi projects share.

## Change it

Before every `up`, check that nothing changed outside Pulumi. This fails if
something did, and changes nothing:

```sh
scripts/pulumi refresh --preview-only --expect-no-changes
```

- **Never change the AMI ID or key pair to update the host.** Either one
  replaces the instance and its disk. Update the system from nix-config.
- **To delete the instance on purpose,** first set `protect` and
  `disableApiTermination` to `false` in `host.ts` and run `up`.

### Resize the host

Get a fresh cost approval first. Then set `opencode-host:instanceType` in
`Pulumi.dev.yaml` to `t3.micro`, `t3.small` or `t3.medium` and run `up`. This
stops and starts the host, which also gives it a new public address.

### Add a concern

Alarms, budgets and the like each get their own files:

1. `<concern>.ts` registers the resources. Import it in `index.ts`, and export
   any stack outputs there.
2. `<concern>.expected.ts` lists those resources and outputs. `stack.test.ts`
   collects these files and fails on anything unlisted.
3. `<concern>.test.ts` checks behavior, starting from `runDev()`. Values that
   AWS or 1Password would return go in `test/run-dev.ts`; invent them.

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

### The instance is gone: start a new one from the latest snapshot

AWS keeps the last snapshot of a terminated instance until you delete it.

1. Remove the old host from the Tailscale admin console, so that two devices
   never share its identity.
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
5. The restored disk still holds the removed device's login. Open a Session
   Manager terminal and join the tailnet again, as in step 3 of the design's
   [provisioning sequence](../../docs/designs/opencode-remote-host.md#provisioning-sequence).
6. Once the new instance has its own snapshot, deregister the image. Until
   then, AWS can't delete the old snapshot behind it.

### There is no snapshot: rebuild from code

This loses every OpenCode session.

1. Remove the old host from the Tailscale admin console.
2. Run `scripts/pulumi refresh`, then `moon run opencode-host:up`. This starts
   from the NixOS image in `host.ts`. If AWS no longer offers it, pick the
   newest stable x86_64 image for `us-east-2` from the
   [NixOS list](https://nixos.github.io/amis/) and update `host.test.ts` too.
3. Repeat the first deployment from step 3 of the design's
   [provisioning sequence](../../docs/designs/opencode-remote-host.md#provisioning-sequence).
   Secrets come from 1Password and code from GitHub.
