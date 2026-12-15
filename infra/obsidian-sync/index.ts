import * as onepassword from "@1password/pulumi-onepassword";
import * as aws from "@pulumi/aws";
import * as pulumi from "@pulumi/pulumi";

// Prefixes the bucket and IAM user names, so another stack (a disposable
// vault, say) gets its own bucket and keys. `dev` uses the default. The limit
// keeps the bucket name, <prefix>-<account>-<region>-an, within S3's 63
// characters. S3 also reserves some bucket-name prefixes.
const config = new pulumi.Config();
const prefix = config.get("namePrefix") ?? "obsidian-sync";
const reservedPrefixes = ["xn--", "sthree-", "amzn-s3-demo-"];
if (!/^[a-z0-9][a-z0-9-]{0,36}$/.test(prefix)) {
  throw new Error(
    `namePrefix "${prefix}" is invalid: use 1 to 37 lowercase letters, digits or hyphens, starting with a letter or digit.`,
  );
}
const reserved = reservedPrefixes.find((p) => prefix.startsWith(p));
if (reserved) {
  throw new Error(
    `namePrefix "${prefix}" is invalid: S3 reserves bucket names starting with "${reserved}".`,
  );
}

// Origins Obsidian uses: desktop, iOS (Capacitor) and Android (Capacitor).
// Without them, the browser-side S3 calls from mobile fail CORS checks.
const livesyncOrigins = ["app://obsidian.md", "capacitor://localhost", "http://localhost"];

// The bucket holds the only remote copy of the encrypted LiveSync journals,
// so Pulumi refuses to delete it.
// The account's service control policy only allows buckets in the
// account-regional namespace, named <prefix>-<account>-<region>-an.
const accountId = aws.getCallerIdentityOutput().accountId;
const region = aws.getRegionOutput().region;
const bucket = new aws.s3.Bucket(
  "obsidian-sync",
  {
    bucket: pulumi.interpolate`${prefix}-${accountId}-${region}-an`,
    bucketNamespace: "account-regional",
    forceDestroy: false,
  },
  { protect: true },
);

// Losing either would expose the vault or drop its version history, so
// Pulumi refuses to delete them too.
new aws.s3.BucketPublicAccessBlock(
  "obsidian-sync",
  {
    bucket: bucket.id,
    blockPublicAcls: true,
    blockPublicPolicy: true,
    ignorePublicAcls: true,
    restrictPublicBuckets: true,
  },
  { protect: true },
);

new aws.s3.BucketVersioning(
  "obsidian-sync",
  {
    bucket: bucket.id,
    versioningConfiguration: { status: "Enabled" },
  },
  { protect: true },
);

new aws.s3.BucketCorsConfiguration("obsidian-sync", {
  bucket: bucket.id,
  corsRules: [
    {
      allowedOrigins: livesyncOrigins,
      allowedMethods: ["GET", "PUT", "POST", "DELETE", "HEAD"],
      allowedHeaders: ["*"],
      exposeHeaders: ["ETag"],
      maxAgeSeconds: 3600,
    },
  ],
});

const user = new aws.iam.User("obsidian-sync", {
  name: prefix,
  path: `/${prefix}/`,
});

new aws.iam.UserPolicy("obsidian-sync-bucket-access", {
  user: user.name,
  policy: pulumi.jsonStringify({
    Version: "2012-10-17",
    Statement: [
      {
        Sid: "ListLiveSyncBucket",
        Effect: "Allow",
        Action: "s3:ListBucket",
        Resource: bucket.arn,
      },
      {
        Sid: "ReadWriteLiveSyncObjects",
        Effect: "Allow",
        Action: ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"],
        Resource: pulumi.interpolate`${bucket.arn}/*`,
      },
    ],
  }),
});

const accessKey = new aws.iam.AccessKey("obsidian-sync", { user: user.name });
export const endpoint = pulumi.interpolate`https://s3.${bucket.region}.amazonaws.com`;

// Devices copy LiveSync's settings from this item, so the secret never passes
// through stack outputs or task logs. The provider signs in through the
// 1Password desktop app (`onepassword:account` in Pulumi.yaml).
const itemVault = config.get("itemVault") ?? "Cloud Services";
const vault = onepassword.getVaultOutput({ name: itemVault });
const accessKeyItem = new onepassword.Item("obsidian-sync-access-key", {
  vault: vault.uuid,
  title: `${prefix} S3 access key`,
  category: "secure_note",
  sections: [
    {
      label: "LiveSync",
      fields: [
        { label: "endpoint", type: "URL", value: endpoint },
        { label: "region", type: "STRING", value: bucket.region },
        { label: "bucket", type: "STRING", value: bucket.bucket },
        { label: "access key ID", type: "STRING", value: accessKey.id },
        {
          label: "secret access key",
          type: "CONCEALED",
          value: pulumi.secret(accessKey.secret),
        },
      ],
    },
  ],
});

export const bucketName = bucket.bucket;
export const bucketRegion = bucket.region;
export const userName = user.name;
export const accessKeyId = accessKey.id;
// Where LiveSync's settings live, as `op://<vault uuid>/<item uuid>`. IDs keep
// the reference valid if the vault or item is renamed.
export const accessKeyItemRef = pulumi.interpolate`op://${accessKeyItem.vault}/${accessKeyItem.uuid}`;
