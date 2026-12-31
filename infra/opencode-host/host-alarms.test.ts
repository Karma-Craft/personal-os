import { beforeAll, describe, expect, it } from "vitest";
import type { Inputs } from "./test/pulumi-mocks";
import { runDev, runDevModule } from "./test/run-dev";

const alarmType = "aws:cloudwatch/metricAlarm:MetricAlarm";
const gauge = { metric_type: "gauge" };
const instance = { InstanceId: "aws:ec2/instance:Instance::opencode-host" };

/**
 * The table in MIT-262; MIT-252 owns the metric names. "For N minutes" is N
 * periods that all breach, so the statistic is the one that breaches only if
 * every sample does. CPU credit metrics arrive only every 5 minutes.
 */
const table = [
  // metric, namespace, dimensions, statistic, comparison, threshold, period, of, to alarm, missing
  ["OpenCodeUp", "CWAgent", gauge, "Maximum", "<", 1, 60, 5, 5, "breaching"],
  ["OpenCodeTailnetUp", "CWAgent", gauge, "Maximum", "<", 1, 60, 10, 10, "ignore"],
  ["AutomationProblems", "CWAgent", gauge, "Maximum", ">", 0, 300, 1, 1, "ignore"],
  ["ServiceProblems", "CWAgent", gauge, "Maximum", ">", 0, 300, 1, 1, "ignore"],
  ["RefusedConnections", "CWAgent", gauge, "Maximum", ">", 0, 300, 12, 1, "ignore"],
  ["RemoteAccessOn", "CWAgent", gauge, "Maximum", ">", 0, 60, 1, 1, "ignore"],
  ["CredentialDaysLeft", "CWAgent", gauge, "Minimum", "<", 7, 3600, 1, 1, "ignore"],
  ["SystemAgeDays", "CWAgent", gauge, "Maximum", ">=", 30, 3600, 1, 1, "ignore"],
  ["mem_available_percent", "CWAgent", undefined, "Maximum", "<", 15, 60, 10, 10, "ignore"],
  [
    "disk_used_percent",
    "CWAgent",
    { path: "/", fstype: "ext4" },
    "Minimum",
    ">",
    80,
    60,
    10,
    10,
    "ignore",
  ],
  ["StatusCheckFailed", "AWS/EC2", instance, "Maximum", ">", 0, 60, 2, 2, "ignore"],
  ["CPUCreditBalance", "AWS/EC2", instance, "Maximum", "<", 20, 300, 3, 3, "ignore"],
] as const;

const operators = {
  "<": "LessThanThreshold",
  ">": "GreaterThanThreshold",
  ">=": "GreaterThanOrEqualToThreshold",
};

let alarms: Inputs[];
/** Every alarm the host-alarms module makes, whatever its namespace. */
let ownAlarms: Inputs[];

beforeAll(async () => {
  const stack = await runDev();
  // Every alarm on the host's namespaces, whichever module makes it, except the
  // weekly test alarm, which is not about the host.
  alarms = stack
    .resourcesOfType(alarmType)
    .filter(({ name }) => name !== "opencode-host-alert-test")
    .map(({ inputs }) => inputs)
    .filter(({ namespace }) => namespace === "CWAgent" || namespace === "AWS/EC2");
  const alone = await runDevModule(() => import("./host-alarms"));
  ownAlarms = alone.resourcesOfType(alarmType).map(({ inputs }) => inputs);
});

const alarmFor = (metric: string) => {
  const matches = alarms.filter((alarm) => alarm.metricName === metric);
  expect(matches, metric).toHaveLength(1);
  return matches[0];
};

describe("host alarms", () => {
  it.each(table)(
    "%s",
    (
      metric,
      namespace,
      dimensions,
      statistic,
      comparison,
      threshold,
      period,
      of,
      toAlarm,
      missing,
    ) => {
      const alarm = alarmFor(metric);
      expect(alarm).toMatchObject({
        namespace,
        statistic,
        comparisonOperator: operators[comparison],
        threshold,
        period,
        evaluationPeriods: of,
        datapointsToAlarm: toAlarm,
        treatMissingData: missing,
      });
      // Exact: an alarm with a dimension too many or too few watches nothing.
      expect(alarm.dimensions).toEqual(dimensions);
    },
  );

  it("use no metric name outside the table", () => {
    const names: string[] = table.map(([metric]) => metric);
    expect(ownAlarms).toHaveLength(table.length);
    for (const alarm of [...ownAlarms, ...alarms]) {
      expect(names, alarm.name).toContain(alarm.metricName);
    }
  });

  it("email on start and end, but not on insufficient data", () => {
    for (const alarm of alarms) {
      expect(alarm.alarmActions).toEqual(["arn of opencode-host-alerts"]);
      expect(alarm.okActions).toEqual(["arn of opencode-host-alerts"]);
      expect(alarm).not.toHaveProperty("insufficientDataActions");
      expect(alarm).not.toHaveProperty("actionsEnabled");
    }
  });

  it("say what is wrong, then what to do first", () => {
    for (const { name, alarmDescription } of alarms) {
      expect(alarmDescription, name).toMatch(/^[A-Z][^]+\. First: [^]+\.$/);
      // CloudWatch's limit.
      expect(alarmDescription.length, name).toBeLessThanOrEqual(1024);
    }
  });

  it("cover all three causes of a missing heartbeat", () => {
    const [problem] = alarmFor("OpenCodeUp").alarmDescription.split("First:");
    expect(problem).toMatch(/OpenCode/);
    expect(problem).toMatch(/whole host/);
    expect(problem).toMatch(/monitoring/);
  });

  it("say where to look when the whole host is down", () => {
    const [, first] = alarmFor("OpenCodeUp").alarmDescription.split("First:");
    expect(first).toMatch(/EC2 console/);
  });
});
