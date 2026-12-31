import { beforeAll, describe, expect, it } from "vitest";
import type { Inputs } from "./test/pulumi-mocks";
import { type DevStack, runDev } from "./test/run-dev";

let stack: DevStack;
let statements: Inputs[];

beforeAll(async () => {
  stack = await runDev();
  const { policy } = stack.resource("aws:iam/rolePolicy:RolePolicy", "opencode-host");
  statements = JSON.parse(policy).Statement;
});

describe("instance role", () => {
  it("can be assumed only by EC2", () => {
    const { assumeRolePolicy } = stack.resource("aws:iam/role:Role", "opencode-host");
    expect(JSON.parse(assumeRolePolicy).Statement).toEqual([
      { Effect: "Allow", Principal: { Service: "ec2.amazonaws.com" }, Action: "sts:AssumeRole" },
    ]);
  });

  it("allows exactly the Session Manager actions and CWAgent metrics", () => {
    // The five actions are AWS's documented minimum for Session Manager
    // without session logging:
    // https://docs.aws.amazon.com/systems-manager/latest/userguide/getting-started-create-iam-instance-profile.html
    expect(statements).toEqual([
      {
        Sid: "SessionManager",
        Effect: "Allow",
        Action: [
          "ssm:UpdateInstanceInformation",
          "ssmmessages:CreateControlChannel",
          "ssmmessages:CreateDataChannel",
          "ssmmessages:OpenControlChannel",
          "ssmmessages:OpenDataChannel",
        ],
        Resource: "*",
      },
      {
        Sid: "CloudWatchAgentMetrics",
        Effect: "Allow",
        Action: "cloudwatch:PutMetricData",
        Resource: "*",
        Condition: { StringEquals: { "cloudwatch:namespace": "CWAgent" } },
      },
    ]);
  });

  it("has that one inline policy and no other", () => {
    const policies = stack
      .resourcesOfType("aws:iam/rolePolicy:RolePolicy")
      .filter(({ inputs }) => inputs.role === "aws:iam/role:Role::opencode-host");
    expect(policies.map(({ name }) => name)).toEqual(["opencode-host"]);

    const role = stack.resource("aws:iam/role:Role", "opencode-host");
    expect(role).not.toHaveProperty("inlinePolicies");
    expect(role).not.toHaveProperty("managedPolicyArns");
    for (const type of [
      "aws:iam/rolePolicyAttachment:RolePolicyAttachment",
      "aws:iam/policyAttachment:PolicyAttachment",
    ]) {
      expect(stack.resourcesOfType(type), type).toEqual([]);
    }
  });

  it("reaches the instance through its own profile", () => {
    const profile = stack.resource("aws:iam/instanceProfile:InstanceProfile", "opencode-host");
    expect(profile.role).toBe("aws:iam/role:Role::opencode-host");
  });
});
