import * as pulumi from "@pulumi/pulumi";
import { beforeAll, describe, expect, it } from "vitest";
import { type Inputs, type MockedStack, outputValue, runMockedStack } from "./test/pulumi-mocks";

// Runs the program with the committed `dev` stack config against Pulumi mocks.
const accountId = "123456789012";

const types = {
  bucket: "aws:s3/bucket:Bucket",
  publicAccessBlock: "aws:s3/bucketPublicAccessBlock:BucketPublicAccessBlock",
  versioning: "aws:s3/bucketVersioning:BucketVersioning",
  cors: "aws:s3/bucketCorsConfiguration:BucketCorsConfiguration",
  user: "aws:iam/user:User",
  userPolicy: "aws:iam/userPolicy:UserPolicy",
  accessKey: "aws:iam/accessKey:AccessKey",
};

let stack: MockedStack<typeof import("./index")>;
let bucketName: string;
let bucketArn: string;

beforeAll(async () => {
  stack = await runMockedStack(
    {
      projectDir: __dirname,
      stack: "dev",
      state: {
        [types.bucket]: ({ inputs }, config) => ({
          id: inputs.bucket,
          state: { arn: `arn:aws:s3:::${inputs.bucket}`, region: config["aws:region"] },
        }),
        [types.accessKey]: () => ({ id: "AKIAMOCK", state: { secret: "mock-secret" } }),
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
      },
    },
    // index.ts registers resources on import, so import it after the mocks.
    () => import("./index"),
  );
  bucketName = `obsidian-sync-${accountId}-${stack.config["aws:region"]}-an`;
  bucketArn = `arn:aws:s3:::${bucketName}`;
});

// Order-insensitive, duplicate-sensitive equality.
function expectExactly(actual: string[], expected: string[]) {
  expect(actual.toSorted()).toEqual(expected.toSorted());
}

function policyStatementsBySid(): Map<string, Inputs> {
  const policy = JSON.parse(stack.resource(types.userPolicy, "obsidian-sync-bucket-access").policy);
  const statements: Inputs[] = policy.Statement;
  const bySid = new Map(statements.map((statement) => [statement.Sid, statement]));
  expect(bySid.size, "every statement has its own Sid").toBe(statements.length);
  return bySid;
}

describe("stack", () => {
  it("registers exactly the expected resources", () => {
    // A new resource, such as a policy attachment, a bucket policy or a
    // second CORS rule set, fails here until this list changes deliberately.
    expect(stack.keys()).toEqual(
      [
        `${types.accessKey}::obsidian-sync`,
        `${types.bucket}::obsidian-sync`,
        `${types.cors}::obsidian-sync`,
        `${types.publicAccessBlock}::obsidian-sync`,
        `${types.versioning}::obsidian-sync`,
        `${types.user}::obsidian-sync`,
        `${types.userPolicy}::obsidian-sync-bucket-access`,
      ].toSorted(),
    );
  });

  it("keeps today's names with the dev config", async () => {
    expect(stack.config).toEqual({ "aws:region": "us-east-2" });
    expect(stack.resource(types.bucket, "obsidian-sync").bucket).toBe(
      `obsidian-sync-${accountId}-us-east-2-an`,
    );
    expect(stack.resource(types.user, "obsidian-sync")).toMatchObject({
      name: "obsidian-sync",
      path: "/obsidian-sync/",
    });
    expect(await outputValue(stack.program.userName)).toBe("obsidian-sync");
  });
});

describe("bucket", () => {
  it("uses the account-regional namespace and name", async () => {
    const inputs = stack.resource(types.bucket, "obsidian-sync");
    expect(inputs.bucketNamespace).toBe("account-regional");
    expect(inputs.bucket).toBe(bucketName);
    expect(await outputValue(stack.program.bucketName)).toBe(bucketName);
  });

  it("turns on all four public access blocks", () => {
    expect(stack.resource(types.publicAccessBlock, "obsidian-sync")).toMatchObject({
      blockPublicAcls: true,
      blockPublicPolicy: true,
      ignorePublicAcls: true,
      restrictPublicBuckets: true,
    });
  });

  it("enables versioning", () => {
    const inputs = stack.resource(types.versioning, "obsidian-sync");
    expect(inputs.versioningConfiguration.status).toBe("Enabled");
  });

  it("allows exactly the Obsidian origins and LiveSync methods", () => {
    const { corsRules } = stack.resource(types.cors, "obsidian-sync");
    expect(corsRules).toHaveLength(1);
    const [rule] = corsRules;
    expectExactly(rule.allowedOrigins, [
      "app://obsidian.md",
      "capacitor://localhost",
      "http://localhost",
    ]);
    expectExactly(rule.allowedMethods, ["GET", "PUT", "POST", "DELETE", "HEAD"]);
  });
});

describe("IAM policy", () => {
  it("has exactly the list and object statements", () => {
    expectExactly(
      [...policyStatementsBySid().keys()],
      ["ListLiveSyncBucket", "ReadWriteLiveSyncObjects"],
    );
  });

  it("allows listing only the bucket", () => {
    const statement = policyStatementsBySid().get("ListLiveSyncBucket");
    expect(statement).toEqual({
      Sid: "ListLiveSyncBucket",
      Effect: "Allow",
      Action: "s3:ListBucket",
      Resource: bucketArn,
    });
  });

  it("allows only object read, write and delete in the bucket", () => {
    const statement = policyStatementsBySid().get("ReadWriteLiveSyncObjects");
    expect(statement).toMatchObject({ Effect: "Allow", Resource: `${bucketArn}/*` });
    expect(Object.keys(statement ?? {}).toSorted()).toEqual([
      "Action",
      "Effect",
      "Resource",
      "Sid",
    ]);
    expectExactly(statement?.Action, ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"]);
  });

  it("has no wildcard actions", () => {
    for (const statement of policyStatementsBySid().values()) {
      for (const action of [statement.Action].flat()) expect(action).not.toContain("*");
    }
  });
});

describe("outputs", () => {
  it("exports the secret access key as a secret", async () => {
    expect(await pulumi.isSecret(stack.program.secretAccessKey)).toBe(true);
  });
});
