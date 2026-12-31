import { beforeAll, describe, expect, it } from "vitest";
import type { Inputs, MockedStack } from "./test/pulumi-mocks";
import { accountId, runDevModule } from "./test/run-dev";

const pattern = { source: ["aws.invented"], detail: { state: ["ERROR"] } };

let stack: MockedStack<unknown>;

const rule = (name: string) => stack.resource("aws:cloudwatch/eventRule:EventRule", name);
const role = (name: string) => stack.resource("aws:iam/role:Role", name);
const target = (name: string): Inputs =>
  stack.resource("aws:cloudwatch/eventTarget:EventTarget", name);

beforeAll(async () => {
  // Two, to show that neither can use the other's permission.
  stack = await runDevModule(async () => {
    const { emailOnEvent } = await import("./email-on-event");
    emailOnEvent({
      name: "plain",
      pattern,
      paths: { cause: "$.detail.cause" },
      lines: ['What: the "invented" policy broke.', "Cause: <cause>"],
    });
    emailOnEvent({
      name: "with-options",
      description: "invented description",
      pattern,
      paths: {},
      lines: ["What: invented."],
      state: "ENABLED_WITH_ALL_CLOUDTRAIL_MANAGEMENT_EVENTS",
    });
  });
});

describe("rule", () => {
  it("matches the given pattern, and leaves the rest to AWS's defaults", () => {
    const { eventPattern, ...others } = rule("plain");
    expect(JSON.parse(eventPattern)).toEqual(pattern);
    expect(others).toEqual({});
  });

  it("takes a description and a state", () => {
    expect(rule("with-options")).toMatchObject({
      description: "invented description",
      state: "ENABLED_WITH_ALL_CLOUDTRAIL_MANAGEMENT_EVENTS",
    });
  });
});

describe("email", () => {
  it("goes from the rule to the alert topic", () => {
    expect(target("plain")).toMatchObject({
      rule: "name of plain",
      arn: "arn of opencode-host-alerts",
      roleArn: "arn of plain",
    });
  });

  it("has each line in its own quotes, with the event's values", () => {
    // AWS's format for text on several lines:
    // https://docs.aws.amazon.com/eventbridge/latest/userguide/eb-transform-target-input.html
    expect(target("plain").inputTransformer).toEqual({
      inputPaths: { cause: "$.detail.cause" },
      inputTemplate: String.raw`"What: the \"invented\" policy broke."` + '\n"Cause: <cause>"',
    });
  });
});

describe("permission to publish", () => {
  it.each(["plain", "with-options"])("of %s goes only to its own rule", (name) => {
    // The conditions AWS documents for a rule's role:
    // https://docs.aws.amazon.com/eventbridge/latest/userguide/cross-service-confused-deputy-prevention.html
    expect(JSON.parse(role(name).assumeRolePolicy).Statement).toEqual([
      {
        Effect: "Allow",
        Principal: { Service: "events.amazonaws.com" },
        Action: "sts:AssumeRole",
        Condition: {
          StringEquals: { "aws:SourceAccount": accountId },
          ArnEquals: { "aws:SourceArn": `arn of ${name}` },
        },
      },
    ]);
  });

  it.each(["plain", "with-options"])("of %s covers the alert topic and nothing else", (name) => {
    const policies = stack
      .resourcesOfType("aws:iam/rolePolicy:RolePolicy")
      .filter(({ inputs }) => inputs.role === `aws:iam/role:Role::${name}`);
    expect(policies).toHaveLength(1);
    expect(JSON.parse(policies[0].inputs.policy).Statement).toEqual([
      { Effect: "Allow", Action: "sns:Publish", Resource: "arn of opencode-host-alerts" },
    ]);
    expect(role(name)).not.toHaveProperty("inlinePolicies");
    expect(role(name)).not.toHaveProperty("managedPolicyArns");
  });
});
