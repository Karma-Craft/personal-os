import { beforeAll, describe, expect, it } from "vitest";
import type { Inputs } from "./test/pulumi-mocks";
import { accountId, type DevStack, runDev } from "./test/run-dev";

const name = "opencode-host-alert-test";

let stack: DevStack;
let alarm: Inputs;
let schedule: Inputs;

beforeAll(async () => {
  stack = await runDev();
  alarm = stack.resource("aws:cloudwatch/metricAlarm:MetricAlarm", name);
  schedule = stack.resource("aws:scheduler/schedule:Schedule", name);
});

describe("test alarm", () => {
  it("can't fire by itself", () => {
    // StatusCheckFailed is only ever 0 or 1.
    expect(alarm).toMatchObject({
      namespace: "AWS/EC2",
      metricName: "StatusCheckFailed",
      comparisonOperator: "GreaterThanThreshold",
      threshold: 1,
    });
  });

  it("returns to OK even without data, so next week's test emails again", () => {
    expect(alarm.treatMissingData).toBe("notBreaching");
  });

  it("sends one email: on start only", () => {
    expect(alarm.alarmActions).toEqual(["arn of opencode-host-alerts"]);
    expect(alarm).not.toHaveProperty("okActions");
    expect(alarm).not.toHaveProperty("insufficientDataActions");
  });

  it("says that nothing is wrong, then what to do", () => {
    expect(alarm.alarmDescription).toMatch(/nothing is wrong[^]*\. First: [^]+\.$/i);
  });
});

describe("schedule", () => {
  it("runs once a week", () => {
    expect(schedule.scheduleExpression).toBe("cron(0 15 ? * MON *)");
    expect(schedule.flexibleTimeWindow).toEqual({ mode: "OFF" });
    expect(schedule.state).toBeUndefined();
  });

  it("sets the test alarm to its alarm state", () => {
    // The universal target format:
    // https://docs.aws.amazon.com/scheduler/latest/UserGuide/managing-targets-universal.html
    expect(schedule.target.arn).toBe("arn:aws:scheduler:::aws-sdk:cloudwatch:setAlarmState");
    expect(schedule.target.roleArn).toBe(`arn of ${name}`);
    expect(JSON.parse(schedule.target.input)).toEqual({
      AlarmName: alarm.name,
      StateValue: "ALARM",
      StateReason: expect.any(String),
    });
    expect(alarm.name).toBe(name);
  });
});

describe("schedule role", () => {
  it("can be assumed only by this account's schedules", () => {
    const role = stack.resource("aws:iam/role:Role", name);
    // https://docs.aws.amazon.com/scheduler/latest/UserGuide/cross-service-confused-deputy-prevention.html
    expect(JSON.parse(role.assumeRolePolicy).Statement).toEqual([
      {
        Effect: "Allow",
        Principal: { Service: "scheduler.amazonaws.com" },
        Action: "sts:AssumeRole",
        Condition: {
          StringEquals: {
            "aws:SourceAccount": accountId,
            "aws:SourceArn": `arn:aws:scheduler:us-east-2:${accountId}:schedule-group/default`,
          },
        },
      },
    ]);
    expect(role).not.toHaveProperty("inlinePolicies");
    expect(role).not.toHaveProperty("managedPolicyArns");
  });

  it("can only set that one alarm's state", () => {
    const policies = stack
      .resourcesOfType("aws:iam/rolePolicy:RolePolicy")
      .filter(({ inputs }) => inputs.role === `aws:iam/role:Role::${name}`);
    expect(policies).toHaveLength(1);
    expect(JSON.parse(policies[0].inputs.policy).Statement).toEqual([
      { Effect: "Allow", Action: "cloudwatch:SetAlarmState", Resource: `arn of ${name}` },
    ]);
  });
});
