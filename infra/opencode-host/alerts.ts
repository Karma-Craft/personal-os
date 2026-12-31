// Where alerts go: one SNS topic, its one email subscription, and the one
// access policy that says which AWS services may publish to it.
import * as AWS from "@pulumi/aws";
import * as Pulumi from "@pulumi/pulumi";
import { setting } from "./settings";

export interface AlertPublisher {
  /** Names the policy statement: letters and digits, not used by another. */
  sid: string;
  /** The AWS service that publishes, such as `budgets.amazonaws.com`. */
  service: string;
  /** Narrows the grant to this account's resources. Give one if the service supports it. */
  condition?: Record<string, Record<string, Pulumi.Input<string>>>;
}

// Unencrypted: CloudWatch can't publish through the AWS-managed SNS key.
export const alertTopic = new AWS.sns.Topic("opencode-host-alerts");

new AWS.sns.TopicSubscription("opencode-host-alerts", {
  topic: alertTopic.arn,
  protocol: "email",
  endpoint: setting("alert email"),
});

const publishers: AlertPublisher[] = [];
let policyCreated = false;

/**
 * Lets an AWS service publish to the alert topic. Call it from the module that
 * publishes, when the module loads. A topic has a single policy document, so
 * this collects the grants and `createAlertTopicPolicy` writes them.
 */
export function allowAlertPublisher(publisher: AlertPublisher) {
  if (policyCreated) {
    throw new Error(`alert publisher ${publisher.sid} was added after the topic policy`);
  }
  if (publishers.some(({ sid }) => sid === publisher.sid)) {
    throw new Error(`alert publisher ${publisher.sid} was already added; pick another sid`);
  }
  publishers.push(publisher);
}

/**
 * index.ts calls this once, after it has imported every module. Returns the
 * policy, for a resource that can't be created before AWS may publish.
 */
export function createAlertTopicPolicy() {
  policyCreated = true;
  return new AWS.sns.TopicPolicy("opencode-host-alerts", {
    arn: alertTopic.arn,
    policy: Pulumi.jsonStringify({
      Version: "2012-10-17",
      Statement: publishers.map(({ sid, service, condition }) => ({
        Sid: sid,
        Effect: "Allow",
        Principal: { Service: service },
        Action: "sns:Publish",
        Resource: alertTopic.arn,
        Condition: condition,
      })),
    }),
  });
}

const accountId = AWS.getCallerIdentityOutput().accountId;
const region = AWS.getRegionOutput().region;

// Every alarm in this account and Region, including other modules' alarms.
allowAlertPublisher({
  sid: "CloudWatchAlarms",
  service: "cloudwatch.amazonaws.com",
  condition: {
    StringEquals: { "aws:SourceAccount": accountId },
    ArnLike: {
      "aws:SourceArn": Pulumi.interpolate`arn:aws:cloudwatch:${region}:${accountId}:alarm:*`,
    },
  },
});
