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
let blockedDomains: string[];

beforeAll(async () => {
  stack = await runDev({ threatListId });
  const lists = stack.resourcesOfType(domainListType);
  expect(lists).toHaveLength(1);
  blockedDomains = lists[0].inputs.domains;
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

/** AWS's matching: an entry is exact, unless it starts with an asterisk. */
const isBlocked = (host: string) =>
  blockedDomains.some((entry) =>
    entry.startsWith("*") ? host.endsWith(entry.slice(1)) : host === entry,
  );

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
    expect(isBlocked(domain)).toBe(true);
    expect(isBlocked(`any.sub.${domain}`)).toBe(true);
  });

  // From each service's own documentation or client, read on 2026-12-31: a host
  // of the service itself, then one it gives out.
  it.each([
    ["OpenTunnel", "opentunnel.xyz", "name.opentunnel.xyz"],
    ["Cloudflare quick tunnels", "api.trycloudflare.com", "name.trycloudflare.com"],
    ["Cloudflare Tunnel", "region1.v2.argotunnel.com", "h2.cftunnel.com"],
    ["ngrok", "connect.ngrok-agent.com", "name.ngrok-free.dev"],
    ["ngrok, paid", "connect.us.ngrok-agent.com", "name.ngrok.dev"],
    ["ngrok, plain HTTP", "crl.ngrok.com", "name.ngrok.pizza"],
    ["ngrok, custom domain", "crl.ngrok-agent.com", "id.name.ngrok-cname.com"],
    ["localtunnel", "localtunnel.me", "name.loca.lt"],
    ["localhost.run", "localhost.run", "name.lhr.life"],
    ["localhost.run, paid", "localhost.run", "name.lhr.rocks"],
    ["Serveo", "serveo.net", "name.serveousercontent.com"],
    ["Pinggy", "free.pinggy.io", "name.run.pinggy-free.link"],
    ["Pinggy, paid", "pro.pinggy.io", "name.a.pinggy.link"],
    ["bore", "bore.pub", "bore.pub"],
    ["Tunnelmole", "service.tunnelmole.com", "name.tunnelmole.net"],
    ["zrok", "api-v2.zrok.io", "name.shares.zrok.io"],
    ["LocalXpose", "localxpose.io", "us.loclx.io"],
  ])("blocks %s", (_, service, address) => {
    expect(isBlocked(service), service).toBe(true);
    expect(isBlocked(address), address).toBe(true);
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
    ["npm", ["npmjs.org", "npmjs.com"]],
    ["the Nix cache", ["nixos.org", "fastly.net"]],
  ])("holds no domain of %s, nor a parent of one", (_, needed) => {
    for (const entry of blockedDomains) {
      const domain = entry.replace(/^\*\./, "");
      for (const other of needed) {
        expect(`.${domain}`.endsWith(`.${other}`), `${entry} is in ${other}`).toBe(false);
        expect(`.${other}`.endsWith(`.${domain}`), `${entry} contains ${other}`).toBe(false);
      }
    }
  });

  it("holds only entries AWS accepts, each once", () => {
    // API_route53resolver_UpdateFirewallDomains and "Managing your own domain lists".
    for (const entry of blockedDomains) {
      expect(entry).toMatch(/^(?:\*\.)?(?:[a-z0-9-]+\.)+[a-z0-9-]+$/);
    }
    expect(new Set(blockedDomains).size).toBe(blockedDomains.length);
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
