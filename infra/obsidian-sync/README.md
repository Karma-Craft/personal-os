# obsidian-sync

Pulumi program (TypeScript) for the S3 bucket that syncs the Obsidian vault
through Self-hosted LiveSync in Object Storage mode. See the
[vault design](../../docs/designs/obsidian-vault-mcp.md),
[ADR-0001](../../docs/adr/0001-sync-the-vault-with-livesync-over-s3.md) and
[ADR-0011](../../docs/adr/0011-manage-infrastructure-with-pulumi-in-typescript.md).

```mermaid
flowchart LR
  Devices["Obsidian + LiveSync on Mac, Linux, iPhone"] <-->|"S3 API, CORS"| Bucket[("obsidian-sync bucket, us-east-2")]
  User["IAM user obsidian-sync"] -->|"list, get, put, delete"| Bucket
  Devices -.->|"uses its access key"| User
```

The `dev` stack is live (created 2026-12-14). It manages, in `us-east-2`:

- the bucket `obsidian-sync-786875389117-us-east-2-an`: versioned, public
  access blocked, and protected from deletion, as are its versioning and
  public-access block;
- CORS for `app://obsidian.md`, `capacitor://localhost` and `http://localhost`,
  so desktop and mobile Obsidian can reach it;
- the IAM user `obsidian-sync`, allowed to list the bucket and get, put and
  delete its objects;
- one access key for that user, stored with LiveSync's other connection
  values in the 1Password item `obsidian-sync-dev S3 access key` (vault
  "Cloud Services").

State lives in the versioned bucket `pulumi-state-786875389117-us-east-2-an`.
`Pulumi.yaml` pins that backend, so no `pulumi login` is needed.

Running `up` changes live infrastructure, so it is an **Operation**. Read the
preview first.

## Prerequisites

- The repo's devenv shell (`devenv shell`). It provides Moon, the Pulumi CLI
  and its Node.js language host. Pulumi downloads the AWS plugin version pinned
  in `package.json`.
- The AWS CLI, signed in with `aws login`.
- The 1Password desktop app, unlocked, with its CLI integration on, and the
  1Password CLI (`op`). The cloud tasks below read the stack passphrase from
  `op://Cloud Services/pulumi-passphrase-personal-os/password` for the one
  command they run, and the 1Password provider signs in the same way
  (`onepassword:account` in `Pulumi.yaml`), so no token is needed.

## Use

From the repo root, inside `devenv shell`:

```sh
moon run obsidian-sync:preview   # read-only diff against the live stack
moon run obsidian-sync:up        # shows the preview, then asks before applying
moon run obsidian-sync:outputs   # stack outputs; none of them is secret
```

Moon installs `node_modules` before any task when it is missing or the
lockfile changed (`npm install` locally, `npm ci` in CI), through the
JavaScript toolchain in `.moon/toolchains.yml`.

The cloud tasks (`preview`, `up`, `outputs`) target the `dev` stack and never
run in CI. `up` is interactive: answer Pulumi's prompt in the terminal.

## Connect LiveSync

In each device's LiveSync settings, choose Object Storage (S3) and copy the
values from the 1Password item `obsidian-sync-dev S3 access key` in the
"Cloud Services" vault (the `accessKeyItemRef` output): `endpoint`, `region`,
`bucket`, `access key ID` and `secret access key`, all in its LiveSync
section. The secret never appears in stack outputs or task logs.

Leave **Folder Prefix** blank, or set any prefix: the policy covers the whole
bucket. Set an end-to-end encryption passphrase and keep it in 1Password.
Losing it makes the bucket's data unreadable.

## Rotate the access key

Run `up` with a replace target, from this directory inside `devenv shell`:

```sh
PULUMI_CONFIG_PASSPHRASE='op://Cloud Services/pulumi-passphrase-personal-os/password' \
  op run -- pulumi up --stack dev \
  --replace 'urn:pulumi:dev::obsidian-sync::aws:iam/accessKey:AccessKey::obsidian-sync'
```

Pulumi creates the new key, updates the 1Password item, then deletes the old
key. Update the secret on every device right after; until then, their sync
fails. Last rotated 2026-12-15.

## Add a stack

The `namePrefix` config (default `obsidian-sync`) names the bucket, the IAM
user and its path. A new stack with its own prefix gets its own bucket and
keys, for example a **Disposable vault**. From this directory inside
`devenv shell`:

```sh
export PULUMI_CONFIG_PASSPHRASE='op://Cloud Services/pulumi-passphrase-personal-os/password'
op run -- pulumi stack init disposable
pulumi config set namePrefix obsidian-sync-disposable --stack disposable
op run -- pulumi preview --stack disposable
```

Its keys land in the 1Password item `obsidian-sync-disposable S3 access key`.
Give it its own LiveSync passphrase too. The Moon tasks target `dev` only.
Never change `namePrefix` on `dev`: that would replace the protected bucket.

## Gotchas

- **`NoCredentialProviders` or `ExpiredToken` means your AWS session
  expired.** Run `aws login` again. Pulumi reads `aws login` sessions directly.
- **Bucket name and region are fixed.** The account's service control policy
  only allows buckets named `<prefix>-<account>-<region>-an` in the
  account-regional namespace, in `us-east-2`. Other names or regions fail with
  access denied.
- **The bucket, its versioning and its public-access block are protected.**
  `pulumi destroy` and any change that replaces or deletes them fail on
  purpose. The bucket holds the only remote copy of the vault's LiveSync data.
- **Pulumi state holds the secret key**, encrypted with the stack passphrase.
- **Never add `--show-secrets` to a task.** Moon writes task output to
  `.moon/cache/states/`.

## Check

```sh
moon run obsidian-sync:typecheck
```

Moon installs `node_modules` if needed, then runs `tsc --noEmit`. It touches
no cloud resources.
