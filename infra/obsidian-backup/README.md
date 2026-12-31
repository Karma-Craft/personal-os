# obsidian-backup

Daily [restic](https://restic.net/) backup of the **Real vault** to a second S3
bucket, kept for 7 days (a **Vault backup**). Status: the
[restore test](#restore-test) passed on 2026-12-17 (init, one backup,
`restic check`, a restore matching the vault). Still **unverified**: the first
7-day prune and lifecycle expiry, and the bad-prune recovery commands. See the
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
`restic forget --keep-within 7d --group-by '' --prune` (retention covers the
whole repository, whatever the host or path), and on Sundays `restic check`. It
fails with a nonzero exit and a message on any problem and never prints
credentials.

The stack's passphrase is in the 1Password item that `passphraseItem` in
`Pulumi.yaml` names, the same one as obsidian-sync; see
[Name the passphrase item](../obsidian-sync/README.md#name-the-passphrase-item).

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
   scripts/backup.sh --restic init
   ```

   `--restic` runs restic with the env file parsed by the same literal parser
   as the backup, so passwords containing `$`, `#`, spaces or `&` behave the
   same here and in the timer.

6. **Install and enable the timer:**

   ```sh
   mkdir -p ~/.config/systemd/user ~/.cache/restic
   cp systemd/obsidian-backup.{service,timer} ~/.config/systemd/user/
   systemctl --user daemon-reload
   systemctl --user enable --now obsidian-backup.timer
   systemctl --user start obsidian-backup.service   # first run now
   journalctl --user -u obsidian-backup             # read the result
   ```

   **That first manual run and its journal are the check** that the unit finds
   restic and can write its cache. `restic` must be installed on the host
   (nix profile or nix-config), not only in devenv; the unit's `Environment=PATH=`
   covers `~/.nix-profile/bin` and `/run/current-system/sw/bin`. The unit is
   sandboxed (`ProtectSystem=strict`, `ProtectHome=read-only`, writable only
   under `~/.cache/restic`). A failed run is retried by systemd
   (`Restart=on-failure`, every 10 minutes, at most 3 attempts per hour: the
   first run plus two retries). A permanent error, such as an env file with
   the wrong mode, is retried too before systemd gives up. Failures are not
   announced anywhere: check
   `journalctl --user -u obsidian-backup` (or `systemctl --user status
   obsidian-backup.service`) now and then.

   The unit assumes the repo at `~/Documents/projects/personal-os`; edit
   `ExecStart` otherwise. The timer is daily with up to 30 minutes of random
   delay and `Persistent=true`, so a missed run happens at the next boot.
   nix-config may declare these units later; until then they are manual.

## Restore test

Do this once after the first backup, and after any key rotation. It reads the
repository but changes nothing, and restores to a scratch directory:

```sh
scripts/backup.sh --restic snapshots
scripts/backup.sh --restic restore latest --target "$(mktemp -d)"
```

Compare a few notes with the vault. Passed on 2026-12-17; repeat it after any
key rotation. To restore for real, restore to a new directory and copy files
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
  read it and delete the current objects, but the key lacks
  `s3:DeleteObjectVersion`, so a malicious `prune` only adds delete markers:
  the old versions survive for 7 days. See
  [Recover after a bad prune](#recover-after-a-bad-prune).
- **Losing the restic password is unrecoverable.** Keep it in 1Password only.
- Retention is 7 days: a problem noticed later has no snapshot to restore.
  After an outage longer than 7 days the next run keeps only the newest
  snapshot, because `--keep-within` counts back from the latest snapshot.
- Excluded folders (`.trash` and the tool caches) are not backed up.

## Recover after a bad prune

Untested. Use an admin credential, **not** the backup key (it cannot delete
versions). Replace `$B` with the bucket name and work within 7 days:

```sh
# 1. See the delete markers and versions
aws s3api list-object-versions --bucket "$B" --query '{M:DeleteMarkers[?IsLatest],V:Versions[?!IsLatest]}'
# 2a. Remove a delete marker to bring the object back
aws s3api delete-object --bucket "$B" --key <key> --version-id <marker-version-id>
# 2b. Or copy an old version over the current one
aws s3api copy-object --bucket "$B" --key <key> --copy-source "$B/<key>?versionId=<version-id>"
```

Repeat per key (script it with `list-object-versions`), then run
`scripts/backup.sh --restic check`. Follow-ups not done: a weekly-check marker
file, an ownership check, a bucket TLS-only policy and exclude-glob escaping.

## Check

From the repo root, inside `devenv shell`:

```sh
moon run obsidian-backup:format obsidian-backup:lint obsidian-backup:test
```

`lint` runs ShellCheck on `scripts/`. `scripts/pulumi` is a stub for the shared
wrapper `scripts/pulumi-project.sh` at the repo root, tested in obsidian-sync.
The Pulumi tests use mocks with no AWS or 1Password access.
`scripts/backup.test.ts` runs `backup.sh` against an invented
vault and a temporary local restic repository, and skips if `restic` is missing
(devenv provides it). None of the checks touches the real vault or bucket.
