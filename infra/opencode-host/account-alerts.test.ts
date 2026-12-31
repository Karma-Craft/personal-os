import { beforeAll, describe, expect, it } from "vitest";
import type { Inputs } from "./test/pulumi-mocks";
import { accountId, type DevStack, runDev } from "./test/run-dev";

/**
 * An event as EventBridge delivers it, cut to the fields that matter here. The
 * names and shapes come from real CloudTrail records, with invented values:
 * https://github.com/DataDog/stratus-red-team/tree/main/docs/detonation-logs
 */
const event = (service: string, eventName: string, detail: Inputs = {}) => ({
  "detail-type": "AWS API Call via CloudTrail",
  source: `aws.${service}`,
  account: accountId,
  region: "us-east-2",
  detail: {
    eventSource: `${service}.amazonaws.com`,
    eventName,
    eventTime: "2026-12-31T12:19:17Z",
    eventID: "invented-event-id",
    eventType: "AwsApiCall",
    managementEvent: true,
    readOnly: false,
    sourceIPAddress: "192.0.2.10",
    userIdentity: {
      type: "IAMUser",
      arn: `arn:aws:iam::${accountId}:user/invented`,
      accountId,
    },
    ...detail,
  },
});

/**
 * The events the ticket lists, near misses that must not send an email, and what
 * the email must say to do first.
 */
const rules: Record<string, { matches: Inputs[]; ignores: Inputs[]; first: RegExp }> = {
  "opencode-host-session-opened": {
    matches: [
      event("ssm", "StartSession", { requestParameters: { target: "i-0123456789abcdef0" } }),
      event("ssm", "ResumeSession", { requestParameters: { sessionId: "invented-0123" } }),
    ],
    ignores: [event("ssm", "TerminateSession"), event("ssm", "SendCommand")],
    first: /end the session.*disable the identity above/,
  },
  "opencode-host-snapshot-shared": {
    matches: [
      event("ec2", "ModifySnapshotAttribute", {
        requestParameters: {
          snapshotId: "snap-0123456789abcdef0",
          attributeType: "CREATE_VOLUME_PERMISSION",
          createVolumePermission: { add: { items: [{ userId: "210987654321" }] } },
        },
      }),
    ],
    ignores: [event("ec2", "CreateSnapshot"), event("ec2", "ModifyVolumeAttribute")],
    first: /snapshot private again.*disable the identity above.*replace every secret on the host/,
  },
  "opencode-host-security-group-changed": {
    matches: [
      event("ec2", "CreateSecurityGroup"),
      event("ec2", "DeleteSecurityGroup"),
      event("ec2", "AuthorizeSecurityGroupIngress"),
      event("ec2", "AuthorizeSecurityGroupEgress"),
      event("ec2", "RevokeSecurityGroupIngress"),
      event("ec2", "RevokeSecurityGroupEgress"),
      event("ec2", "ModifySecurityGroupRules"),
    ],
    ignores: [
      event("ec2", "DescribeSecurityGroups", { readOnly: true }),
      event("rds", "CreateDBSecurityGroup"),
    ],
    first: /security group has no inbound rules.*disable the identity above/,
  },
  "opencode-host-trail-changed": {
    matches: [
      event("cloudtrail", "StopLogging", { requestParameters: { name: "opencode-host-trail" } }),
      event("cloudtrail", "DeleteTrail"),
      event("cloudtrail", "UpdateTrail"),
      event("cloudtrail", "PutEventSelectors"),
    ],
    ignores: [
      event("cloudtrail", "DescribeTrails", { readOnly: true }),
      event("cloudtrail", "StartLogging"),
    ],
    // Turning logging on undoes only StopLogging, so the others need Pulumi.
    first:
      /disable the identity above.*restore the trail.*turn logging on in the CloudTrail console.*pulumi refresh and pulumi up if it was changed or deleted/,
  },
};
const ruleNames = Object.keys(rules);
const everyMatch = Object.values(rules).flatMap(({ matches }) => matches);

/**
 * EventBridge's matching, as far as these patterns use it: every field in the
 * pattern must be in the event, with one of the listed values. Throws on a
 * filter such as `{ prefix }`, which this doesn't support.
 * https://docs.aws.amazon.com/eventbridge/latest/userguide/eb-event-patterns.html
 */
function matchesPattern(pattern: Inputs, actual: Inputs | undefined): boolean {
  return Object.entries(pattern).every(([key, wanted]) => {
    if (!Array.isArray(wanted)) return matchesPattern(wanted, actual?.[key]);
    if (wanted.some((value) => typeof value !== "string")) throw new Error(`${key} uses a filter`);
    return wanted.includes(actual?.[key]);
  });
}

/**
 * The email EventBridge makes of an event: it puts each value into the template
 * and leaves out one the event doesn't have.
 * https://docs.aws.amazon.com/eventbridge/latest/userguide/eb-transform-target-input.html
 */
function emailFor(target: Inputs, sent: Inputs): string {
  const { inputPaths, inputTemplate } = target.inputTransformer;
  return inputTemplate.replaceAll(/<([\w-]+)>/g, (_: string, variable: string) => {
    expect(inputPaths, variable).toHaveProperty(variable);
    const path: string[] = inputPaths[variable].replace(/^\$\./, "").split(".");
    return path.reduce<any>((value, key) => value?.[key], sent) ?? "";
  });
}

let stack: DevStack;
let targets: Inputs[];

beforeAll(async () => {
  stack = await runDev();
  targets = stack
    .resourcesOfType("aws:cloudwatch/eventTarget:EventTarget")
    .map(({ inputs }) => inputs);
});

