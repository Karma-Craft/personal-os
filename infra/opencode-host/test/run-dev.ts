// Runs the whole program with the committed `dev` config against Pulumi mocks.
// Every value here is invented. Shared by each concern's test file.
import type * as Index from "../index";
import * as Path from "node:path";
import { vi } from "vitest";
import { type MockedStack, runMockedStack } from "./pulumi-mocks";

export const accountId = "123456789012";

// The Owner's settings item, by vault and title: any other lookup finds nothing.
const settingsItem: Record<string, object[]> = {
  "uuid of Cloud Services/opencode-host settings": [
    {
      label: "settings",
      fields: [
        { label: "ssh public key", value: "invented public key" },
        { label: "alert email", value: "invented alert address" },
      ],
    },
  ],
};

/** What 1Password and Tailscale hold. A test can pass its own to break something. */
const outside = {
  oauthClient: {
    username: "invented OAuth client ID",
    password: "invented OAuth client secret",
  },
  // One of the Owner's devices, and the host.
  devices: [
    { nodeId: "node ID of a laptop", tags: [] as string[] },
    { nodeId: "node ID of the host", tags: ["tag:opencode-host"] },
  ],
};

export type DevStack = MockedStack<typeof Index>;

/** Runs `dev`, with any `overrides` to its committed config. */
export function runDev(
  overrides?: Record<string, string>,
  changed?: Partial<typeof outside>,
): Promise<DevStack> {
  // index.ts registers resources on import, so import it after the mocks.
  return runDevModule(() => import("../index"), overrides, changed);
}

/**
 * Like `runDev`, for a program that must fail once it reads a value. Returns
 * its errors. They reach Pulumi, which stops, as unhandled rejections.
 */
export async function runDevErrors(...args: Parameters<typeof runDev>): Promise<string> {
  const errors: unknown[] = [];
  const vitestListeners = process.listeners("unhandledRejection");
  process.removeAllListeners("unhandledRejection");
  process.on("unhandledRejection", (error) => errors.push(error));
  try {
    await runDev(...args);
    // Node reports a rejection only after the current task.
    await new Promise((resolve) => setImmediate(resolve));
  } finally {
    process.removeAllListeners("unhandledRejection");
    for (const listener of vitestListeners) process.on("unhandledRejection", listener);
  }
  return errors.join("\n");
}

/** Like `runDev`, but loads only what `load` imports. */
export function runDevModule<T>(
  load: () => Promise<T>,
  overrides?: Record<string, string>,
  changed?: Partial<typeof outside>,
): Promise<MockedStack<T>> {
  const { oauthClient, devices } = { ...outside, ...changed };
  // The Owner's other items that the program reads or must never copy.
  const signInItems: Record<string, object> = {
    "uuid of Cloud Services/opencode-host Tailscale OAuth client": oauthClient,
    "uuid of Cloud Services/pulumi-passphrase-opencode-host": {
      password: "invented Pulumi passphrase",
    },
  };
  // A module registers its resources only when it first loads.
  vi.resetModules();
  return runMockedStack(
    {
      projectDir: Path.join(__dirname, ".."),
      stack: "dev",
      // Structured in Pulumi.yaml, which the helper can't read; project.test.ts
      // checks the real value.
      config: {
        "aws:allowedAccountIds": JSON.stringify([accountId]),
        threatListId: "rslvr-fdl-invented",
        ...overrides,
      },
      state: {
        "aws:iam/role:Role": ({ name }) => ({ state: { arn: `arn of ${name}` } }),
        "aws:iam/instanceProfile:InstanceProfile": () => ({
          state: { name: "instance-profile-mock" },
        }),
        "aws:ec2/keyPair:KeyPair": () => ({ state: { keyName: "key-mock" } }),
        // 192.0.2.0/24 is reserved for documentation.
        "aws:ec2/instance:Instance": () => ({ state: { publicIp: "192.0.2.1" } }),
        "aws:cloudwatch/eventRule:EventRule": ({ name }) => ({
          state: { arn: `arn of ${name}`, name: `name of ${name}` },
        }),
        "aws:s3/bucket:Bucket": ({ name }) => ({ state: { arn: `arn of ${name}` } }),
        "aws:sns/topic:Topic": ({ name }) => ({ state: { arn: `arn of ${name}` } }),
        // Differs from the topic's own ARN, to show which of the two was used.
        "aws:sns/topicPolicy:TopicPolicy": ({ inputs }) => ({
          state: { arn: `${inputs.arn}, from its policy` },
        }),
        "aws:cloudwatch/metricAlarm:MetricAlarm": ({ name }) => ({
          state: { arn: `arn of ${name}` },
        }),
        "tailscale:index/tailnetKey:TailnetKey": () => ({ state: { key: "invented auth key" } }),
        "random:index/randomPassword:RandomPassword": () => ({
          state: { result: "invented OpenCode password" },
        }),
      },
      calls: {
        "aws:index/getCallerIdentity:getCallerIdentity": () => ({ accountId }),
        "aws:index/getRegion:getRegion": (_, config) => ({ region: config["aws:region"] }),
        "onepassword:index/getVault:getVault": ({ name }) => ({ name, uuid: `uuid of ${name}` }),
        "onepassword:index/getItem:getItem": ({ vault, title }) => ({
          sections: settingsItem[`${vault}/${title}`],
          ...signInItems[`${vault}/${title}`],
        }),
        "tailscale:index/getDevices:getDevices": ({ filters }, _, provider) => {
          // Without the OAuth client, Tailscale refuses to answer.
          if (!provider) throw new Error("getDevices without the signed-in provider");
          const [{ name, values }] = filters;
          return {
            devices: devices.filter(
              ({ tags }) => name === "tags" && tags.some((tag) => values.includes(tag)),
            ),
          };
        },
      },
    },
    load,
  );
}
