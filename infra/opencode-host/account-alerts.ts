// One email for each emergency session and each sensitive change to the AWS
// account. EventBridge finds them among the calls CloudTrail reports, which it
// does only while the trail in audit-trail.ts is logging.
import * as AWS from "@pulumi/aws";
import * as Pulumi from "@pulumi/pulumi";
import { alertTopic } from "./alerts";

interface AccountAlert {
  /** The AWS service that gets the call, as in `<service>.amazonaws.com`. */
  service: string;
  calls: string[];
  /** Completes "<call> was called. It …". */
  effect: string;
  first: string;
}

const accountAlerts: Record<string, AccountAlert> = {
  "session-opened": {
    service: "ssm",
    calls: ["StartSession", "ResumeSession"],
    effect: "opens or resumes a Session Manager session, which is a terminal on the host.",
    first:
      "if this wasn't you, end the session under Session Manager in the Systems Manager console, then disable the identity above.",
  },
  "snapshot-shared": {
    service: "ec2",
    calls: ["ModifySnapshotAttribute"],
    effect: "changes who may use a disk snapshot, and snapshots hold the host's secrets.",
    first:
      "if this wasn't you, make the snapshot private again in the EC2 console, disable the identity above, then replace every secret on the host.",
  },
  "security-group-changed": {
    service: "ec2",
    calls: [
      "CreateSecurityGroup",
      "DeleteSecurityGroup",
      "AuthorizeSecurityGroupIngress",
      "AuthorizeSecurityGroupEgress",
      "RevokeSecurityGroupIngress",
      "RevokeSecurityGroupEgress",
      "ModifySecurityGroupRules",
    ],
    effect:
      "changes a security group, which decides what can connect to the host. Your own pulumi up can cause this.",
    first:
      "if this wasn't you, check that the host's security group has no inbound rules in the EC2 console, then disable the identity above.",
  },
  "trail-changed": {
    service: "cloudtrail",
    calls: ["StopLogging", "DeleteTrail", "UpdateTrail", "PutEventSelectors"],
    effect:
      "changes the audit trail or turns it off, and without it these emails stop. Your own pulumi up can cause this.",
    first:
      "if this wasn't you, turn logging on again for the trail in the CloudTrail console, then disable the identity above.",
  },
};

// Only fields whose characters AWS limits. It doesn't escape values, so a quote
// in free text, such as a session's reason, would break the email and stop it.
const inputPaths = {
  call: "$.detail.eventName",
  time: "$.detail.eventTime",
  "identity-type": "$.detail.userIdentity.type",
  identity: "$.detail.userIdentity.arn",
  // Instead of an ARN, when an AWS service made the call.
  "aws-service": "$.detail.userIdentity.invokedBy",
  address: "$.detail.sourceIPAddress",
  error: "$.detail.errorCode",
  "event-id": "$.detail.eventID",
};

/** The email's text. A field the event doesn't have is left empty. */
const emailTemplate = ({ effect, first }: AccountAlert) =>
  [
    `What: <call> was called. It ${effect}`,
    "When: <time>",
    "By: <identity-type> <identity> <aws-service>, from <address>",
    "Error, empty if the call worked: <error>",
    `First: ${first}`,
    "More: look up event ID <event-id> in the CloudTrail event history.",
  ]
    // EventBridge wants each line of a text in its own quotes.
    .map((line) => JSON.stringify(line))
    .join("\n");

const rules = Object.entries(accountAlerts).map(([key, alert]) => {
  const name = `opencode-host-${key}`;
  const rule = new AWS.cloudwatch.EventRule(name, {
    eventPattern: JSON.stringify({
      source: [`aws.${alert.service}`],
      "detail-type": ["AWS API Call via CloudTrail"],
      detail: { eventSource: [`${alert.service}.amazonaws.com`], eventName: alert.calls },
    }),
    // Plain `ENABLED` leaves out CloudTrail's management events.
    state: "ENABLED_WITH_ALL_CLOUDTRAIL_MANAGEMENT_EVENTS",
  });
  return { name, alert, rule };
});

// A role instead of `allowAlertPublisher`: AWS documents how to limit a role to
// certain rules, but not a topic policy.
const role = new AWS.iam.Role("opencode-host-account-alerts", {
  assumeRolePolicy: Pulumi.jsonStringify({
    Version: "2012-10-17",
    Statement: [
      {
        Effect: "Allow",
        Principal: { Service: "events.amazonaws.com" },
        Action: "sts:AssumeRole",
        Condition: {
          StringEquals: { "aws:SourceAccount": AWS.getCallerIdentityOutput().accountId },
          ArnEquals: { "aws:SourceArn": rules.map(({ rule }) => rule.arn) },
        },
      },
    ],
  }),
});

const rolePolicy = new AWS.iam.RolePolicy("opencode-host-account-alerts", {
  role: role.id,
  policy: Pulumi.jsonStringify({
    Version: "2012-10-17",
    Statement: [{ Effect: "Allow", Action: "sns:Publish", Resource: alertTopic.arn }],
  }),
});

for (const { name, alert, rule } of rules) {
  new AWS.cloudwatch.EventTarget(
    name,
    {
      rule: rule.name,
      arn: alertTopic.arn,
      roleArn: role.arn,
      inputTransformer: { inputPaths, inputTemplate: emailTemplate(alert) },
    },
    { dependsOn: [rolePolicy] },
  );
}
