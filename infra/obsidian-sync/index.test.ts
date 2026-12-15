import * as pulumi from "@pulumi/pulumi";
import { beforeAll, describe, expect, it } from "vitest";

// Unit tests run the program against Pulumi mocks: no AWS, state or passphrase.
const accountId = "123456789012";
const region = "us-east-2";
const bucketName = `obsidian-sync-${accountId}-${region}-an`;
const bucketArn = `arn:aws:s3:::${bucketName}`;

type Inputs = Record<string, any>;

const registered = new Map<string, Inputs>();
const waiters = new Map<string, (inputs: Inputs) => void>();

function registeredInputs(type: string): Promise<Inputs> {
  const inputs = registered.get(type);
  if (inputs) return Promise.resolve(inputs);
  return new Promise((resolve) => waiters.set(type, resolve));
}

function outputValue<T>(output: pulumi.Output<T>): Promise<T> {
  return new Promise((resolve) => output.apply(resolve));
}

// Order-insensitive, duplicate-sensitive equality.
function expectExactly(actual: string[], expected: string[]) {
  expect(actual).toHaveLength(expected.length);
  expect(new Set(actual)).toEqual(new Set(expected));
}

async function policyStatements(): Promise<{ actions: string[]; resources: string[] }[]> {
  const inputs = await registeredInputs("aws:iam/userPolicy:UserPolicy");
  const policy = JSON.parse(inputs.policy);
  return policy.Statement.map((statement: Inputs) => {
    expect(statement.Effect).toBe("Allow");
    return { actions: [statement.Action].flat(), resources: [statement.Resource].flat() };
  });
}

pulumi.runtime.setMocks(
  {
    newResource: ({ type, name, inputs }) => {
      registered.set(type, inputs);
      waiters.get(type)?.(inputs);
      switch (type) {
        case "aws:s3/bucket:Bucket":
          return {
            id: inputs.bucket,
            state: { ...inputs, arn: `arn:aws:s3:::${inputs.bucket}`, region },
          };
        case "aws:iam/accessKey:AccessKey":
          return { id: "AKIAMOCK", state: { ...inputs, secret: "mock-secret" } };
        default:
          return { id: `${name}-id`, state: inputs };
      }
    },
    call: ({ token, inputs }) => {
      switch (token) {
        case "aws:index/getCallerIdentity:getCallerIdentity":
          return { accountId, arn: `arn:aws:iam::${accountId}:user/test`, userId: "test" };
        case "aws:index/getRegion:getRegion":
          return { region, name: region };
        default:
          return inputs;
      }
    },
  },
  "obsidian-sync",
  "test",
);

let program: typeof import("./index");

beforeAll(async () => {
  // index.ts registers resources on import, so import it after setMocks.
  program = await import("./index");
});

describe("bucket", () => {
  it("uses the account-regional namespace and name", async () => {
    const inputs = await registeredInputs("aws:s3/bucket:Bucket");
    expect(inputs.bucketNamespace).toBe("account-regional");
    expect(inputs.bucket).toBe(bucketName);
    expect(await outputValue(program.bucketName)).toBe(bucketName);
  });

  it("turns on all four public access blocks", async () => {
    const inputs = await registeredInputs("aws:s3/bucketPublicAccessBlock:BucketPublicAccessBlock");
    expect(inputs).toMatchObject({
      blockPublicAcls: true,
      blockPublicPolicy: true,
      ignorePublicAcls: true,
      restrictPublicBuckets: true,
    });
  });

  it("enables versioning", async () => {
    const inputs = await registeredInputs("aws:s3/bucketVersioning:BucketVersioning");
    expect(inputs.versioningConfiguration.status).toBe("Enabled");
  });

  it("allows exactly the Obsidian origins and LiveSync methods", async () => {
    const inputs = await registeredInputs("aws:s3/bucketCorsConfiguration:BucketCorsConfiguration");
    expect(inputs.corsRules).toHaveLength(1);
    const [rule] = inputs.corsRules;
    expectExactly(rule.allowedOrigins, [
      "app://obsidian.md",
      "capacitor://localhost",
      "http://localhost",
    ]);
    expectExactly(rule.allowedMethods, ["GET", "PUT", "POST", "DELETE", "HEAD"]);
  });
});

describe("IAM policy", () => {
  it("allows exactly list on the bucket and object read, write and delete", async () => {
    const [list, objects, ...rest] = await policyStatements();
    expect(rest).toEqual([]);
    expectExactly(list.actions, ["s3:ListBucket"]);
    expectExactly(list.resources, [bucketArn]);
    expectExactly(objects.actions, ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"]);
    expectExactly(objects.resources, [`${bucketArn}/*`]);
  });

  it("has no wildcard actions", async () => {
    for (const { actions } of await policyStatements()) {
      for (const action of actions) expect(action).not.toContain("*");
    }
  });
});

describe("outputs", () => {
  it("exports the secret access key as a secret", async () => {
    expect(await pulumi.isSecret(program.secretAccessKey)).toBe(true);
  });
});
