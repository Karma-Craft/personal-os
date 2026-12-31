// Emails the Owner when an AWS event happens. For a problem that starts and
// ends, use a CloudWatch alarm instead: this sends one email for each event.
import * as AWS from "@pulumi/aws";
import * as Pulumi from "@pulumi/pulumi";
import { alertTopic } from "./alerts";

export interface EventEmail {
  /** Names the rule, its role and its target, such as `opencode-host-trail-changed`. */
  name: string;
  description?: string;
  /** The events to email about, as an EventBridge event pattern. */
  pattern: object;
  /**
   * Values for `lines`, each the JSON path of a field in the event. AWS doesn't
   * escape them, so a quote in free text would break the email and stop it.
   */
  paths: Record<string, string>;
  /** The email's text. `<cause>` becomes the value of `paths.cause`, or nothing without one. */
  lines: string[];
  /** EventBridge's default leaves out CloudTrail's management events. */
  state?: AWS.cloudwatch.EventRuleArgs["state"];
}

export function emailOnEvent({ name, description, pattern, paths, lines, state }: EventEmail) {
  const rule = new AWS.cloudwatch.EventRule(name, {
    description,
    eventPattern: JSON.stringify(pattern),
    state,
  });

  // A role instead of a statement in the topic's policy: AWS documents how to
  // limit a role to one rule, but not a topic policy.
  const role = new AWS.iam.Role(name, {
    assumeRolePolicy: Pulumi.jsonStringify({
      Version: "2012-10-17",
      Statement: [
        {
          Effect: "Allow",
          Principal: { Service: "events.amazonaws.com" },
          Action: "sts:AssumeRole",
          Condition: {
            StringEquals: { "aws:SourceAccount": AWS.getCallerIdentityOutput().accountId },
            ArnEquals: { "aws:SourceArn": rule.arn },
          },
        },
      ],
    }),
  });

  const mayPublish = new AWS.iam.RolePolicy(name, {
    role: role.id,
    policy: Pulumi.jsonStringify({
      Version: "2012-10-17",
      Statement: [{ Effect: "Allow", Action: "sns:Publish", Resource: alertTopic.arn }],
    }),
  });

  new AWS.cloudwatch.EventTarget(
    name,
    {
      rule: rule.name,
      arn: alertTopic.arn,
      roleArn: role.arn,
      inputTransformer: {
        inputPaths: paths,
        // EventBridge wants each line of a text in its own quotes.
        inputTemplate: lines.map((line) => JSON.stringify(line)).join("\n"),
      },
    },
    { dependsOn: [mayPublish] },
  );
}
