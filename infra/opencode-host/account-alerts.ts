// One email for each emergency session and each sensitive change to the AWS
// account. EventBridge finds them among the calls CloudTrail reports, which it
// does only while the trail in audit-trail.ts is logging.
import { emailOnEvent } from "./email-on-event";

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
      "if this wasn't you, disable the identity above, then restore the trail: turn logging on in the CloudTrail console, or run pulumi refresh and pulumi up if it was changed or deleted.",
  },
};

// Only fields whose characters AWS limits: no free text, such as a session's reason.
const paths = {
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

for (const [key, { service, calls, effect, first }] of Object.entries(accountAlerts)) {
  emailOnEvent({
    name: `opencode-host-${key}`,
    pattern: {
      source: [`aws.${service}`],
      "detail-type": ["AWS API Call via CloudTrail"],
      detail: { eventSource: [`${service}.amazonaws.com`], eventName: calls },
    },
    paths,
    lines: [
      `What: <call> was called. It ${effect}`,
      "When: <time>",
      "By: <identity-type> <identity> <aws-service>, from <address>",
      "Error, empty if the call worked: <error>",
      `First: ${first}`,
      "More: look up event ID <event-id> in the CloudTrail event history.",
    ],
    // Plain `ENABLED` leaves out CloudTrail's management events.
    state: "ENABLED_WITH_ALL_CLOUDTRAIL_MANAGEMENT_EVENTS",
  });
}
