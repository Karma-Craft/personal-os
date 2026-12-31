import { beforeAll, describe, expect, it } from "vitest";
import type { Inputs } from "./test/pulumi-mocks";
import { accountId, type DevStack, runDev } from "./test/run-dev";

let stack: DevStack;
let policy: Inputs;

beforeAll(async () => {
  stack = await runDev();
  policy = stack.resource("aws:dlm/lifecyclePolicy:LifecyclePolicy", "opencode-host");
});

describe("snapshot policy", () => {
  it("is on and takes one snapshot a day, kept for 7 days", () => {
    expect(policy.state).toBe("ENABLED");
    expect(policy.policyDetails.schedules).toHaveLength(1);
    expect(policy.policyDetails.schedules[0]).toMatchObject({
      createRule: { interval: 24, intervalUnit: "HOURS" },
      retainRule: { interval: 7, intervalUnit: "DAYS" },
    });
  });

  it("uses only the characters DLM accepts in names", () => {
    // Otherwise only `up` would fail:
    // https://docs.aws.amazon.com/dlm/latest/APIReference/API_Schedule.html
    const accepted = /^[0-9A-Za-z _-]+$/;
    expect(policy.description).toMatch(accepted);
    expect(policy.policyDetails.schedules[0].name).toMatch(accepted);
  });

  it("targets instances, not volumes, and includes the root disk", () => {
    expect(policy.policyDetails.resourceTypes).toEqual(["INSTANCE"]);
    // `parameters` is where a policy can exclude the root disk.
    expect(policy.policyDetails).not.toHaveProperty("parameters");
  });

  it("targets a tag the instance has", () => {
    const targets = Object.entries(policy.policyDetails.targetTags);
    expect(targets).toHaveLength(1);
    const { tags } = stack.resource("aws:ec2/instance:Instance", "opencode-host");
    expect(Object.entries(tags)).toEqual(expect.arrayContaining(targets));
  });
});

describe("snapshot role", () => {
  it("is separate from the instance's", () => {
    expect(policy.executionRoleArn).toBe("arn of opencode-host-snapshots");
    const profile = stack.resource("aws:iam/instanceProfile:InstanceProfile", "opencode-host");
    expect(profile.role).toBe("aws:iam/role:Role::opencode-host");
  });

  it("can be assumed only by this account's snapshot policies", () => {
    const role = stack.resource("aws:iam/role:Role", "opencode-host-snapshots");
    // The confused-deputy conditions AWS recommends:
    // https://docs.aws.amazon.com/ebs/latest/userguide/service-role.html
    expect(JSON.parse(role.assumeRolePolicy).Statement).toEqual([
      {
        Effect: "Allow",
        Principal: { Service: "dlm.amazonaws.com" },
        Action: "sts:AssumeRole",
        Condition: {
          StringEquals: { "aws:SourceAccount": accountId },
          ArnLike: { "aws:SourceArn": `arn:aws:dlm:us-east-2:${accountId}:policy/*` },
        },
      },
    ]);
  });

  it("can only take, tag and delete snapshots", () => {
    const rolePolicy = stack.resource("aws:iam/rolePolicy:RolePolicy", "opencode-host-snapshots");
    expect(rolePolicy.role).toBe("aws:iam/role:Role::opencode-host-snapshots");
    expect(JSON.parse(rolePolicy.policy).Statement).toEqual([
      {
        Sid: "ManageSnapshots",
        Effect: "Allow",
        Action: [
          "ec2:CreateSnapshot",
          "ec2:CreateSnapshots",
          "ec2:DeleteSnapshot",
          "ec2:DescribeInstances",
          "ec2:DescribeSnapshots",
          "ec2:DescribeVolumes",
        ],
        Resource: "*",
      },
      {
        Sid: "TagSnapshots",
        Effect: "Allow",
        Action: "ec2:CreateTags",
        Resource: "arn:aws:ec2:*::snapshot/*",
      },
    ]);
  });
});
