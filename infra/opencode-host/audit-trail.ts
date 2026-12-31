// The record of what happens in the AWS account: one CloudTrail trail, and the
// bucket that keeps its logs for 90 days. The rules in account-alerts.ts get
// their events only while a trail is logging.
import * as AWS from "@pulumi/aws";
import * as Pulumi from "@pulumi/pulumi";

const name = "opencode-host-trail";
const accountId = AWS.getCallerIdentityOutput().accountId;
const region = AWS.getRegionOutput().region;
// Built from the name, because the bucket policy must exist before the trail.
const trailArn = Pulumi.interpolate`arn:aws:cloudtrail:${region}:${accountId}:trail/${name}`;

export const bucket = new AWS.s3.Bucket(
  name,
  {
    // The account's service control policy allows only this kind of name.
    bucket: Pulumi.interpolate`${name}-${accountId}-${region}-an`,
    bucketNamespace: "account-regional",
  },
  { protect: true },
);

new AWS.s3.BucketPublicAccessBlock(name, {
  bucket: bucket.id,
  blockPublicAcls: true,
  blockPublicPolicy: true,
  ignorePublicAcls: true,
  restrictPublicBuckets: true,
});

new AWS.s3.BucketServerSideEncryptionConfiguration(name, {
  bucket: bucket.id,
  rules: [{ applyServerSideEncryptionByDefault: { sseAlgorithm: "AES256" } }],
});

new AWS.s3.BucketLifecycleConfiguration(name, {
  bucket: bucket.id,
  rules: [{ id: "expire-logs", status: "Enabled", filter: {}, expiration: { days: 90 } }],
});

const bucketPolicy = new AWS.s3.BucketPolicy(name, {
  bucket: bucket.id,
  policy: Pulumi.jsonStringify({
    Version: "2012-10-17",
    Statement: [
      {
        Sid: "TrailChecksBucket",
        Effect: "Allow",
        Principal: { Service: "cloudtrail.amazonaws.com" },
        Action: "s3:GetBucketAcl",
        Resource: bucket.arn,
        Condition: { StringEquals: { "aws:SourceArn": trailArn } },
      },
      {
        Sid: "TrailWritesLogs",
        Effect: "Allow",
        Principal: { Service: "cloudtrail.amazonaws.com" },
        Action: "s3:PutObject",
        Resource: Pulumi.interpolate`${bucket.arn}/AWSLogs/${accountId}/*`,
        Condition: {
          StringEquals: {
            "aws:SourceArn": trailArn,
            "s3:x-amz-acl": "bucket-owner-full-control",
          },
        },
      },
      {
        // This account's admins could otherwise write without the policy's
        // leave. A person's request has no source ARN, which also counts as
        // "not equal".
        Sid: "NobodyElseWrites",
        Effect: "Deny",
        Principal: "*",
        Action: "s3:PutObject",
        Resource: Pulumi.interpolate`${bucket.arn}/*`,
        Condition: { ArnNotEquals: { "aws:SourceArn": trailArn } },
      },
    ],
  }),
});

// Without event selectors, a trail logs all management events and no data events.
export const trail = new AWS.cloudtrail.Trail(
  name,
  {
    name,
    s3BucketName: bucket.id,
    isMultiRegionTrail: true,
    enableLogFileValidation: true,
  },
  { protect: true, dependsOn: [bucketPolicy] },
);
