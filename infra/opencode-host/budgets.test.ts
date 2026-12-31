import { beforeAll, describe, expect, it } from "vitest";
import type { Inputs } from "./test/pulumi-mocks";
import { accountId, type DevStack, runDev } from "./test/run-dev";

const budgetType = "aws:budgets/budget:Budget";
// Only the topic policy resource returns this value; see test/run-dev.ts.
const topicOncePolicyExists = "arn of opencode-host-alerts, from its policy";

const alertAt = (notificationType: string, threshold: number) => ({
  notificationType,
  comparisonOperator: "GREATER_THAN",
  threshold,
  thresholdType: "PERCENTAGE",
  subscriberSnsTopicArns: [topicOncePolicyExists],
});

let stack: DevStack;
let monthly: Inputs;
let credits: Inputs;

beforeAll(async () => {
  stack = await runDev();
  monthly = stack.resource(budgetType, "opencode-host-monthly-spend");
  credits = stack.resource(budgetType, "opencode-host-free-credits");
});

describe("monthly budget", () => {
  it("is USD 20 a month", () => {
    expect(monthly).toMatchObject({
      budgetType: "COST",
      timeUnit: "MONTHLY",
      limitAmount: "20",
      limitUnit: "USD",
    });
  });

  it("alerts when actual or forecast spend passes the limit", () => {
    expect(monthly.notifications).toEqual([alertAt("ACTUAL", 100), alertAt("FORECASTED", 100)]);
  });
});

describe("free credits budget", () => {
  it("is the USD 99.97 of credits, by the year", () => {
    expect(credits).toMatchObject({
      budgetType: "COST",
      timeUnit: "ANNUALLY",
      limitAmount: "99.97",
      limitUnit: "USD",
    });
  });

  it("alerts once 80% is used", () => {
    expect(credits.notifications).toEqual([alertAt("ACTUAL", 80)]);
  });
});

describe("both budgets", () => {
  it("count usage before credits, in the whole account", () => {
    // On the free plan, spend after credits is always zero.
    for (const budget of [monthly, credits]) {
      expect(budget.costTypes).toEqual({ includeCredit: false });
      expect(budget).not.toHaveProperty("costFilters");
      expect(budget).not.toHaveProperty("filterExpression");
    }
  });

  it("say in their names what they watch, because AWS writes the emails", () => {
    expect(monthly.name).toMatch(/account.*monthly spend/i);
    expect(credits.name).toMatch(/free.*credits used/i);
    for (const { name } of [monthly, credits]) {
      // https://docs.aws.amazon.com/aws-cost-management/latest/APIReference/API_budgets_Budget.html
      expect(name).toMatch(/^[^:\\]{1,100}$/);
    }
  });

  it("take their limits from the config, so a test can lower them", async () => {
    const lowered = await runDev({ monthlySpendLimitUsd: "1", freeCreditsUsd: "2.5" });
    const limitOf = (name: string) => lowered.resource(budgetType, name).limitAmount;
    expect(limitOf("opencode-host-monthly-spend")).toBe("1");
    expect(limitOf("opencode-host-free-credits")).toBe("2.5");
  });

  it("may publish to the topic, from this account only", () => {
    const { policy } = stack.resource("aws:sns/topicPolicy:TopicPolicy", "opencode-host-alerts");
    // https://docs.aws.amazon.com/cost-management/latest/userguide/budgets-sns-policy.html
    expect(JSON.parse(policy).Statement).toContainEqual({
      Sid: "Budgets",
      Effect: "Allow",
      Principal: { Service: "budgets.amazonaws.com" },
      Action: "sns:Publish",
      Resource: "arn of opencode-host-alerts",
      Condition: {
        StringEquals: { "aws:SourceAccount": accountId },
        ArnLike: { "aws:SourceArn": `arn:aws:budgets::${accountId}:*` },
      },
    });
  });
});
