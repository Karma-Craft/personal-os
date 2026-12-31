// A weekly email that shows alerts still work: a schedule sets an alarm that
// never fires by itself to its alarm state.
import * as AWS from "@pulumi/aws";
import * as Pulumi from "@pulumi/pulumi";
import { alertTopic } from "./alerts";
import { instance } from "./host";

const name = "opencode-host-alert-test";
const accountId = AWS.getCallerIdentityOutput().accountId;
const region = AWS.getRegionOutput().region;

const alarm = new AWS.cloudwatch.MetricAlarm(name, {
  name,
  alarmDescription:
    "This is the weekly test of the alert emails, and nothing is wrong. First: nothing to do. If a week passes without this email, check the email subscription and the schedule.",
  namespace: "AWS/EC2",
  metricName: "StatusCheckFailed",
  dimensions: { InstanceId: instance.id },
  statistic: "Maximum",
  // The metric is only ever 0 or 1.
  comparisonOperator: "GreaterThanThreshold",
  threshold: 1,
  period: 60,
  evaluationPeriods: 1,
  // It must get back to OK, or the next test changes nothing and sends nothing.
  treatMissingData: "notBreaching",
  alarmActions: [alertTopic.arn],
});

const role = new AWS.iam.Role(name, {
  assumeRolePolicy: Pulumi.jsonStringify({
    Version: "2012-10-17",
    Statement: [
      {
        Effect: "Allow",
        Principal: { Service: "scheduler.amazonaws.com" },
        Action: "sts:AssumeRole",
        Condition: {
          StringEquals: {
            "aws:SourceAccount": accountId,
            // AWS scopes this to a schedule group, not one schedule.
            "aws:SourceArn": Pulumi.interpolate`arn:aws:scheduler:${region}:${accountId}:schedule-group/default`,
          },
        },
      },
    ],
  }),
});

const rolePolicy = new AWS.iam.RolePolicy(name, {
  role: role.id,
  policy: Pulumi.jsonStringify({
    Version: "2012-10-17",
    Statement: [{ Effect: "Allow", Action: "cloudwatch:SetAlarmState", Resource: alarm.arn }],
  }),
});

new AWS.scheduler.Schedule(
  name,
  {
    description: "Weekly test of the alert emails",
    // Mondays at 15:00 UTC.
    scheduleExpression: "cron(0 15 ? * MON *)",
    flexibleTimeWindow: { mode: "OFF" },
    target: {
      arn: "arn:aws:scheduler:::aws-sdk:cloudwatch:setAlarmState",
      roleArn: role.arn,
      input: Pulumi.jsonStringify({
        AlarmName: alarm.name,
        StateValue: "ALARM",
        StateReason: "Weekly test of the alert emails",
      }),
    },
  },
  { dependsOn: [rolePolicy] },
);
