// Runs the whole program with the committed `dev` config against Pulumi mocks.
// Every value here is invented. Shared by each concern's test file.
import type * as Index from "../index";
import * as Path from "node:path";
import { type MockedStack, runMockedStack } from "./pulumi-mocks";

export const accountId = "123456789012";

export type DevStack = MockedStack<typeof Index>;

export function runDev(): Promise<DevStack> {
  return runMockedStack(
    {
      projectDir: Path.join(__dirname, ".."),
      stack: "dev",
      // Structured in Pulumi.yaml, which the helper can't read; project.test.ts
      // checks the real value.
      config: { "aws:allowedAccountIds": JSON.stringify([accountId]) },
      // One ID per type, because most resources share the name `opencode-host`.
      state: {
        "aws:ec2/vpc:Vpc": () => ({ id: "vpc-mock" }),
        "aws:ec2/subnet:Subnet": () => ({ id: "subnet-mock" }),
        "aws:ec2/internetGateway:InternetGateway": () => ({ id: "igw-mock" }),
        "aws:ec2/routeTable:RouteTable": () => ({ id: "rtb-mock" }),
        "aws:ec2/securityGroup:SecurityGroup": () => ({ id: "sg-mock" }),
        "aws:iam/role:Role": ({ name }) =>
          name === "opencode-host" ? { id: "instance-role-mock" } : {},
      },
    },
    // index.ts registers resources on import, so import it after the mocks.
    () => import("../index"),
  );
}
