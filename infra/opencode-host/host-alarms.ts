// The host's alarms. Each emails when its problem starts and when it ends.
// MIT-252 owns the CWAgent metric names and dimensions: change them there first.
import * as AWS from "@pulumi/aws";
import { alertTopic } from "./alerts";
import { instance } from "./host";

/** A metric the host sends to the agent's StatsD listener, as a gauge. */
const gauge = (metricName: string) => ({
  namespace: "CWAgent",
  metricName,
  dimensions: { metric_type: "gauge" },
});

const ec2 = (metricName: string) => ({
  namespace: "AWS/EC2",
  metricName,
  dimensions: { InstanceId: instance.id },
});

// Each alarm breaches only when all of its `evaluationPeriods` do, unless
// `datapointsToAlarm` says otherwise. Without data it keeps its state, except
// the heartbeat.
const alarms: Record<string, AWS.cloudwatch.MetricAlarmArgs> = {
  "opencode-down": {
    ...gauge("OpenCodeUp"),
    statistic: "Maximum",
    comparisonOperator: "LessThanThreshold",
    threshold: 1,
    period: 60,
    evaluationPeriods: 5,
    treatMissingData: "breaching",
    alarmDescription:
      "No OpenCode heartbeat for 5 minutes: OpenCode stopped, the whole host is down, or the monitoring stopped sending. First: open a terminal on the host with Tailscale SSH, or with Session Manager if that fails, and run systemctl status opencode amazon-cloudwatch-agent. If neither connects, check the instance in the EC2 console.",
  },
  "tailnet-down": {
    ...gauge("OpenCodeTailnetUp"),
    statistic: "Maximum",
    comparisonOperator: "LessThanThreshold",
    threshold: 1,
    period: 60,
    evaluationPeriods: 10,
    alarmDescription:
      "OpenCode has not answered at its Tailscale address for 10 minutes, so your devices can't reach it. First: open a Session Manager terminal and run tailscale status and tailscale serve status.",
  },
  "automation-problems": {
    ...gauge("AutomationProblems"),
    statistic: "Maximum",
    comparisonOperator: "GreaterThanThreshold",
    threshold: 0,
    period: 300,
    evaluationPeriods: 1,
    alarmDescription:
      "An automation failed, was paused, is overdue, or started a session that failed or never finished. First: open OpenCode and check the automations and their latest sessions.",
  },
  "service-problems": {
    ...gauge("ServiceProblems"),
    statistic: "Maximum",
    comparisonOperator: "GreaterThanThreshold",
    threshold: 0,
    period: 300,
    evaluationPeriods: 1,
    alarmDescription:
      "A service on the host failed or keeps restarting. First: run systemctl --failed on the host, then read that service's log with journalctl -u.",
  },
  "refused-connections": {
    ...gauge("RefusedConnections"),
    statistic: "Maximum",
    comparisonOperator: "GreaterThanThreshold",
    threshold: 0,
    period: 300,
    evaluationPeriods: 12,
    datapointsToAlarm: 1,
    alarmDescription:
      "The approved-sites proxy or the firewall refused a connection in the last hour, which may be an attack. First: find the refused address in the host's logs and what asked for it. Don't approve a site you can't explain.",
  },
  "remote-access-on": {
    ...gauge("RemoteAccessOn"),
    statistic: "Maximum",
    comparisonOperator: "GreaterThanThreshold",
    threshold: 0,
    period: 60,
    evaluationPeriods: 1,
    alarmDescription:
      "OpenCode's remote access is switched on, which exposes the server to the internet. First: run systemctl stop opencode on the host, then find what switched it on and change the server password.",
  },
  "credential-expiring": {
    ...gauge("CredentialDaysLeft"),
    statistic: "Minimum",
    comparisonOperator: "LessThanThreshold",
    threshold: 7,
    period: 3600,
    evaluationPeriods: 1,
    alarmDescription:
      "A certificate or token on the host expires in less than 7 days. First: find which one in the host's logs, then renew it, or replace it in 1Password and reread the secrets.",
  },
  "system-outdated": {
    ...gauge("SystemAgeDays"),
    statistic: "Maximum",
    comparisonOperator: "GreaterThanOrEqualToThreshold",
    threshold: 30,
    period: 3600,
    evaluationPeriods: 1,
    alarmDescription:
      "The host's system has not been updated for 30 days or more. First: update the pins in nix-config and deploy from the PC.",
  },
  "memory-low": {
    namespace: "CWAgent",
    metricName: "mem_available_percent",
    statistic: "Maximum",
    comparisonOperator: "LessThanThreshold",
    threshold: 15,
    period: 60,
    evaluationPeriods: 10,
    alarmDescription:
      "The host has had less than 15% of its memory available for 10 minutes. First: run top on the host and stop what is using it. If this keeps happening, approve a larger instance size.",
  },
  "disk-full": {
    namespace: "CWAgent",
    metricName: "disk_used_percent",
    dimensions: { path: "/", fstype: "ext4" },
    statistic: "Minimum",
    comparisonOperator: "GreaterThanThreshold",
    threshold: 80,
    period: 60,
    evaluationPeriods: 10,
    alarmDescription:
      "The host's disk has been more than 80% full for 10 minutes. First: run df -h / on the host, then remove large files or old system versions.",
  },
  "status-check-failed": {
    ...ec2("StatusCheckFailed"),
    statistic: "Maximum",
    comparisonOperator: "GreaterThanThreshold",
    threshold: 0,
    period: 60,
    evaluationPeriods: 2,
    alarmDescription:
      "The instance failed an AWS status check, so the host or its hardware is faulty. First: see the status checks in the EC2 console, then stop and start the instance.",
  },
  "cpu-credits-low": {
    ...ec2("CPUCreditBalance"),
    statistic: "Maximum",
    comparisonOperator: "LessThanThreshold",
    threshold: 20,
    // AWS sends CPU credit metrics only every 5 minutes.
    period: 300,
    evaluationPeriods: 3,
    alarmDescription:
      "The host is nearly out of CPU credits and will slow down. It fires once after a new instance starts, then clears. First: run top on the host and stop the process that keeps the CPU busy.",
  },
};

for (const [key, args] of Object.entries(alarms)) {
  const name = `opencode-host-${key}`;
  new AWS.cloudwatch.MetricAlarm(name, {
    datapointsToAlarm: args.evaluationPeriods,
    treatMissingData: "ignore",
    ...args,
    // The emails show the name, so it has no random suffix.
    name,
    alarmActions: [alertTopic.arn],
    okActions: [alertTopic.arn],
  });
}
