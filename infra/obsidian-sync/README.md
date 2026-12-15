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
- one access key for that user, exported as a secret.

State lives in the versioned bucket `pulumi-state-786875389117-us-east-2-an`.
`Pulumi.yaml` pins that backend, so no `pulumi login` is needed.

Running `up` changes live infrastructure, so it is an **Operation**. Read the
preview first.

## Prerequisites

- The repo's devenv shell (`devenv shell`). It provides Moon, the Pulumi CLI
  and its Node.js language host. Pulumi downloads the AWS plugin version pinned
  in `package.json`.
- The AWS CLI, signed in with `aws login`.
- The 1Password CLI (`op`), signed in. The cloud tasks below read the stack
  passphrase from `op://Cloud Services/pulumi-passphrase-personal-os/password`
  for the one command they run.

## Use

From the repo root, inside `devenv shell`:

```sh
moon run obsidian-sync:install   # npm ci; the other tasks run it first
moon run obsidian-sync:preview   # read-only diff against the live stack
moon run obsidian-sync:up        # shows the preview, then asks before applying
moon run obsidian-sync:outputs   # every stack output, secrets included
```

The cloud tasks (`preview`, `up`, `outputs`) target the `dev` stack and never
run in CI. `up` is interactive: answer Pulumi's prompt in the terminal.

## Connect LiveSync

In each device's LiveSync settings, choose Object Storage (S3) and copy these
values from `moon run obsidian-sync:outputs`: `endpoint`, `bucketRegion`,
`bucketName`, `accessKeyId` and `secretAccessKey`.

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

Pulumi creates the new key, then deletes the old one. Update the secret on
every device right after; until then, their sync fails.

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

## Check

From the repo root, in the devenv shell:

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
`obsidian-sync` job. `typecheck` runs `npm ci` first if needed. None of them
touch cloud resources; they don't replace reading the preview before an `up`.
