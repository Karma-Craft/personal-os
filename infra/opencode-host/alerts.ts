// Where alerts go: one SNS topic, its one email subscription, and the one
// access policy that says which AWS services may publish to it.
import * as AWS from "@pulumi/aws";
import * as Pulumi from "@pulumi/pulumi";
import { setting } from "./settings";

// Unencrypted: CloudWatch can't publish through the AWS-managed SNS key.
export const alertTopic = new AWS.sns.Topic("opencode-host-alerts");

new AWS.sns.TopicSubscription("opencode-host-alerts", {
  topic: alertTopic.arn,
  protocol: "email",
  endpoint: setting("alert email"),
});

const accountId = AWS.getCallerIdentityOutput().accountId;
const region = AWS.getRegionOutput().region;

const mayPublish = (sid: string, service: string, sourceArn: Pulumi.Input<string>) => ({
  Sid: sid,
  Effect: "Allow",
  Principal: { Service: service },
  Action: "sns:Publish",
  Resource: alertTopic.arn,
  Condition: {
    StringEquals: { "aws:SourceAccount": accountId },
    ArnLike: { "aws:SourceArn": sourceArn },
  },
});

// EventBridge rules aren't here: each has its own role, from email-on-event.ts.
export const alertTopicPolicy = new AWS.sns.TopicPolicy("opencode-host-alerts", {
  arn: alertTopic.arn,
  policy: Pulumi.jsonStringify({
    Version: "2012-10-17",
    Statement: [
      mayPublish(
        "CloudWatchAlarms",
        "cloudwatch.amazonaws.com",
        Pulumi.interpolate`arn:aws:cloudwatch:${region}:${accountId}:alarm:*`,
      ),
      mayPublish(
        "Budgets",
        "budgets.amazonaws.com",
        Pulumi.interpolate`arn:aws:budgets::${accountId}:*`,
      ),
    ],
  }),
});
