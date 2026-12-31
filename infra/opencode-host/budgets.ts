// Emails about money: a monthly spend limit and how much of the free-plan
// credits is used. Both cover the whole AWS account, not only the host.
import * as AWS from "@pulumi/aws";
import * as Pulumi from "@pulumi/pulumi";
import { allowAlertPublisher } from "./alerts";

const config = new Pulumi.Config();
const accountId = AWS.getCallerIdentityOutput().accountId;

// https://docs.aws.amazon.com/cost-management/latest/userguide/budgets-sns-policy.html
allowAlertPublisher({
  sid: "Budgets",
  service: "budgets.amazonaws.com",
  condition: {
    StringEquals: { "aws:SourceAccount": accountId },
    ArnLike: { "aws:SourceArn": Pulumi.interpolate`arn:aws:budgets::${accountId}:*` },
  },
});

/**
 * Creates the budgets once the topic policy exists. AWS may refuse a budget
 * whose topic it can't publish to, or email the account that it can't.
 */
export function createBudgets(topicPolicy: AWS.sns.TopicPolicy) {
  const alertAt = (notificationType: "ACTUAL" | "FORECASTED", percent: number) => ({
    notificationType,
    comparisonOperator: "GREATER_THAN",
    threshold: percent,
    thresholdType: "PERCENTAGE",
    // The topic's ARN, read from its policy, so Pulumi creates the policy first.
    subscriberSnsTopicArns: [topicPolicy.arn],
  });

  const costBeforeCredits = {
    budgetType: "COST",
    limitUnit: "USD",
    // On the free plan, spend after credits is always zero.
    costTypes: { includeCredit: false },
  };

  // AWS writes the emails, so the names say what each budget watches.
  new AWS.budgets.Budget("opencode-host-monthly-spend", {
    ...costBeforeCredits,
    name: "AWS account monthly spend before credits",
    timeUnit: "MONTHLY",
    limitAmount: String(config.requireNumber("monthlySpendLimitUsd")),
    notifications: [alertAt("ACTUAL", 100), alertAt("FORECASTED", 100)],
  });

  // Counts from 1 January. The free plan ends within 2027, so one year is enough.
  new AWS.budgets.Budget("opencode-host-free-credits", {
    ...costBeforeCredits,
    name: "AWS free-plan credits used this year",
    timeUnit: "ANNUALLY",
    limitAmount: String(config.requireNumber("freeCreditsUsd")),
    notifications: [alertAt("ACTUAL", 80)],
  });
}
