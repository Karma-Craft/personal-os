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
  values in the 1Password item `obsidian-sync S3 access key` (vault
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
  1Password CLI (`op`). [`scripts/pulumi`](scripts/pulumi) reads this project's
  Pulumi passphrase from the "Cloud Services" vault for the one command it
  runs. The top-level `passphraseItem` in `Pulumi.yaml` names the item; see
  [Name the passphrase item](#name-the-passphrase-item). The script signs `op`
  in to the account named by `onepassword:account` in `Pulumi.yaml`, the same
  one the 1Password provider uses, so no token or exported variable is needed.

## Use

From the repo root, inside `devenv shell`:

```sh
moon run obsidian-sync:preview   # read-only diff against the live stack
moon run obsidian-sync:up        # shows the preview, then asks before applying
moon run obsidian-sync:outputs   # stack outputs; none of them is secret
```

This project is a Bun workspace of the repo root. Moon runs
`bun install --frozen-lockfile` at the root before JS tasks. Called
directly, `scripts/pulumi` runs the same install before calling Pulumi; under
Moon it skips it.

The cloud tasks (`preview`, `up`, `outputs`) call `scripts/pulumi` and no
hook runs them. They target the `dev` stack unless `STACK` is set, and pass
arguments after `--` through to Pulumi:

```sh
STACK=disposable moon run obsidian-sync:preview
moon run obsidian-sync:preview -- --diff
```

`up` is interactive: answer Pulumi's prompt in the terminal. For anything the
tasks don't cover, run `scripts/pulumi <command>` from this directory inside
`devenv shell`, with the Pulumi command first. The script:

- adds `--stack "${STACK:-dev}"` only to commands that act on one stack:
  `preview`, `up`, `refresh`, `destroy`, `cancel`, `import`, `config`, `stack`
  (bare, or `output`, `export`, `import`, `history`, `tag` and `graph`) and the
  `state` commands that take a stack. Others, such as `stack ls` or
  `stack init <name>`, pass through untouched;
- accepts an explicit `-s` or `--stack` in any form, and stops if it disagrees
  with `STACK`;
- refuses `--show-secrets` and `--secrets`. To see a secret, run
  `op run -- pulumi …` yourself outside Moon, as its error message shows;
- unsets `TF_LOG` and `PULUMI_DEBUG_GRPC`, which would log secrets in plain text;
- runs Pulumi with `-C` in this directory, so relative paths you pass resolve
  from `infra/obsidian-sync`, wherever you run the script.

Never export `PULUMI_CONFIG_PASSPHRASE` yourself; `scripts/pulumi` refuses to
run if it holds an `op://` reference.

### Name the passphrase item

Every Pulumi project in `infra/` must set `passphraseItem` at the top level of
its `Pulumi.yaml`, not under `config:`. It is the title of an item in the
"Cloud Services" vault whose `password` field holds the passphrase:

```yaml
passphraseItem: pulumi-passphrase-personal-os
```

Without it, or if it isn't one unquoted title of letters, digits, `.`, `_` or
`-`, `scripts/pulumi` stops before it calls `op` or Pulumi. It never falls back
to another project's passphrase. `obsidian-sync` and `obsidian-backup` share
`pulumi-passphrase-personal-os`. Give any new project its own item, so a leaked
passphrase can't decrypt another project's stack secrets; the tests fail if it
reuses one. Don't change the item of a project that already has a stack: the
stack's secrets would become unreadable.

## Connect LiveSync

In each device's LiveSync settings, choose Object Storage (S3) and copy the
values from the 1Password item `obsidian-sync S3 access key` in the
"Cloud Services" vault: `endpoint`, `region`, `bucket`, `access key ID` and
`secret access key`, all in its LiveSync section. The `accessKeyItemRef`
output points at it by ID, as `op://<vault uuid>/<item uuid>`, so it survives
renames; for example,
`op read "$(scripts/pulumi stack output accessKeyItemRef)/LiveSync/bucket"`.
The secret never appears in stack outputs or task logs.

Pulumi manages the item: don't edit it by hand, because the next `up`
overwrites the change. If it was changed anyway, run
`scripts/pulumi refresh` to read the item's current state back, then `up`.

Leave **Folder Prefix** blank, or set any prefix: the policy covers the whole
bucket. Set an end-to-end encryption passphrase and keep it in 1Password.
Losing it makes the bucket's data unreadable.

## Rotate the access key

Run `up` with a replace target:

```sh
moon run obsidian-sync:up -- --replace 'urn:pulumi:dev::obsidian-sync::aws:iam/accessKey:AccessKey::obsidian-sync'
```

Pulumi creates the new key, updates the 1Password item, then deletes the old
key. Update the secret on every device right after; until then, their sync
fails.

## Add a stack

The `namePrefix` config (default `obsidian-sync`) names the bucket, the IAM
user and its path, and titles the 1Password item `<namePrefix> S3 access key`.
A new stack with its own prefix gets its own bucket and keys, for example a
**Disposable vault**. `namePrefix` must be 1 to 37 lowercase letters, digits
or hyphens, so the bucket name fits S3's 63 characters, and must not start
with a prefix S3 reserves (`xn--`, `sthree-` or `amzn-s3-demo-`). The
`itemVault` config (default `Cloud Services`) names the 1Password vault that
holds the item. From this directory inside `devenv shell`:

```sh
scripts/pulumi stack init disposable
STACK=disposable scripts/pulumi config set namePrefix obsidian-sync-disposable
STACK=disposable moon run obsidian-sync:preview
```

Its keys land in the 1Password item `obsidian-sync-disposable S3 access key`.
Give it its own LiveSync passphrase too. Never change `namePrefix` on `dev`:
that would replace the protected bucket.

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
- **Old object versions are kept forever until MIT-160 adds a lifecycle
  rule;** storage grows with churn.
- **`op run` output masking breaks Pulumi's prompts,** because Pulumi then
  sees no terminal. Masking only hides the stack passphrase, which Pulumi never
  prints, so `scripts/pulumi` turns it off for the commands that confirm or open
  an editor (`up`, `destroy`, `refresh`, `import`, `cancel` and `state`) and
  keeps it for the rest. Secrets stay out of output because the script refuses
  `--show-secrets`: Moon writes task output to `.moon/cache/states/`.

## Check

From the repo root, inside `devenv shell`:

```sh
moon run :format :lint :test
```

This is what the pre-push hook runs. Moon installs the Bun workspace
first, and `lint` runs `typecheck` and ShellCheck on `scripts/pulumi` first (the shared wrapper is checked by the `scripts` project).
The tests run the program against Pulumi mocks with the committed `dev`
config, so they need no AWS credentials, state or passphrase; see
`index.test.ts` for what they cover and `test/pulumi-mocks.ts` for the helper.
`scripts/pulumi` is a stub for the shared wrapper `scripts/pulumi-project.sh`
at the repo root, which `scripts/pulumi-project.test.ts` in this project runs
(with stub `op` and `pulumi` commands, against both infra projects and invented
ones) and asserts the exact arguments they get: each project's own passphrase,
the default stack, the refused flags and which commands run unmasked. None of
these checks touch cloud resources or 1Password, so they don't replace reading
the preview before an `up`.

To fix formatting, run `moon run obsidian-sync:format-fix`.
