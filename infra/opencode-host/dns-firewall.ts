// Blocks and reports lookups of known threat domains and tunnel services from
// the host's network. A second layer behind the approved-sites list, which
// nix-config owns. It sees only names, and only those asked of AWS's resolver.
import * as AWS from "@pulumi/aws";
import * as Pulumi from "@pulumi/pulumi";
import { alertTopic } from "./alerts";
import { vpc } from "./network";

// AWS's Aggregate Threat List, which holds every other list AWS manages. Its ID
// differs per Region, and Pulumi can't look it up by name.
const threatListId = new Pulumi.Config().get("threatListId") ?? "";
if (!threatListId.startsWith("rslvr-fdl-")) {
  throw new Error(
    `config opencode-host:threatListId must be a domain list ID (rslvr-fdl-…), not "${threatListId}". "Set up" in the README has the command that finds it.`,
  );
}

// Each service's connection hosts and public addresses, from its own
// documentation or client on 2026-12-31. Microsoft dev tunnels are left out:
// they share visualstudio.com with GitHub Codespaces.
const tunnelDomains = [
  // OpenTunnel, behind `opencode pair --remote`: https://github.com/anomalyco/opentunnel
  "opentunnel.xyz",
  // https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/configure-tunnels/tunnel-with-firewall/
  "argotunnel.com",
  "cftunnel.com",
  "trycloudflare.com",
  // https://ngrok.com/docs/gateway/running-behind-firewalls and /gateway/domains
  "ngrok-agent.com",
  "ngrok-cname.com",
  "ngrok-free.app",
  "ngrok-free.dev",
  "ngrok.app",
  "ngrok.com",
  "ngrok.dev",
  "ngrok.io",
  "ngrok.pizza",
  // https://github.com/localtunnel/localtunnel
  "loca.lt",
  "localtunnel.me",
  // https://localhost.run/docs/custom-domains
  "lhr.life",
  "lhr.rocks",
  "localhost.run",
  // https://serveo.net/llms-full.txt
  "serveo.net",
  "serveousercontent.com",
  // https://pinggy.io/docs/
  "pinggy-free.link",
  "pinggy.io",
  "pinggy.link",
  // https://github.com/ekzhang/bore
  "bore.pub",
  // https://tunnelmole.com/docs/
  "tunnelmole.com",
  "tunnelmole.net",
  // https://github.com/openziti/zrok
  "zrok.io",
  // https://localxpose.io/docs/cli
  "localxpose.io",
  "loclx.io",
];

const tunnelList = new AWS.route53.ResolverFirewallDomainList("opencode-host-tunnels", {
  // An entry matches only itself; its subdomains need the asterisk.
  domains: tunnelDomains.flatMap((domain) => [domain, `*.${domain}`]),
});

const ruleGroup = new AWS.route53.ResolverFirewallRuleGroup("opencode-host", {});

// Every rule must block: the alarm below counts matches, not blocks.
const block = {
  firewallRuleGroupId: ruleGroup.id,
  action: "BLOCK",
  blockResponse: "NXDOMAIN",
};

new AWS.route53.ResolverFirewallRule("opencode-host-threats", {
  ...block,
  firewallDomainListId: threatListId,
  priority: 100,
});

new AWS.route53.ResolverFirewallRule("opencode-host-tunnels", {
  ...block,
  firewallDomainListId: tunnelList.id,
  priority: 200,
});

new AWS.route53.ResolverFirewallRuleGroupAssociation("opencode-host", {
  firewallRuleGroupId: ruleGroup.id,
  vpcId: vpc.id,
  priority: 101,
});

new AWS.cloudwatch.MetricAlarm("opencode-host-dns-blocked", {
  // The emails show the name, so it has no random suffix.
  name: "opencode-host-dns-blocked",
  namespace: "AWS/Route53Resolver",
  metricName: "FirewallRuleGroupQueryVolume",
  dimensions: { FirewallRuleGroupId: ruleGroup.id },
  statistic: "Sum",
  comparisonOperator: "GreaterThanThreshold",
  threshold: 0,
  // One blocked lookup in the last 12 periods of 5 minutes keeps it on.
  period: 300,
  evaluationPeriods: 12,
  datapointsToAlarm: 1,
  treatMissingData: "notBreaching",
  alarmDescription:
    'A program on the host looked up a known threat domain or a tunnel service in the last hour. The lookup was blocked, but the host may be compromised. First: open OpenCode, check which sessions and automations ran at that time, and stop any you can\'t explain. Then see "DNS blocking" in the opencode-host README to find which list matched.',
  alarmActions: [alertTopic.arn],
  okActions: [alertTopic.arn],
});
