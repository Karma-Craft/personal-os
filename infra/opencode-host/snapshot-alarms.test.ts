import { beforeAll, describe, expect, it } from "vitest";
import type { Inputs } from "./test/pulumi-mocks";
import { type DevStack, runDev } from "./test/run-dev";

const topicArn = "arn of opencode-host-alerts";

let stack: DevStack;
let alarm: Inputs;

beforeAll(async () => {
  stack = await runDev();
  alarm = stack.resource(
    "aws:cloudwatch/metricAlarm:MetricAlarm",
    "opencode-host-snapshot-missing",
  );
});

const patternOf = (rule: string): Inputs =>
  JSON.parse(stack.resource("aws:cloudwatch/eventRule:EventRule", rule).eventPattern);

/** EventBridge's matching, for patterns that only list exact values. */
const matches = (pattern: Inputs, event: Inputs): boolean =>
  Object.entries(pattern).every(([key, wanted]) =>
    Array.isArray(wanted)
      ? wanted.includes(event[key])
      : event[key] !== undefined && matches(wanted, event[key]),
  );

// Cut down from AWS's examples:
// https://docs.aws.amazon.com/ebs/latest/userguide/ebs-cloud-watch-events.html
const snapshotEvent = (detailType: string, event: string, result: string) => ({
  source: "aws.ec2",
  "detail-type": detailType,
  detail: { event, result },
});
const single = "EBS Snapshot Notification";
const multi = "EBS Multi-Volume Snapshots Completion Status";

// https://docs.aws.amazon.com/ebs/latest/userguide/monitor-cloudwatch-events.html
const policyError = {
  source: "aws.dlm",
  "detail-type": "DLM Policy State Change",
  detail: {
    state: "ERROR",
    cause: "Role provided does not have sufficient permissions",
    policy_id: "arn:aws:dlm:us-east-1:123456789012:policy/policy-0123456789abcdef",
  },
};

describe("completed snapshots", () => {
  it.each([
    [true, single, "createSnapshot", "succeeded"],
    [true, multi, "createSnapshots", "succeeded"],
    [false, single, "createSnapshot", "failed"],
    [false, multi, "createSnapshots", "failed"],
    // Copying or sharing an old snapshot is not a new backup.
    [false, single, "copySnapshot", "succeeded"],
    [false, single, "shareSnapshot", "succeeded"],
  ])("count is %s for %s, %s %s", (counts, detailType, event, result) => {
    const pattern = patternOf("opencode-host-snapshot-completed");
    expect(matches(pattern, snapshotEvent(detailType, event, result))).toBe(counts);
  });

  it("are only counted, never emailed", () => {
    const targets = stack.resourcesOfType("aws:cloudwatch/eventTarget:EventTarget");
    expect(targets.map(({ inputs }) => inputs.rule)).not.toContain(
      "name of opencode-host-snapshot-completed",
    );
  });
});

describe("missing snapshot alarm", () => {
  it("watches how many completed snapshots the rule matched", () => {
    // https://docs.aws.amazon.com/eventbridge/latest/userguide/eb-monitoring.html
    expect(alarm).toMatchObject({
      namespace: "AWS/Events",
      metricName: "MatchedEvents",
      statistic: "Sum",
    });
    expect(alarm.dimensions).toEqual({ RuleName: "name of opencode-host-snapshot-completed" });
  });

  it("fires after 36 hours without one, and counts no data as none", () => {
    expect(alarm).toMatchObject({
      comparisonOperator: "LessThanThreshold",
      threshold: 1,
      period: 3600,
      evaluationPeriods: 36,
      datapointsToAlarm: 36,
      treatMissingData: "breaching",
    });
  });

  it("looks back exactly 36 hours, not at an older snapshot", () => {
    // Only a wall clock window ignores data from before the 36 periods:
    // https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/alarms-and-missing-data.html
    expect(alarm.evaluationWindow).toEqual({ wallClockWindow: { timezone: "UTC" } });
  });

  it("emails when it starts and when it ends", () => {
    expect(alarm.alarmActions).toEqual([topicArn]);
    expect(alarm.okActions).toEqual([topicArn]);
  });

  it("says what is wrong, then what to do first", () => {
    expect(alarm.name).toBe("opencode-host-snapshot-missing");
    expect(alarm.alarmDescription).toMatch(/36 hours[^]*\. First: [^]+\.$/);
  });
});

describe("snapshot policy error", () => {
  const ruleName = "opencode-host-snapshot-policy-error";

  it("matches only a policy that enters its error state", () => {
    expect(matches(patternOf(ruleName), policyError)).toBe(true);
    const enabled = { ...policyError, detail: { ...policyError.detail, state: "ENABLED" } };
    expect(matches(patternOf(ruleName), enabled)).toBe(false);
  });

  it("emails the cause, then what to do first", () => {
    const target = stack.resource("aws:cloudwatch/eventTarget:EventTarget", ruleName);
    expect(target).toMatchObject({ rule: `name of ${ruleName}`, arn: topicArn });

    const { inputPaths, inputTemplate } = target.inputTransformer;
    expect(inputPaths).toEqual({ cause: "$.detail.cause" });
    // EventBridge accepts a text only as a quoted JSON string.
    const email = JSON.parse(inputTemplate).replace("<cause>", policyError.detail.cause);
    expect(email).toMatch(
      /snapshot policy[^]*Role provided does not have sufficient permissions[^]*\. First: [^]+\.$/,
    );
    expect(email).not.toMatch(/[<>]/);
  });

  it("is the only rule that may publish, by its own ARN", () => {
    const { policy } = stack.resource("aws:sns/topicPolicy:TopicPolicy", "opencode-host-alerts");
    // A rule target's `aws:SourceArn` is the rule's ARN, which holds the account:
    // https://docs.aws.amazon.com/eventbridge/latest/userguide/cross-service-confused-deputy-prevention.html
    expect(JSON.parse(policy).Statement).toContainEqual({
      Sid: "SnapshotPolicyErrors",
      Effect: "Allow",
      Principal: { Service: "events.amazonaws.com" },
      Action: "sns:Publish",
      Resource: topicArn,
      Condition: { ArnEquals: { "aws:SourceArn": `arn of ${ruleName}` } },
    });
    expect(policy).not.toContain("opencode-host-snapshot-completed");
  });
});
