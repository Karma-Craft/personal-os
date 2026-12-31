// The host's own network: one public subnet with a route out and no way in
// (docs/adr/0008-no-inbound-access-to-the-remote-host.md).
import * as AWS from "@pulumi/aws";

const tags = { Name: "opencode-host" };

export const vpc = new AWS.ec2.Vpc("opencode-host", { cidrBlock: "10.80.0.0/24", tags });

const gateway = new AWS.ec2.InternetGateway("opencode-host", { vpcId: vpc.id, tags });

// The subnet assigns the public address, not the instance: AWS drops an
// auto-assigned address while an instance is stopped, and an instance that asks
// for one itself would then look changed and need replacing.
export const subnet = new AWS.ec2.Subnet("opencode-host", {
  vpcId: vpc.id,
  cidrBlock: "10.80.0.0/26",
  mapPublicIpOnLaunch: true,
  tags,
});

const routeTable = new AWS.ec2.RouteTable("opencode-host", {
  vpcId: vpc.id,
  routes: [{ cidrBlock: "0.0.0.0/0", gatewayId: gateway.id }],
  tags,
});

// The instance depends on this, so it never boots without a route out.
export const internetRoute = new AWS.ec2.RouteTableAssociation("opencode-host", {
  subnetId: subnet.id,
  routeTableId: routeTable.id,
});

// Rules are inline and `ingress` is explicitly empty, so the drift check
// reports any rule added outside Pulumi. Don't add separate rule resources:
// they conflict with inline rules.
export const securityGroup = new AWS.ec2.SecurityGroup("opencode-host", {
  description: "Remote host: outbound only, no inbound rules",
  vpcId: vpc.id,
  ingress: [],
  egress: [{ protocol: "-1", fromPort: 0, toPort: 0, cidrBlocks: ["0.0.0.0/0"] }],
  tags,
});