const rule = (name: string) => stack.resource("aws:cloudwatch/eventRule:EventRule", name);
const patternOf = (name: string) => JSON.parse(rule(name).eventPattern);
const targetsOf = (name: string) => targets.filter((target) => target.rule === `name of ${name}`);

describe.each(ruleNames)("%s", (name) => {
  const { matches, ignores, first } = rules[name];

  it.each(matches.map((sample) => [sample.detail.eventName, sample]))("matches %s", (_, sample) => {
    expect(matchesPattern(patternOf(name), sample)).toBe(true);
  });

  it.each(ignores.map((sample) => [sample.detail.eventName, sample]))("ignores %s", (_, sample) => {
    expect(matchesPattern(patternOf(name), sample)).toBe(false);
  });

  it("ignores the same call by another service, or not from CloudTrail", () => {
    const [sample] = matches;
    const other = { ...sample, source: "aws.invented" };
    const notFromCloudTrail = { ...sample, "detail-type": "Invented" };
    expect(matchesPattern(patternOf(name), other)).toBe(false);
    expect(matchesPattern(patternOf(name), notFromCloudTrail)).toBe(false);
  });

  it("receives CloudTrail's management events", () => {
    // `ENABLED`, the default, leaves them out:
    // https://docs.aws.amazon.com/eventbridge/latest/APIReference/API_PutRule.html
    expect(rule(name).state).toBe("ENABLED_WITH_ALL_CLOUDTRAIL_MANAGEMENT_EVENTS");
    // CloudTrail sends only to the default event bus.
    expect(rule(name)).not.toHaveProperty("eventBusName");
  });

  it("sends one email to the alert topic", () => {
    expect(targetsOf(name)).toHaveLength(1);
    expect(targetsOf(name)[0]).toMatchObject({
      arn: "arn of opencode-host-alerts",
      roleArn: `arn of ${name}`,
    });
  });

  it("says what happened, when and by which identity", () => {
    const [target] = targetsOf(name);
    for (const sample of matches) {
      const email = emailFor(target, sample);
      expect(email).toContain(sample.detail.eventName);
      expect(email).toContain("2026-12-31T12:19:17Z");
      expect(email).toContain(`IAMUser arn:aws:iam::${accountId}:user/invented`);
      expect(email).toContain("192.0.2.10");
      expect(email).toContain("invented-event-id");
    }
  });

  it("says what to do first", () => {
    const { inputTemplate } = targetsOf(name)[0].inputTransformer;
    const advice = inputTemplate.split("\n").find((line: string) => line.startsWith('"First: '));
    expect(advice).toContain("if this wasn't you");
    expect(advice).toMatch(first);
  });

  it("says when AWS refused the call", () => {
    const [target] = targetsOf(name);
    const refused = { ...matches[0], detail: { ...matches[0].detail, errorCode: "AccessDenied" } };
    expect(emailFor(target, refused)).toContain("AccessDenied");
  });

  it("names the AWS service when one made the call", () => {
    const [target] = targetsOf(name);
    const userIdentity = { type: "AWSService", invokedBy: "invented.amazonaws.com" };
    const byService = { ...matches[0], detail: { ...matches[0].detail, userIdentity } };
    expect(emailFor(target, byService)).toContain("AWSService");
    expect(emailFor(target, byService)).toContain("invented.amazonaws.com");
  });

  it("uses a template EventBridge accepts", () => {
    const { inputPaths, inputTemplate } = targetsOf(name)[0].inputTransformer;
    // Text on several lines is one quoted string per line.
    for (const line of inputTemplate.split("\n"))
      expect(JSON.parse(line)).toEqual(expect.any(String));
    expect(inputTemplate.length).toBeLessThanOrEqual(8192);
    // AWS doesn't escape values. A quote in free text, such as the reason given
    // for a session, would break the template and so stop the email.
    for (const path of Object.values(inputPaths))
      expect(path).not.toMatch(/request|response|agent/i);
  });
});

describe("account alerts", () => {
  it("send one email per event: no two rules match the same one", () => {
    for (const sample of everyMatch) {
      const matching = ruleNames.filter((name) => matchesPattern(patternOf(name), sample));
      expect(matching, sample.detail.eventName).toHaveLength(1);
    }
  });

  it.each(["opencode-host-security-group-changed", "opencode-host-trail-changed"])(
    "say that the Owner's own pulumi up can set off %s",
    (name) => {
      expect(targetsOf(name)[0].inputTransformer.inputTemplate).toMatch(/pulumi up/);
    },
  );
});

describe("permission to publish", () => {
  it("goes to these rules, and to no EventBridge rule that isn't named", () => {
    // EventBridge gets it from a role it can assume, or from the topic's policy.
    const { policy } = stack.resource("aws:sns/topicPolicy:TopicPolicy", "opencode-host-alerts");
    const roles = stack.resourcesOfType("aws:iam/role:Role");
    const granted = [policy, ...roles.map(({ inputs }) => inputs.assumeRolePolicy)]
      .flatMap((document) => JSON.parse(document).Statement)
      .filter(({ Principal }) => Principal.Service === "events.amazonaws.com")
      .map(({ Condition }) => Condition?.ArnEquals?.["aws:SourceArn"]);

    const everyRule = stack.resourcesOfType("aws:cloudwatch/eventRule:EventRule");
    expect(everyRule.map((each) => `arn of ${each.name}`)).toEqual(expect.arrayContaining(granted));
    expect(granted).toEqual(expect.arrayContaining(ruleNames.map((name) => `arn of ${name}`)));
  });
});
