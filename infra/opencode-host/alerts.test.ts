import { beforeAll, describe, expect, it } from "vitest";
import { secretInput } from "./test/pulumi-mocks";
import { accountId, type DevStack, runDev } from "./test/run-dev";

const topicArn = "arn of opencode-host-alerts";

describe("alerts", () => {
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

  it("lets only this account's CloudWatch alarms and budgets publish", () => {
    const mayPublish = (sid: string, service: string, sourceArn: string) => ({
      Sid: sid,
      Effect: "Allow",
      Principal: { Service: service },
      Action: "sns:Publish",
      Resource: topicArn,
      Condition: {
        StringEquals: { "aws:SourceAccount": accountId },
        ArnLike: { "aws:SourceArn": sourceArn },
      },
    });
    const { arn, policy } = stack.resource(
      "aws:sns/topicPolicy:TopicPolicy",
      "opencode-host-alerts",
    );
    expect(arn).toBe(topicArn);
    expect(JSON.parse(policy).Statement).toEqual([
      // https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/US_SetupSNS.html
      mayPublish(
        "CloudWatchAlarms",
        "cloudwatch.amazonaws.com",
        `arn:aws:cloudwatch:us-east-2:${accountId}:alarm:*`,
      ),
      // https://docs.aws.amazon.com/cost-management/latest/userguide/budgets-sns-policy.html
      mayPublish("Budgets", "budgets.amazonaws.com", `arn:aws:budgets::${accountId}:*`),
    ]);
  });
});
