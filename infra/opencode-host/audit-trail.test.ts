import { beforeAll, describe, expect, it } from "vitest";
import { type Inputs, isProtected } from "./test/pulumi-mocks";
import { accountId, type DevStack, runDev } from "./test/run-dev";

const name = "opencode-host-trail";
const bucketId = `aws:s3/bucket:Bucket::${name}`;
const trailArn = `arn:aws:cloudtrail:us-east-2:${accountId}:trail/${name}`;

let stack: DevStack;
let trail: Inputs;

beforeAll(async () => {
  stack = await runDev();
  trail = stack.resource("aws:cloudtrail/trail:Trail", name);
});

describe("audit trail", () => {
  it("is the only one, and records every Region's management events", () => {
    expect(stack.resourcesOfType("aws:cloudtrail/trail:Trail")).toHaveLength(1);
    expect(trail).toMatchObject({ s3BucketName: bucketId, isMultiRegionTrail: true });
    // By default a trail logs all management events and nothing else.
    for (const narrowing of [
      "enableLogging",
      "includeGlobalServiceEvents",
      "eventSelectors",
      "advancedEventSelectors",
    ]) {
      expect(trail).not.toHaveProperty(narrowing);
    }
  });

  it("can prove that no log file was changed", () => {
    expect(trail.enableLogFileValidation).toBe(true);
  });

  it("is protected from deletion by Pulumi, and so are its logs", async () => {
    const module = await import("./audit-trail");
    expect(isProtected(module.trail)).toBe(true);
    expect(isProtected(module.bucket)).toBe(true);
  });
});

describe("audit trail bucket", () => {
  it("has a name the account allows", () => {
    // S3 also limits it to 63 characters.
    expect(stack.resource("aws:s3/bucket:Bucket", name)).toEqual({
      bucket: `opencode-host-trail-${accountId}-us-east-2-an`,
      bucketNamespace: "account-regional",
    });
  });

  it("blocks all public access", () => {
    expect(
      stack.resource("aws:s3/bucketPublicAccessBlock:BucketPublicAccessBlock", name),
    ).toMatchObject({
      bucket: bucketId,
      blockPublicAcls: true,
      blockPublicPolicy: true,
      ignorePublicAcls: true,
      restrictPublicBuckets: true,
    });
  });

  it("is encrypted", () => {
    const type =
      "aws:s3/bucketServerSideEncryptionConfiguration:BucketServerSideEncryptionConfiguration";
    expect(stack.resource(type, name)).toMatchObject({
      bucket: bucketId,
      rules: [{ applyServerSideEncryptionByDefault: { sseAlgorithm: "AES256" } }],
    });
  });

  it("expires every log after 90 days", () => {
    const { bucket, rules } = stack.resource(
      "aws:s3/bucketLifecycleConfiguration:BucketLifecycleConfiguration",
      name,
    );
    expect(bucket).toBe(bucketId);
    expect(rules).toHaveLength(1);
    // An empty filter covers every object.
    expect(rules[0]).toMatchObject({ status: "Enabled", filter: {}, expiration: { days: 90 } });
  });

  it("accepts writes only from this trail", () => {
    const { bucket, policy } = stack.resource("aws:s3/bucketPolicy:BucketPolicy", name);
    expect(bucket).toBe(bucketId);
    // The first two are the policy CloudTrail documents:
    // https://docs.aws.amazon.com/awscloudtrail/latest/userguide/create-s3-bucket-policy-for-cloudtrail.html
    expect(JSON.parse(policy).Statement).toEqual([
      {
        Sid: "TrailChecksBucket",
        Effect: "Allow",
        Principal: { Service: "cloudtrail.amazonaws.com" },
        Action: "s3:GetBucketAcl",
        Resource: `arn of ${name}`,
        Condition: { StringEquals: { "aws:SourceArn": trailArn } },
      },
      {
        Sid: "TrailWritesLogs",
        Effect: "Allow",
        Principal: { Service: "cloudtrail.amazonaws.com" },
        Action: "s3:PutObject",
        Resource: `arn of ${name}/AWSLogs/${accountId}/*`,
        Condition: {
          StringEquals: {
            "aws:SourceArn": trailArn,
            "s3:x-amz-acl": "bucket-owner-full-control",
          },
        },
      },
      {
        Sid: "NobodyElseWrites",
        Effect: "Deny",
        Principal: "*",
        Action: "s3:PutObject",
        Resource: `arn of ${name}/*`,
        Condition: { ArnNotEquals: { "aws:SourceArn": trailArn } },
      },
    ]);
  });

  it("names the trail by its real name, or CloudTrail couldn't write", () => {
    expect(trail.name).toBe(name);
  });
});
