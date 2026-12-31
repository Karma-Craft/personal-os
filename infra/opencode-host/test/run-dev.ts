// Runs the whole program with the committed `dev` config against Pulumi mocks.
// Every value here is invented. Shared by each concern's test file.
import type * as Index from "../index";
import * as Path from "node:path";
import { type MockedStack, runMockedStack } from "./pulumi-mocks";

export const accountId = "123456789012";

// The Owner's settings item, by vault and title: any other lookup finds nothing.
const settingsItem: Record<string, object[]> = {
  "uuid of Cloud Services/opencode-host settings": [
    {
      label: "settings",
      fields: [{ label: "ssh public key", value: "invented public key" }],
    },
  ],
};

export type DevStack = MockedStack<typeof Index>;

/** Runs `dev`, with any `overrides` to its committed config. */
export function runDev(overrides?: Record<string, string>): Promise<DevStack> {
  return runMockedStack(
    {
      projectDir: Path.join(__dirname, ".."),
      stack: "dev",
      // Structured in Pulumi.yaml, which the helper can't read; project.test.ts
      // checks the real value.
      config: { "aws:allowedAccountIds": JSON.stringify([accountId]), ...overrides },
      // One ID per type, because most resources share the name `opencode-host`.
      state: {
        "aws:ec2/vpc:Vpc": () => ({ id: "vpc-mock" }),
        "aws:ec2/subnet:Subnet": () => ({ id: "subnet-mock" }),
        "aws:ec2/internetGateway:InternetGateway": () => ({ id: "igw-mock" }),
        "aws:ec2/routeTable:RouteTable": () => ({ id: "rtb-mock" }),
        "aws:ec2/securityGroup:SecurityGroup": () => ({ id: "sg-mock" }),
        "aws:iam/role:Role": ({ name }) => ({
          id: name === "opencode-host" ? "instance-role-mock" : "snapshot-role-mock",
          state: { arn: `arn of ${name}` },
        }),
        "aws:iam/instanceProfile:InstanceProfile": () => ({
          state: { name: "instance-profile-mock" },
        }),
        "aws:ec2/keyPair:KeyPair": () => ({ state: { keyName: "key-mock" } }),
        // 192.0.2.0/24 is reserved for documentation.
        "aws:ec2/instance:Instance": () => ({ id: "i-mock", state: { publicIp: "192.0.2.1" } }),
      },
      calls: {
        "aws:index/getCallerIdentity:getCallerIdentity": () => ({ accountId }),
        "aws:index/getRegion:getRegion": (_, config) => ({ region: config["aws:region"] }),
        "onepassword:index/getVault:getVault": ({ name }) => ({ name, uuid: `uuid of ${name}` }),
        "onepassword:index/getItem:getItem": ({ vault, title }) => ({
          sections: settingsItem[`${vault}/${title}`],
        }),
      },
    },
    // index.ts registers resources on import, so import it after the mocks.
    () => import("../index"),
  );
}
