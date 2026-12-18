import * as OnePassword from "@1password/pulumi-onepassword";
import * as AWS from "@pulumi/aws";
import * as Pulumi from "@pulumi/pulumi";

// Prefixes the bucket and IAM user names, so another stack gets its own bucket
// and keys. `dev` uses the default. The limit keeps the bucket name,
// <prefix>-<account>-<region>-an, within S3's 63 characters. S3 also reserves
// some bucket-name prefixes.
const config = new Pulumi.Config();
const prefix = config.get("namePrefix") ?? "obsidian-backup";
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

// restic keeps its repository's data as objects and "forget --prune" deletes
// them, so the key needs object delete but never version delete. Noncurrent
// versions are the safety net behind that: they expire after 7 days.
// The account's service control policy only allows buckets in the
// account-regional namespace, named <prefix>-<account>-<region>-an.
const accountId = AWS.getCallerIdentityOutput().accountId;
const region = AWS.getRegionOutput().region;
const bucket = new AWS.s3.Bucket(
  "obsidian-backup",
  {
    bucket: Pulumi.interpolate`${prefix}-${accountId}-${region}-an`,
    bucketNamespace: "account-regional",
    forceDestroy: false,
  },
  { protect: true },
);

// Losing any of these would expose the backups or drop their protection, so
// Pulumi refuses to delete them too (as it does the lifecycle configuration
// below). There is deliberately no CORS
// configuration: nothing browser-side reaches this bucket.
new AWS.s3.BucketPublicAccessBlock(
  "obsidian-backup",
  {
    bucket: bucket.id,
    blockPublicAcls: true,
    blockPublicPolicy: true,
    ignorePublicAcls: true,
    restrictPublicBuckets: true,
  },
  { protect: true },
);

const versioning = new AWS.s3.BucketVersioning(
  "obsidian-backup",
  {
    bucket: bucket.id,
    versioningConfiguration: { status: "Enabled" },
  },
  { protect: true },
);

new AWS.s3.BucketServerSideEncryptionConfiguration(
  "obsidian-backup",
  {
    bucket: bucket.id,
    rules: [{ applyServerSideEncryptionByDefault: { sseAlgorithm: "AES256" } }],
  },
  { protect: true },
);

// Lifecycle needs versioning on first. Protected too: deleting it would
// silently stop expiry and let versions pile up.
new AWS.s3.BucketLifecycleConfiguration(
  "obsidian-backup",
  {
    bucket: bucket.id,
    rules: [
      {
        id: "expire-noncurrent-and-incomplete",
        status: "Enabled",
        filter: {},
        noncurrentVersionExpiration: { noncurrentDays: 7 },
        expiration: { expiredObjectDeleteMarker: true },
        abortIncompleteMultipartUpload: { daysAfterInitiation: 1 },
      },
    ],
  },
  { dependsOn: [versioning], protect: true },
);

const user = new AWS.iam.User("obsidian-backup", {
  name: prefix,
  path: `/${prefix}/`,
});

new AWS.iam.UserPolicy("obsidian-backup-bucket-access", {
  user: user.name,
  policy: Pulumi.jsonStringify({
    Version: "2012-10-17",
    Statement: [
      {
        Sid: "ListBackupBucket",
        Effect: "Allow",
        Action: "s3:ListBucket",
        Resource: bucket.arn,
      },
      {
        Sid: "ReadWriteBackupObjects",
        Effect: "Allow",
        Action: ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"],
        Resource: Pulumi.interpolate`${bucket.arn}/*`,
      },
    ],
  }),
});

const accessKey = new AWS.iam.AccessKey("obsidian-backup", { user: user.name });
export const endpoint = Pulumi.interpolate`https://s3.${bucket.region}.amazonaws.com`;

// The backup job copies these into its env file, so the secret never passes
// through stack outputs or task logs. The restic repository password is not
// here: Pulumi overwrites this item on every `up`, so a hand-entered field
// would be lost. It lives in a separate item the owner creates; see the README.
const itemVault = config.get("itemVault") ?? "Cloud Services";
const vault = OnePassword.getVaultOutput({ name: itemVault });
const accessKeyItem = new OnePassword.Item("obsidian-backup-access-key", {
  vault: vault.uuid,
  title: `${prefix} S3 access key`,
  category: "secure_note",
  sections: [
    {
      label: "restic",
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
// As `op://<vault uuid>/<item uuid>`; IDs keep it valid if either is renamed.
export const accessKeyItemRef = Pulumi.interpolate`op://${accessKeyItem.vault}/${accessKeyItem.uuid}`;
