import * as aws from "@pulumi/aws";
import * as pulumi from "@pulumi/pulumi";

// Origins Obsidian uses: desktop, iOS (Capacitor) and Android (Capacitor).
// Without them, the browser-side S3 calls from mobile fail CORS checks.
const livesyncOrigins = ["app://obsidian.md", "capacitor://localhost", "http://localhost"];

// Prefixes the bucket and IAM user names, so another stack (a disposable
// vault, say) gets its own bucket and keys. `dev` uses the default.
const prefix = new pulumi.Config().get("namePrefix") ?? "obsidian-sync";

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

export const bucketName = bucket.bucket;
export const bucketRegion = bucket.region;
export const endpoint = pulumi.interpolate`https://s3.${bucket.region}.amazonaws.com`;
export const userName = user.name;
export const accessKeyId = accessKey.id;
export const secretAccessKey = pulumi.secret(accessKey.secret);
