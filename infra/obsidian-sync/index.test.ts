import { beforeAll, describe, expect, it, vi } from "vitest";
import {
  type Inputs,
  type MockedStack,
  outputValue,
  runMockedStack,
  secretInput,
} from "./test/pulumi-mocks";
// Type-only, so it is erased and doesn't run the program at import time.
import type * as Index from "./index";

const accountId = "123456789012";
const itemUuid = "mock-item-uuid";
// A distinct UUID per vault name, so a test can tell which vault was looked up.
const vaultUuid = (name: string) => `mock-vault-${name.toLowerCase().replaceAll(" ", "-")}`;

const types = {
  bucket: "aws:s3/bucket:Bucket",
  publicAccessBlock: "aws:s3/bucketPublicAccessBlock:BucketPublicAccessBlock",
  versioning: "aws:s3/bucketVersioning:BucketVersioning",
  cors: "aws:s3/bucketCorsConfiguration:BucketCorsConfiguration",
  user: "aws:iam/user:User",
  userPolicy: "aws:iam/userPolicy:UserPolicy",
  accessKey: "aws:iam/accessKey:AccessKey",
  item: "onepassword:index/item:Item",
};

let stack: MockedStack<typeof Index>;
let bucketName: string;
let bucketArn: string;

// Runs the program against Pulumi mocks with the committed `dev` stack
// config, plus any overrides.
function runDev(overrides?: Record<string, string>) {
  return runMockedStack(
    {
      projectDir: __dirname,
      stack: "dev",
      config: overrides,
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
    // index.ts registers resources on import, so import it after the mocks.
    () => import("./index"),
  );
}

beforeAll(async () => {
  stack = await runDev();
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

function liveSyncFields(): Map<string, Inputs> {
  const { value: sections } = secretInput(
    stack.resource(types.item, "obsidian-sync-access-key").sections,
  );
  expect(sections).toHaveLength(1);
  expect(sections[0].label).toBe("LiveSync");
  const fields: Inputs[] = sections[0].fields;
  const byLabel = new Map(fields.map((field) => [field.label, field]));
  expect(byLabel.size, "every field has its own label").toBe(fields.length);
  return byLabel;
}

describe("stack", () => {
  it("registers exactly the expected resources", () => {
    // A new resource, such as a policy attachment, a bucket policy or a
    // second CORS rule set, fails here until this list changes deliberately.
    expect(stack.keys()).toEqual(
      [
        `${types.accessKey}::obsidian-sync`,
        `${types.bucket}::obsidian-sync`,
        `${types.item}::obsidian-sync-access-key`,
        `${types.cors}::obsidian-sync`,
        `${types.publicAccessBlock}::obsidian-sync`,
        `${types.versioning}::obsidian-sync`,
        `${types.user}::obsidian-sync`,
        `${types.userPolicy}::obsidian-sync-bucket-access`,
      ].toSorted(),
    );
  });

  it("keeps today's names with the dev config", async () => {
    // Only the config the names depend on: dev keeps the default namePrefix
    // and itemVault.
    expect(stack.config["aws:region"]).toBe("us-east-2");
    expect(stack.config).not.toHaveProperty(["obsidian-sync:namePrefix"]);
    expect(stack.config).not.toHaveProperty(["obsidian-sync:itemVault"]);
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

describe("1Password item", () => {
  it("lives in the Cloud Services vault, titled by the prefix", () => {
    expect(stack.resource(types.item, "obsidian-sync-access-key")).toMatchObject({
      vault: vaultUuid("Cloud Services"),
      title: "obsidian-sync S3 access key",
      category: "secure_note",
    });
  });

  it("holds the access key's secret as a concealed field", () => {
    expect(liveSyncFields().get("secret access key")).toEqual({
      label: "secret access key",
      type: "CONCEALED",
      value: "mock-secret",
    });
  });

  it("keeps the secret a Pulumi secret", () => {
    const { sections } = stack.resource(types.item, "obsidian-sync-access-key");
    expect(secretInput(sections).secret).toBe(true);
  });

  it("holds the other LiveSync connection values in plain fields", () => {
    const fields = liveSyncFields();
    expectExactly(
      [...fields.keys()],
      ["endpoint", "region", "bucket", "access key ID", "secret access key"],
    );
    expect(fields.get("endpoint")?.value).toBe("https://s3.us-east-2.amazonaws.com");
    expect(fields.get("bucket")?.value).toBe(bucketName);
    expect(fields.get("access key ID")?.value).toBe("AKIAMOCK");
  });
});

describe("outputs", () => {
  it("exports exactly the non-secret outputs", () => {
    // A new export, such as the secret access key, fails here.
    expectExactly(Object.keys(stack.program), [
      "accessKeyId",
      "accessKeyItemRef",
      "bucketName",
      "bucketRegion",
      "endpoint",
      "userName",
    ]);
    expect(stack.program).not.toHaveProperty("secretAccessKey");
  });

  it("points at the 1Password item by vault and item UUID", async () => {
    expect(await outputValue(stack.program.accessKeyItemRef)).toBe(
      `op://${vaultUuid("Cloud Services")}/${itemUuid}`,
    );
  });
});

// Each run below imports index.ts afresh; see runMockedStack.
describe("itemVault", () => {
  it("puts the item in the configured vault", async () => {
    vi.resetModules();
    const run = await runDev({ itemVault: "Disposable Vaults" });
    expect(run.resource(types.item, "obsidian-sync-access-key").vault).toBe(
      vaultUuid("Disposable Vaults"),
    );
    expect(await outputValue(run.program.accessKeyItemRef)).toBe(
      `op://${vaultUuid("Disposable Vaults")}/${itemUuid}`,
    );
  });
});

// Each run below imports index.ts afresh; see runMockedStack.
describe("namePrefix", () => {
  it.each(["a", "obsidian-sync-disposable", "0-vault", "a".repeat(37)])(
    "accepts %s and names the bucket, user and item with it",
    async (namePrefix) => {
      vi.resetModules();
      const run = await runDev({ namePrefix });
      expect(run.resource(types.bucket, "obsidian-sync").bucket).toBe(
        `${namePrefix}-${accountId}-us-east-2-an`,
      );
      expect(run.resource(types.user, "obsidian-sync")).toMatchObject({
        name: namePrefix,
        path: `/${namePrefix}/`,
      });
      expect(run.resource(types.item, "obsidian-sync-access-key").title).toBe(
        `${namePrefix} S3 access key`,
      );
    },
  );

  it.each([
    ["uppercase", "Obsidian-sync"],
    ["too long", "a".repeat(38)],
    ["a leading hyphen", "-obsidian-sync"],
    ["an underscore", "obsidian_sync"],
  ])("rejects %s at load time", async (_, namePrefix) => {
    vi.resetModules();
    await expect(runDev({ namePrefix })).rejects.toThrow(/namePrefix .* is invalid: use/);
  });

  it.each(["xn--", "sthree-", "amzn-s3-demo-"])(
    "rejects the S3-reserved prefix %s at load time",
    async (reserved) => {
      vi.resetModules();
      await expect(runDev({ namePrefix: `${reserved}vault` })).rejects.toThrow(
        `S3 reserves bucket names starting with "${reserved}"`,
      );
    },
  );
});
