import { beforeAll, describe, expect, it } from "vitest";
import type * as Alerts from "./alerts";
import { type Inputs, secretInput } from "./test/pulumi-mocks";
import { accountId, type DevStack, runDev, runDevModule } from "./test/run-dev";

const topicArn = "arn of opencode-host-alerts";

// The conditions AWS recommends for alarm notifications:
// https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/US_SetupSNS.html
const alarmsMayPublish = {
  Sid: "CloudWatchAlarms",
  Effect: "Allow",
  Principal: { Service: "cloudwatch.amazonaws.com" },
  Action: "sns:Publish",
  Resource: topicArn,
  Condition: {
    StringEquals: { "aws:SourceAccount": accountId },
    ArnLike: { "aws:SourceArn": `arn:aws:cloudwatch:us-east-2:${accountId}:alarm:*` },
  },
};

const statementsOf = (stack: { resource(type: string, name: string): Inputs }): Inputs[] => {
  const { arn, policy } = stack.resource("aws:sns/topicPolicy:TopicPolicy", "opencode-host-alerts");
  expect(arn).toBe(topicArn);
  return JSON.parse(policy).Statement;
};

describe("the dev stack", () => {
  let stack: DevStack;

  beforeAll(async () => {
    stack = await runDev();
  });

  it("has one topic with one email subscription", () => {
    expect(stack.resourcesOfType("aws:sns/topic:Topic")).toHaveLength(1);
    const subscriptions = stack.resourcesOfType("aws:sns/topicSubscription:TopicSubscription");
    expect(subscriptions).toHaveLength(1);
    expect(subscriptions[0].inputs).toMatchObject({ protocol: "email", topic: topicArn });
  });

  it("sends to the address in 1Password, hidden in Pulumi's output", () => {
    const { endpoint } = stack.resource(
      "aws:sns/topicSubscription:TopicSubscription",
      "opencode-host-alerts",
    );
    expect(secretInput(endpoint)).toEqual({ secret: true, value: "invented alert address" });
  });

  it("leaves the topic unencrypted, so CloudWatch can publish to it", () => {
    // https://repost.aws/knowledge-center/cloudwatch-configure-alarm-sns
    const topic = stack.resource("aws:sns/topic:Topic", "opencode-host-alerts");
    expect(topic).not.toHaveProperty("kmsMasterKeyId");
  });

  it("lets only named AWS services publish, each to this topic", () => {
    const statements = statementsOf(stack);
    expect(statements).toContainEqual(alarmsMayPublish);
    for (const statement of statements) {
      expect(statement).toMatchObject({
        Effect: "Allow",
        Action: "sns:Publish",
        Resource: topicArn,
        Principal: { Service: expect.stringMatching(/^[a-z]+\.amazonaws\.com$/) },
      });
      expect(Object.keys(statement.Principal)).toEqual(["Service"]);
    }
  });
});

// Runs only the alerts module, plus what `use` does with it.
const runAlerts = (use: (alerts: typeof Alerts) => void) =>
  runDevModule(async () => use(await import("./alerts")));

describe("the alert publishers", () => {
  it("are only this account's CloudWatch alarms until a module adds one", async () => {
    const stack = await runAlerts((alerts) => alerts.createAlertTopicPolicy());
    expect(statementsOf(stack)).toEqual([alarmsMayPublish]);
  });

  it("gain the one a module allows", async () => {
    const stack = await runAlerts((alerts) => {
      alerts.allowAlertPublisher({ sid: "Invented", service: "invented.amazonaws.com" });
      alerts.createAlertTopicPolicy();
    });
    expect(statementsOf(stack)).toEqual([
      alarmsMayPublish,
      {
        Sid: "Invented",
        Effect: "Allow",
        Principal: { Service: "invented.amazonaws.com" },
        Action: "sns:Publish",
        Resource: topicArn,
      },
    ]);
  });

  it("can't share a statement name", async () => {
    await runAlerts((alerts) => {
      expect(() =>
        alerts.allowAlertPublisher({ sid: "CloudWatchAlarms", service: "invented.amazonaws.com" }),
      ).toThrow(/CloudWatchAlarms.*already/);
    });
  });

  it("can't be added once the policy exists, so none is silently left out", async () => {
    await runAlerts((alerts) => {
      alerts.createAlertTopicPolicy();
      expect(() =>
        alerts.allowAlertPublisher({ sid: "Late", service: "invented.amazonaws.com" }),
      ).toThrow(/Late.*after/);
    });
  });
});
