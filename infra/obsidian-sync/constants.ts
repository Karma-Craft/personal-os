import * as Pulumi from "@pulumi/pulumi";

const config = new Pulumi.Config();

// Prefixes the bucket and IAM user names, so another stack (a disposable
// vault, say) gets its own bucket and keys. `dev` uses the default.
// validation.ts checks it before index.ts names anything with it.
export const namePrefix = config.get("namePrefix") ?? "obsidian-sync";

// S3 reserves bucket names starting with these.
export const reservedBucketPrefixes = ["xn--", "sthree-", "amzn-s3-demo-"];

// Origins Obsidian uses: desktop, iOS (Capacitor) and Android (Capacitor).
// Without them, the browser-side S3 calls from mobile fail CORS checks.
export const liveSyncOrigins = ["app://obsidian.md", "capacitor://localhost", "http://localhost"];

// The 1Password vault that holds the access key item.
export const itemVault = config.get("itemVault") ?? "Cloud Services";
