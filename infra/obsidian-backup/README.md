# obsidian-backup

Daily [restic](https://restic.net/) backup of the **Real vault** to a second S3
bucket, kept for 7 days (a **Vault backup**). Status: **proposed and
unverified** until you have done the [restore test](#restore-test). See the
[vault design's Recovery section](../../docs/designs/obsidian-vault-mcp.md#recovery)
and its sibling project [obsidian-sync](../obsidian-sync/README.md), whose
conventions this follows.

```mermaid
flowchart LR
  Vault["Vault, /home/mitra/Documents/obsidian/Personal"] -->|"restic backup, daily"| Bucket[("obsidian-backup bucket, us-east-2")]
  Timer["systemd user timer"] --> Script["scripts/backup.sh"]
  Script --> Vault
  Env["~/.config/obsidian-backup/env, 0600"] -.-> Script
```

## What it manages

Pulumi (the `dev` stack, `us-east-2`) creates:

- the bucket `obsidian-backup-<account>-us-east-2-an`: private, versioned,
  encrypted by default (SSE-S3), no CORS. Its noncurrent versions expire after
  7 days and incomplete multipart uploads are aborted after 1. The bucket,
  its access block, versioning and encryption are protected from deletion;
- the IAM user `obsidian-backup`, allowed only `s3:ListBucket` on the bucket and
  `s3:GetObject`, `s3:PutObject` and `s3:DeleteObject` on its objects. It cannot
  delete object versions, so a stolen key cannot erase history;
- one access key, stored in the 1Password item `obsidian-backup S3 access key`
  (vault "Cloud Services", section `restic`).

`scripts/backup.sh` runs `restic backup` with the excludes `.trash`,
`.smart-env`, `.tokensave`, `.idea`, `.copilot` and `.opencode`, then
`restic forget --keep-within 7d --prune`, and on Sundays `restic check`. It
fails with a nonzero exit and a message on any problem and never prints
credentials.

## Setup

Order matters. Steps 2 and 3 change live systems: they are **Operations**.

1. **Approve the cost.** Run `moon run obsidian-backup:preview` and read it.
   Storage is the vault's size, deduplicated, for 7 days of snapshots.
   First time only: `scripts/pulumi stack init dev` creates the stack
   (and its `Pulumi.dev.yaml`, which you commit).
2. **Apply:** `moon run obsidian-backup:up`. Answer Pulumi's prompt.
3. **Create the restic password.** In 1Password create a separate item,
   `obsidian-backup restic password`, in "Cloud Services" with a long random
   password. Pulumi doesn't manage it: it overwrites its own item on every
   `up`, so a hand-entered field there would be lost. **If you lose this
   password the backups are unrecoverable.**
4. **Write the env file**, readable only by you:

   ```sh
   mkdir -p ~/.config/obsidian-backup && umask 077
   cat > ~/.config/obsidian-backup/env <<'ENV'
   AWS_ACCESS_KEY_ID=<access key ID from the item>
   AWS_SECRET_ACCESS_KEY=<secret access key from the item>
   AWS_DEFAULT_REGION=us-east-2
   RESTIC_REPOSITORY=s3:https://s3.us-east-2.amazonaws.com/<bucket from the item>
   RESTIC_PASSWORD=<restic password from 1Password>
   ENV
   chmod 600 ~/.config/obsidian-backup/env
   ```

   Paste the values by hand from 1Password (no `op` call is needed). Lines are
   plain `KEY=VALUE`, with no quotes. Set `OBSIDIAN_VAULT=` to override the
   default vault path. The script refuses a file whose mode isn't 600 or 400.

5. **Initialise the repository once:**

   ```sh
   set -a; . ~/.config/obsidian-backup/env; set +a
   restic init
   ```

6. **Install and enable the timer:**

   ```sh
   mkdir -p ~/.config/systemd/user
   cp systemd/obsidian-backup.{service,timer} ~/.config/systemd/user/
   systemctl --user daemon-reload
   systemctl --user enable --now obsidian-backup.timer
   systemctl --user start obsidian-backup.service   # first run now
   journalctl --user -u obsidian-backup.service     # read the result
   ```

   The unit assumes the repo at `~/Documents/projects/personal-os`; edit
   `ExecStart` otherwise. The timer is daily with up to 30 minutes of random
   delay and `Persistent=true`, so a missed run happens at the next boot.
   nix-config may declare these units later; until then they are manual.

## Restore test

Do this once after the first backup, and after any key rotation. It reads the
repository but changes nothing, and restores to a scratch directory:

```sh
set -a; . ~/.config/obsidian-backup/env; set +a
restic snapshots
restic restore latest --target "$(mktemp -d)"
```

Compare a few notes with the vault. Until you've done this, treat the backup as
unverified. To restore for real, restore to a new directory and copy files
back; never restore over the **Real vault**.

## Rotate the access key

```sh
moon run obsidian-backup:up -- --replace 'urn:pulumi:dev::obsidian-backup::aws:iam/accessKey:AccessKey::obsidian-backup'
```

Then paste the new ID and secret into the env file and run the service once.
The restic password is separate: to change it, use `restic key add` and
`restic key remove`, then update 1Password and the env file.

## Risks

- **Same AWS account** as the LiveSync bucket and Pulumi state: an account
  compromise or closure takes the backup too. Cross-account or off-AWS copies
  are not covered.
- **The key lives on the desktop** in the env file. Malware running as you can
  read it and delete the current objects. Versioning keeps noncurrent versions
  for 7 days, and the key can't delete versions, but a repository `prune` by an
  attacker could still destroy restic's data within that window.
- **Losing the restic password is unrecoverable.** Keep it in 1Password only.
- Retention is 7 days: a problem noticed later has no snapshot to restore.
- Excluded folders (`.trash` and the tool caches) are not backed up.

## Check

From the repo root, inside `devenv shell`:

```sh
moon run obsidian-backup:format obsidian-backup:lint obsidian-backup:test
```

`lint` runs ShellCheck on `scripts/`. The Pulumi tests use mocks with no AWS or
1Password access. `scripts/backup.test.ts` runs `backup.sh` against an invented
vault and a temporary local restic repository, and skips if `restic` is missing
(devenv provides it). None of the checks touches the real vault or bucket.
