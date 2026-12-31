import * as Pulumi from "@pulumi/pulumi";
import { beforeAll, describe, expect, it } from "vitest";
import type { Inputs } from "./test/pulumi-mocks";
import { type DevStack, runDev, runDevModule } from "./test/run-dev";

const ruleGroupType = "aws:route53/resolverFirewallRuleGroup:ResolverFirewallRuleGroup";
const associationType =
  "aws:route53/resolverFirewallRuleGroupAssociation:ResolverFirewallRuleGroupAssociation";
const ruleType = "aws:route53/resolverFirewallRule:ResolverFirewallRule";
const domainListType = "aws:route53/resolverFirewallDomainList:ResolverFirewallDomainList";

const threatListId = "rslvr-fdl-0invented";

let stack: DevStack;
/** The tunnel list as sent to AWS, then without each entry's final dot. */
let rawEntries: string[];
let entries: string[];

beforeAll(async () => {
  stack = await runDev({ threatListId });
  const lists = stack.resourcesOfType(domainListType);
  expect(lists).toHaveLength(1);
  rawEntries = lists[0].inputs.domains;
  entries = rawEntries.map((entry) => entry.replace(/\.$/, ""));
});

describe("the DNS Firewall", () => {
  it("attaches one rule group to the host's VPC", () => {
    expect(stack.resourcesOfType(ruleGroupType)).toHaveLength(1);
    const associations = stack.resourcesOfType(associationType);
    expect(associations).toHaveLength(1);
    expect(associations[0].inputs).toMatchObject({
      firewallRuleGroupId: `${ruleGroupType}::opencode-host`,
      vpcId: "aws:ec2/vpc:Vpc::opencode-host",
    });
    // AWS's limits: API_route53resolver_AssociateFirewallRuleGroup.
    expect(associations[0].inputs.priority).toBeGreaterThan(100);
    expect(associations[0].inputs.priority).toBeLessThan(9900);
  });

  it("blocks both AWS's threat list and the tunnel services, and allows nothing", () => {
    const rules = stack.resourcesOfType(ruleType).map(({ inputs }) => inputs);
    expect(rules.map((rule) => rule.firewallDomainListId).toSorted()).toEqual(
      [threatListId, `${domainListType}::opencode-host-tunnels`].toSorted(),
    );
    for (const rule of rules) {
      expect(rule).toMatchObject({
        action: "BLOCK",
        blockResponse: "NXDOMAIN",
        firewallRuleGroupId: `${ruleGroupType}::opencode-host`,
      });
      // Set, it would limit the rule to one record type.
      expect(rule).not.toHaveProperty("qType");
    }
    // AWS refuses two rules with the same priority.
    expect(new Set(rules.map((rule) => rule.priority)).size).toBe(rules.length);
  });
});

describe("the threat list ID", () => {
  const message = /opencode-host:threatListId.*"Set up" in the README/;

  it("fails with a clear message when it is missing", async () => {
    const run = runDevModule(async () => {
      Pulumi.runtime.setAllConfig({});
      await import("./dns-firewall");
    });
    await expect(run).rejects.toThrow(message);
  });

  // What the README's command prints when AWS has no such list, or a wrong copy.
  it.each(["", "None", "AWSManagedDomainsAggregateThreatList"])(
    "fails with the same message when it is %j",
    async (value) => {
      await expect(runDev({ threatListId: value })).rejects.toThrow(message);
    },
  );
});

/** The entries that are `domain`, are inside it or contain it. */
const entriesTouching = (domain: string) =>
  entries.filter((entry) => {
    const listed = `.${entry.replace(/^\*\./, "")}`;
    return listed.endsWith(`.${domain}`) || `.${domain}`.endsWith(listed);
  });

describe("the tunnel list", () => {
  it.each([
    "opentunnel.xyz",
    "trycloudflare.com",
    "argotunnel.com",
    "ngrok.com",
    "ngrok.io",
    "ngrok.app",
    "ngrok-free.app",
    "loca.lt",
    "localhost.run",
    "serveo.net",
  ])("blocks %s from MIT-269, with its subdomains", (domain) => {
    // An entry matches only itself, unless it starts with an asterisk.
    expect(entriesTouching(domain)).toEqual([domain, `*.${domain}`]);
  });

  // What the host needs, from each provider's firewall guide or domain list.
  it.each([
    ["Tailscale", ["tailscale.com", "tailscale.io", "ts.net"]],
    ["AWS", ["amazonaws.com", "amazon.com", "aws.dev", "api.aws", "amazontrust.com"]],
    [
      "GitHub",
      [
        "github.com",
        "github.dev",
        "github.io",
        "githubapp.com",
        "githubassets.com",
        "githubusercontent.com",
        "ghcr.io",
        // GitHub Codespaces connects through it.
        "visualstudio.com",
      ],
    ],
    [
      "1Password",
      [
        "1password.com",
        "1password.eu",
        "1password.ca",
        "1passwordservices.com",
        "1passwordusercontent.com",
        "1infra.net",
        "agilebits.com",
      ],
    ],
    ["Anthropic", ["api.anthropic.com"]],
    ["npm", ["npmjs.org", "npmjs.com"]],
    ["the Nix cache", ["nixos.org", "fastly.net"]],
  ])("holds no domain of %s, nor a parent of one", (_, needed) => {
    for (const domain of needed) {
      expect(entriesTouching(domain), domain).toEqual([]);
    }
  });

  it("holds only entries AWS accepts, each once", () => {
    // API_route53resolver_UpdateFirewallDomains and "Managing your own domain lists".
    for (const entry of rawEntries) {
      // The final dot is how AWS stores it; without it, every preview shows a change.
      expect(entry).toMatch(/^(?:\*\.)?(?:[a-z0-9-]+\.){2,}$/);
    }
    expect(new Set(rawEntries).size).toBe(rawEntries.length);
  });
});

describe("the blocked-lookup alarm", () => {
  let alarm: Inputs;

  beforeAll(() => {
    const alarms = stack
      .resourcesOfType("aws:cloudwatch/metricAlarm:MetricAlarm")
      .filter(({ inputs }) => inputs.namespace === "AWS/Route53Resolver");
    expect(alarms).toHaveLength(1);
    alarm = alarms[0].inputs;
  });

  it("fires on any blocked lookup and ends after an hour without one", () => {
    // Names: https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/monitoring-resolver-dns-firewall-with-cloudwatch.html
    expect(alarm).toMatchObject({
      name: "opencode-host-dns-blocked",
      metricName: "FirewallRuleGroupQueryVolume",
      statistic: "Sum",
      comparisonOperator: "GreaterThanThreshold",
      threshold: 0,
      period: 300,
      evaluationPeriods: 12,
      datapointsToAlarm: 1,
      treatMissingData: "notBreaching",
    });
    // Exact: an alarm with a dimension too many or too few watches nothing.
    expect(alarm.dimensions).toEqual({ FirewallRuleGroupId: `${ruleGroupType}::opencode-host` });
  });

  it("emails on start and end", () => {
    expect(alarm.alarmActions).toEqual(["arn of opencode-host-alerts"]);
    expect(alarm.okActions).toEqual(["arn of opencode-host-alerts"]);
    expect(alarm).not.toHaveProperty("actionsEnabled");
  });

  it("says what happened, then what to do first", () => {
    const [problem, first] = alarm.alarmDescription.split(" First: ");
    expect(problem).toMatch(/threat domain.*tunnel service.*blocked/);
    expect(first).toMatch(/^[a-z][^]+\.$/);
    // CloudWatch's limit.
    expect(alarm.alarmDescription.length).toBeLessThanOrEqual(1024);
  });
});
