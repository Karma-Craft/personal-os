---
status: accepted
date: "2026-12-04, 2026-12-07"
---

# Manage infrastructure with Pulumi in TypeScript

Pulumi in TypeScript manages AWS, Tailscale and 1Password items. It keeps state in a self-managed, versioned S3 bucket and keeps the secrets passphrase in 1Password. CloudFormation was rejected because it covers only AWS, while Pulumi covers all three providers with one tool. The Tailscale `Acl` resource replaces the entire tailnet policy, so edit the policy only in this repository from now on.

## Consequences

The vault MCP project's S3 bucket and IAM also use Pulumi.

Update 2026-12-14: the vault project follows this ADR too. [`infra/obsidian-sync`](../../infra/obsidian-sync/README.md) is Pulumi in TypeScript, with state in a versioned S3 bucket in the same account and its passphrase in 1Password. Its README lists the exact names.
