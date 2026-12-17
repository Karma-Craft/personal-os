import { beforeAll, describe, expect, it, vi } from "vitest";
import {
  type Inputs,
  type MockedStack,
  outputValue,
  runMockedStack,
  secretInput,
} from "./test/pulumi-mocks";

const accountId = "123456789012";
const itemUuid = "mock-item-uuid";
const vaultUuid = (name: string) => `mock-vault-${name.toLowerCase().replaceAll(" ", "-")}`;

const types = {
  bucket: "aws:s3/bucket:Bucket",
  publicAccessBlock: "aws:s3/bucketPublicAccessBlock:BucketPublicAccessBlock",
  versioning: "aws:s3/bucketVersioning:BucketVersioning",
  encryption:
    "aws:s3/bucketServerSideEncryptionConfiguration:BucketServerSideEncryptionConfiguration",
  lifecycle: "aws:s3/bucketLifecycleConfiguration:BucketLifecycleConfiguration",
  user: "aws:iam/user:User",
  userPolicy: "aws:iam/userPolicy:UserPolicy",
  accessKey: "aws:iam/accessKey:AccessKey",
  item: "onepassword:index/item:Item",
};

let stack: MockedStack<typeof import("./index")>;
let bucketArn: string;
const bucketName = `obsidian-backup-${accountId}-us-east-2-an`;

function runDev(overrides?: Record<string, string>) {
  return runMockedStack(
    {
      projectDir: __dirname,
      stack: "dev",
      config: { "aws:region": "us-east-2", ...overrides },
      state: {
        [types.bucket]: ({ inputs }, config) => ({
          id: inputs.bucket,
          state: { arn: `arn:aws:s3:::${inputs.bucket}`, region: config["aws:region"] },
        }),
        [types.accessKey]: () => ({ id: "AKIAMOCK", state: { secret: "mock-secret" } }),
        [types.item]: () => ({ id: itemUuid, state: { uuid: itemUuid } }),
      },
      calls: {
        "aws:index/getCallerIdentity:getCallerIdentity": () => ({
          accountId,
          arn: `arn:aws:iam::${accountId}:user/test`,
          userId: "test",
        }),
        "aws:index/getRegion:getRegion": (_, config) => ({
          region: config["aws:region"],
          name: config["aws:region"],
        }),
        "onepassword:index/getVault:getVault": ({ name }) => ({
          name,
          uuid: vaultUuid(name),
          description: "",
        }),
      },
    },
    () => import("./index"),
  );
}

beforeAll(async () => {
  stack = await runDev();
  bucketArn = `arn:aws:s3:::${bucketName}`;
});

function policy(): { Statement: Inputs[] } {
  return JSON.parse(stack.resource(types.userPolicy, "obsidian-backup-bucket-access").policy);
}

describe("stack", () => {
  it("registers exactly the expected resources, and no CORS", () => {
    expect(stack.keys()).toEqual(
      [
        `${types.accessKey}::obsidian-backup`,
        `${types.bucket}::obsidian-backup`,
        `${types.item}::obsidian-backup-access-key`,
        `${types.encryption}::obsidian-backup`,
        `${types.lifecycle}::obsidian-backup`,
        `${types.publicAccessBlock}::obsidian-backup`,
        `${types.versioning}::obsidian-backup`,
        `${types.user}::obsidian-backup`,
        `${types.userPolicy}::obsidian-backup-bucket-access`,
      ].toSorted(),
    );
    expect(stack.keys().some((key) => key.toLowerCase().includes("cors"))).toBe(false);
  });
});

