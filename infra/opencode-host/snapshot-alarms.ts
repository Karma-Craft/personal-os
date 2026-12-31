// Emails about the daily snapshots: none completed for 36 hours, or the policy
// that takes them broke.
import * as AWS from "@pulumi/aws";
import { alertTopic } from "./alerts";
import { emailOnEvent } from "./email-on-event";

// Only counts snapshots, through its `MatchedEvents` metric, so it has no target.
// Any snapshot in this account and Region counts, not only the host's: its disk
// gets a new ID in a restore.
const completed = new AWS.cloudwatch.EventRule("opencode-host-snapshot-completed", {
  description: "Counts completed snapshots, for the missing snapshot alarm",
  eventPattern: JSON.stringify({
    source: ["aws.ec2"],
    // A policy that targets an instance takes multi-volume snapshots, but AWS's
    // DLM page names only the single-volume event. So either one counts.
    "detail-type": ["EBS Snapshot Notification", "EBS Multi-Volume Snapshots Completion Status"],
    detail: { event: ["createSnapshot", "createSnapshots"], result: ["succeeded"] },
  }),
});

new AWS.cloudwatch.MetricAlarm("opencode-host-snapshot-missing", {
  // The emails show the name, so it has no random suffix.
  name: "opencode-host-snapshot-missing",
  alarmDescription:
    "No snapshot has completed for 36 hours, so the host has no recent backup. It also fires once after the first deployment, until the first snapshot. First: open Lifecycle Manager in the EC2 console, check that the snapshot policy is enabled and has no error, and that the instance still has its DailySnapshots tag.",
  namespace: "AWS/Events",
  metricName: "MatchedEvents",
  dimensions: { RuleName: completed.name },
  statistic: "Sum",
  comparisonOperator: "LessThanThreshold",
  threshold: 1,
  period: 3600,
  evaluationPeriods: 36,
  datapointsToAlarm: 36,
  // Without this, CloudWatch looks further back than 36 hours for missing data,
  // finds the last snapshot there and fires late.
  evaluationWindow: { wallClockWindow: { timezone: "UTC" } },
  treatMissingData: "breaching",
  alarmActions: [alertTopic.arn],
  okActions: [alertTopic.arn],
});

emailOnEvent({
  name: "opencode-host-snapshot-policy-error",
  description: "Emails when a snapshot policy enters its error state",
  pattern: {
    source: ["aws.dlm"],
    "detail-type": ["DLM Policy State Change"],
    detail: { state: ["ERROR"] },
  },
  // AWS's own text. The causes it documents hold no quote; one that did would
  // stop this email, and the missing snapshot alarm would be the one to notice.
  paths: { cause: "$.detail.cause" },
  lines: [
    "What: the daily snapshot policy is in its error state, so the host may get no new backups.",
    "Cause: <cause>",
    "First: fix that cause, then open Lifecycle Manager in the EC2 console and check that the policy is enabled.",
  ],
});
