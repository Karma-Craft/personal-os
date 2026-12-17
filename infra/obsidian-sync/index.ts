import * as OnePassword from "@1password/pulumi-onepassword";
import * as AWS from "@pulumi/aws";
import * as Pulumi from "@pulumi/pulumi";
import { itemVault, liveSyncOrigins, namePrefix } from "./constants";
import { assertValidNamePrefix } from "./validation";

assertValidNamePrefix(namePrefix);

// The bucket holds the only remote copy of the encrypted LiveSync journals,
// so Pulumi refuses to delete it.
// The account's service control policy only allows buckets in the
// account-regional namespace, named <prefix>-<account>-<region>-an.
const accountId = AWS.getCallerIdentityOutput().accountId;
const region = AWS.getRegionOutput().region;
const bucket = new AWS.s3.Bucket(
  "obsidian-sync",
  {
    bucket: Pulumi.interpolate`${namePrefix}-${accountId}-${region}-an`,
    bucketNamespace: "account-regional",
    forceDestroy: false,
  },
  { protect: true },
);

// Losing either would expose the vault or drop its version history, so
// Pulumi refuses to delete them too.
new AWS.s3.BucketPublicAccessBlock(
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

new AWS.s3.BucketVersioning(
  "obsidian-sync",
  {
    bucket: bucket.id,
    versioningConfiguration: { status: "Enabled" },
  },
  { protect: true },
);

new AWS.s3.BucketCorsConfiguration("obsidian-sync", {
  bucket: bucket.id,
  corsRules: [
    {
      allowedOrigins: liveSyncOrigins,
      allowedMethods: ["GET", "PUT", "POST", "DELETE", "HEAD"],
      allowedHeaders: ["*"],
      exposeHeaders: ["ETag"],
      maxAgeSeconds: 3600,
    },
  ],
});

const user = new AWS.iam.User("obsidian-sync", {
  name: namePrefix,
  path: `/${namePrefix}/`,
});

new AWS.iam.UserPolicy("obsidian-sync-bucket-access", {
  user: user.name,
  policy: Pulumi.jsonStringify({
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
        Resource: Pulumi.interpolate`${bucket.arn}/*`,
      },
    ],
  }),
});

const accessKey = new AWS.iam.AccessKey("obsidian-sync", { user: user.name });
export const endpoint = Pulumi.interpolate`https://s3.${bucket.region}.amazonaws.com`;

// Devices copy LiveSync's settings from this item, so the secret never passes
// through stack outputs or task logs. The provider signs in through the
// 1Password desktop app (`onepassword:account` in Pulumi.yaml).
const vault = OnePassword.getVaultOutput({ name: itemVault });
const accessKeyItem = new OnePassword.Item("obsidian-sync-access-key", {
  vault: vault.uuid,
  title: `${namePrefix} S3 access key`,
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
          value: Pulumi.secret(accessKey.secret),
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
export const accessKeyItemRef = Pulumi.interpolate`op://${accessKeyItem.vault}/${accessKeyItem.uuid}`;