describe("bucket", () => {
  it("uses the account-regional name and is a second bucket, not obsidian-sync's", async () => {
    const inputs = stack.resource(types.bucket, "obsidian-backup");
    expect(inputs.bucketNamespace).toBe("account-regional");
    expect(inputs.bucket).toBe(bucketName);
    expect(inputs.bucket).not.toContain("obsidian-sync");
    expect(await outputValue(stack.program.bucketName)).toBe(bucketName);
  });

  it("protects exactly the bucket, access block, versioning, encryption and lifecycle", () => {
    // `protect` is read from each registration request by the mock helper.
    const protectedKeys = stack.protectedKeys();
    expect(protectedKeys).toEqual(
      [
        `${types.bucket}::obsidian-backup`,
        `${types.publicAccessBlock}::obsidian-backup`,
        `${types.versioning}::obsidian-backup`,
        `${types.encryption}::obsidian-backup`,
        `${types.lifecycle}::obsidian-backup`,
      ].toSorted(),
    );
    expect(stack.resource(types.bucket, "obsidian-backup").forceDestroy).toBe(false);
  });

  it("turns on all four public access blocks", () => {
    expect(stack.resource(types.publicAccessBlock, "obsidian-backup")).toMatchObject({
      blockPublicAcls: true,
      blockPublicPolicy: true,
      ignorePublicAcls: true,
      restrictPublicBuckets: true,
    });
  });

  it("enables versioning", () => {
    expect(stack.resource(types.versioning, "obsidian-backup").versioningConfiguration.status).toBe(
      "Enabled",
    );
  });

  it("encrypts by default with SSE-S3", () => {
    expect(stack.resource(types.encryption, "obsidian-backup").rules).toEqual([
      { applyServerSideEncryptionByDefault: { sseAlgorithm: "AES256" } },
    ]);
  });

  it("expires noncurrent versions after 7 days and aborts multipart uploads after 1", () => {
    const { rules } = stack.resource(types.lifecycle, "obsidian-backup");
    expect(rules).toHaveLength(1);
    expect(rules[0]).toMatchObject({
      status: "Enabled",
      noncurrentVersionExpiration: { noncurrentDays: 7 },
      abortIncompleteMultipartUpload: { daysAfterInitiation: 1 },
    });
    // Only expired delete markers go; no rule expires current objects by age,
    // restic's forget does that.
    expect(rules[0].expiration).toEqual({ expiredObjectDeleteMarker: true });
  });
});

describe("IAM policy", () => {
  it("lists only the bucket", () => {
    const statement = policy().Statement.find((s) => s.Sid === "ListBackupBucket");
    expect(statement).toEqual({
      Sid: "ListBackupBucket",
      Effect: "Allow",
      Action: "s3:ListBucket",
      Resource: bucketArn,
    });
  });

  it("allows only get, put and delete of the bucket's objects", () => {
    const statement = policy().Statement.find((s) => s.Sid === "ReadWriteBackupObjects");
    expect(statement?.Resource).toBe(`${bucketArn}/*`);
    expect(statement?.Action.toSorted()).toEqual(
      ["s3:DeleteObject", "s3:GetObject", "s3:PutObject"].toSorted(),
    );
  });

  it("never allows deleting versions, wildcards or other buckets", () => {
    const { Statement } = policy();
    expect(Statement).toHaveLength(2);
    for (const statement of Statement) {
      expect(statement.Effect).toBe("Allow");
      for (const action of [statement.Action].flat()) {
        expect(action).not.toContain("*");
        expect(action).not.toContain("DeleteObjectVersion");
      }
      for (const resource of [statement.Resource].flat()) {
        expect(resource === bucketArn || resource === `${bucketArn}/*`).toBe(true);
        expect(resource).not.toMatch(/^\*|:::\*/);
      }
    }
    expect(JSON.stringify(policy())).not.toContain("DeleteObjectVersion");
  });
});

const fields = () => {
  const { value: sections } = secretInput(
    stack.resource(types.item, "obsidian-backup-access-key").sections,
  );
  expect(sections).toHaveLength(1);
  return new Map<string, Inputs>(sections[0].fields.map((f: Inputs) => [f.label, f]));
};

describe("1Password item", () => {
  it("lives in Cloud Services and is titled by the prefix", () => {
    expect(stack.resource(types.item, "obsidian-backup-access-key")).toMatchObject({
      vault: vaultUuid("Cloud Services"),
      title: "obsidian-backup S3 access key",
    });
  });

  it("holds the connection values, the secret concealed, and no restic password", () => {
    const byLabel = fields();
    expect([...byLabel.keys()].toSorted()).toEqual(
      ["access key ID", "bucket", "endpoint", "region", "secret access key"].toSorted(),
    );
    expect(byLabel.get("secret access key")).toMatchObject({
      type: "CONCEALED",
      value: "mock-secret",
    });
    expect(byLabel.get("bucket")?.value).toBe(bucketName);
    const { sections } = stack.resource(types.item, "obsidian-backup-access-key");
    expect(secretInput(sections).secret).toBe(true);
  });
});

describe("outputs", () => {
  it("exports exactly the non-secret outputs", () => {
    expect(Object.keys(stack.program).toSorted()).toEqual(
      [
        "accessKeyId",
        "accessKeyItemRef",
        "bucketName",
        "bucketRegion",
        "endpoint",
        "userName",
      ].toSorted(),
    );
  });
});

describe("namePrefix", () => {
  it("rejects an invalid prefix at load time", async () => {
    vi.resetModules();
    await expect(runDev({ namePrefix: "Bad_Prefix" })).rejects.toThrow(/namePrefix .* is invalid/);
  });
});
