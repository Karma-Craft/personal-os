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
  access blocked, and protected from deletion;
- CORS for `app://obsidian.md`, `capacitor://localhost` and `http://localhost`,
  so desktop and mobile Obsidian can reach it;
- the IAM user `obsidian-sync`, allowed to list the bucket and get, put and
  delete its objects;
- one access key for that user, exported as a secret.

Running `pulumi up` changes live infrastructure, so it is an **Operation**.
Read the preview first.

## Prerequisites

- The repo's devenv shell (`devenv shell`). It provides the Pulumi CLI and sets
  `PULUMI_IGNORE_AMBIENT_PLUGINS=true`, so Pulumi uses the AWS plugin version
  pinned in `package.json` instead of the older one bundled by nixpkgs.
- The AWS CLI, signed in with `aws login`.
- The 1Password CLI (`op`), signed in. devenv sets `PULUMI_CONFIG_PASSPHRASE`
  to the reference `op://Cloud Services/pulumi-passphrase-personal-os/password`,
  so prefix Pulumi commands with `op run --` and 1Password fills it in.

## Use

```sh
devenv shell            # from the repo root
cd infra/obsidian-sync
npm ci

pulumi login 's3://pulumi-state-786875389117-us-east-2-an?region=us-east-2'
pulumi stack select dev
op run -- pulumi preview
op run -- pulumi up
```

The exported AWS credentials expire with your session. Run the `eval` line
again if Pulumi reports expired credentials.

## Connect LiveSync

In each device's LiveSync settings, choose Object Storage (S3) and use these
values:

```sh
op run -- pulumi stack output endpoint         # https://s3.us-east-2.amazonaws.com
op run -- pulumi stack output bucketRegion     # us-east-2
op run -- pulumi stack output bucketName
op run -- pulumi stack output accessKeyId
op run -- pulumi stack output secretAccessKey --show-secrets
```

Leave **Folder Prefix** blank, or set any prefix: the policy covers the whole
bucket. Set an end-to-end encryption passphrase and keep it in 1Password.
Losing it makes the bucket's data unreadable.

## Rotate the access key

```sh
op run -- pulumi up --replace 'urn:pulumi:dev::obsidian-sync::aws:iam/accessKey:AccessKey::obsidian-sync'
```

Pulumi creates the new key, then deletes the old one. Update the secret on
every device right after; until then, their sync fails.

## Gotchas

- **`NoCredentialProviders` means your AWS session expired.** Run `aws login`
  again. Pulumi reads `aws login` sessions directly.
- **Bucket name and region are fixed.** The account's service control policy
  only allows buckets named `<prefix>-<account>-<region>-an` in the
  account-regional namespace, in `us-east-2`. Other names or regions fail with
  access denied.
- **The bucket is protected.** `pulumi destroy` and any change that replaces
  the bucket fail on purpose. It holds the only remote copy of the vault's
  LiveSync data.
- **Pulumi state holds the secret key**, encrypted with the stack passphrase.

## Check

From the repo root, in the devenv shell, after `npm ci` in this directory:

```sh
moon run obsidian-sync:format obsidian-sync:lint obsidian-sync:typecheck obsidian-sync:test
```

| Task        | Runs                     | Checks                               |
| ----------- | ------------------------ | ------------------------------------ |
| `format`    | `oxfmt --check .`        | oxfmt's default style                |
| `lint`      | `oxlint --deny-warnings` | `.oxlintrc.json`; any warning fails  |
| `typecheck` | `tsc --noEmit`           | TypeScript types                     |
| `test`      | `vitest run`             | `index.test.ts` against Pulumi mocks |

The tests run the program with `pulumi.runtime.setMocks`, so they need no AWS
credentials, state or passphrase. They fail if the CORS origins or methods
change, if the IAM policy gains or loses an action or uses a wildcard, if a
public access block or versioning is turned off, if the bucket name or
namespace changes, or if the secret access key stops being a secret.

Run `npx oxfmt .` to fix formatting. CI runs the same tasks in the
`obsidian-sync` job. None of them touch cloud resources; they don't replace
reading `op run -- pulumi preview` before an `up`.
