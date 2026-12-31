// Fails on any resource or output that isn't listed here, so nothing unplanned
// ships. Add a concern's resources under its own key, in alphabetical order.
import { beforeAll, describe, expect, it } from "vitest";
import { type DevStack, runDev } from "./test/run-dev";

// Every resource, as `type::name`, by the module that registers it.
const resources: Record<string, string[]> = {
  "account-alerts": [
    "aws:cloudwatch/eventRule:EventRule::opencode-host-security-group-changed",
    "aws:cloudwatch/eventRule:EventRule::opencode-host-session-opened",
    "aws:cloudwatch/eventRule:EventRule::opencode-host-snapshot-shared",
    "aws:cloudwatch/eventRule:EventRule::opencode-host-trail-changed",
    "aws:cloudwatch/eventTarget:EventTarget::opencode-host-security-group-changed",
    "aws:cloudwatch/eventTarget:EventTarget::opencode-host-session-opened",
    "aws:cloudwatch/eventTarget:EventTarget::opencode-host-snapshot-shared",
    "aws:cloudwatch/eventTarget:EventTarget::opencode-host-trail-changed",
    "aws:iam/role:Role::opencode-host-security-group-changed",
    "aws:iam/role:Role::opencode-host-session-opened",
    "aws:iam/role:Role::opencode-host-snapshot-shared",
    "aws:iam/role:Role::opencode-host-trail-changed",
    "aws:iam/rolePolicy:RolePolicy::opencode-host-security-group-changed",
    "aws:iam/rolePolicy:RolePolicy::opencode-host-session-opened",
    "aws:iam/rolePolicy:RolePolicy::opencode-host-snapshot-shared",
    "aws:iam/rolePolicy:RolePolicy::opencode-host-trail-changed",
  ],
  "alert-test": [
    "aws:cloudwatch/metricAlarm:MetricAlarm::opencode-host-alert-test",
    "aws:iam/role:Role::opencode-host-alert-test",
    "aws:iam/rolePolicy:RolePolicy::opencode-host-alert-test",
    "aws:scheduler/schedule:Schedule::opencode-host-alert-test",
  ],
  alerts: [
    "aws:sns/topic:Topic::opencode-host-alerts",
    "aws:sns/topicPolicy:TopicPolicy::opencode-host-alerts",
    "aws:sns/topicSubscription:TopicSubscription::opencode-host-alerts",
  ],
  "audit-trail": [
    "aws:cloudtrail/trail:Trail::opencode-host-trail",
    "aws:s3/bucket:Bucket::opencode-host-trail",
    "aws:s3/bucketLifecycleConfiguration:BucketLifecycleConfiguration::opencode-host-trail",
    "aws:s3/bucketPolicy:BucketPolicy::opencode-host-trail",
    "aws:s3/bucketPublicAccessBlock:BucketPublicAccessBlock::opencode-host-trail",
    "aws:s3/bucketServerSideEncryptionConfiguration:BucketServerSideEncryptionConfiguration::opencode-host-trail",
  ],
  budgets: [
    "aws:budgets/budget:Budget::opencode-host-free-credits",
    "aws:budgets/budget:Budget::opencode-host-monthly-spend",
  ],
  "dns-firewall": [
    "aws:cloudwatch/metricAlarm:MetricAlarm::opencode-host-dns-blocked",
    "aws:route53/resolverFirewallDomainList:ResolverFirewallDomainList::opencode-host-tunnels",
    "aws:route53/resolverFirewallRule:ResolverFirewallRule::opencode-host-threats",
    "aws:route53/resolverFirewallRule:ResolverFirewallRule::opencode-host-tunnels",
    "aws:route53/resolverFirewallRuleGroup:ResolverFirewallRuleGroup::opencode-host",
    "aws:route53/resolverFirewallRuleGroupAssociation:ResolverFirewallRuleGroupAssociation::opencode-host",
  ],
  "generated-secrets": [
    "onepassword:index/item:Item::opencode-server-password",
    "onepassword:index/item:Item::tailscale-auth-key",
    "random:index/randomPassword:RandomPassword::opencode-server-password",
    "tailscale:index/tailnetKey:TailnetKey::opencode-host",
  ],
  host: ["aws:ec2/instance:Instance::opencode-host", "aws:ec2/keyPair:KeyPair::opencode-host"],
  "host-alarms": [
    "aws:cloudwatch/metricAlarm:MetricAlarm::opencode-host-automation-problems",
    "aws:cloudwatch/metricAlarm:MetricAlarm::opencode-host-cpu-credits-low",
    "aws:cloudwatch/metricAlarm:MetricAlarm::opencode-host-credential-expiring",
    "aws:cloudwatch/metricAlarm:MetricAlarm::opencode-host-disk-full",
    "aws:cloudwatch/metricAlarm:MetricAlarm::opencode-host-memory-low",
    "aws:cloudwatch/metricAlarm:MetricAlarm::opencode-host-opencode-down",
    "aws:cloudwatch/metricAlarm:MetricAlarm::opencode-host-refused-connections",
    "aws:cloudwatch/metricAlarm:MetricAlarm::opencode-host-remote-access-on",
    "aws:cloudwatch/metricAlarm:MetricAlarm::opencode-host-service-problems",
    "aws:cloudwatch/metricAlarm:MetricAlarm::opencode-host-status-check-failed",
    "aws:cloudwatch/metricAlarm:MetricAlarm::opencode-host-system-outdated",
    "aws:cloudwatch/metricAlarm:MetricAlarm::opencode-host-tailnet-down",
  ],
  "instance-role": [
    "aws:iam/instanceProfile:InstanceProfile::opencode-host",
    "aws:iam/role:Role::opencode-host",
    "aws:iam/rolePolicy:RolePolicy::opencode-host",
  ],
  network: [
    "aws:ec2/internetGateway:InternetGateway::opencode-host",
    "aws:ec2/routeTable:RouteTable::opencode-host",
    "aws:ec2/routeTableAssociation:RouteTableAssociation::opencode-host",
    "aws:ec2/securityGroup:SecurityGroup::opencode-host",
    "aws:ec2/subnet:Subnet::opencode-host",
    "aws:ec2/vpc:Vpc::opencode-host",
  ],
  "region-defaults": [
    "aws:ebs/encryptionByDefault:EncryptionByDefault::opencode-host",
    "aws:ebs/snapshotBlockPublicAccess:SnapshotBlockPublicAccess::opencode-host",
    "aws:ec2/imageBlockPublicAccess:ImageBlockPublicAccess::opencode-host",
  ],
  "snapshot-alarms": [
    "aws:cloudwatch/eventRule:EventRule::opencode-host-snapshot-completed",
    "aws:cloudwatch/eventRule:EventRule::opencode-host-snapshot-policy-error",
    "aws:cloudwatch/eventTarget:EventTarget::opencode-host-snapshot-policy-error",
    "aws:cloudwatch/metricAlarm:MetricAlarm::opencode-host-snapshot-missing",
    "aws:iam/role:Role::opencode-host-snapshot-policy-error",
    "aws:iam/rolePolicy:RolePolicy::opencode-host-snapshot-policy-error",
  ],
  snapshots: [
    "aws:dlm/lifecyclePolicy:LifecyclePolicy::opencode-host",
    "aws:iam/role:Role::opencode-host-snapshots",
    "aws:iam/rolePolicy:RolePolicy::opencode-host-snapshots",
  ],
  tailscale: ["pulumi:providers:tailscale::opencode-host"],
};

// Every stack output exported by index.ts.
const outputs = ["instanceId", "publicIp"];

let stack: DevStack;

beforeAll(async () => {
  stack = await runDev();
});

describe("stack", () => {
  it("registers exactly the listed resources", () => {
    expect(stack.keys()).toEqual(Object.values(resources).flat().toSorted());
  });

  it("exports exactly the listed outputs", () => {
    expect(Object.keys(stack.program).toSorted()).toEqual(outputs.toSorted());
  });
});
