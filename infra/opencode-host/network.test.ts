import { beforeAll, describe, expect, it } from "vitest";
import { type DevStack, runDev } from "./test/run-dev";

let stack: DevStack;

beforeAll(async () => {
  stack = await runDev();
});

describe("network", () => {
  it("has its own VPC, clear of Tailscale's address range", () => {
    // Tailscale uses 100.64/10 for its own devices; a VPC there would clash.
    const { cidrBlock } = stack.resource("aws:ec2/vpc:Vpc", "opencode-host");
    expect(cidrBlock).toMatch(/^10\./);
    expect(stack.resource("aws:ec2/subnet:Subnet", "opencode-host").vpcId).toBe(
      "aws:ec2/vpc:Vpc::opencode-host",
    );
  });

  it("gives the subnet public IPv4 addresses and a route out", () => {
    expect(stack.resource("aws:ec2/subnet:Subnet", "opencode-host").mapPublicIpOnLaunch).toBe(true);
    expect(stack.resource("aws:ec2/internetGateway:InternetGateway", "opencode-host").vpcId).toBe(
      "aws:ec2/vpc:Vpc::opencode-host",
    );
    expect(stack.resource("aws:ec2/routeTable:RouteTable", "opencode-host")).toMatchObject({
      vpcId: "aws:ec2/vpc:Vpc::opencode-host",
      routes: [
        {
          cidrBlock: "0.0.0.0/0",
          gatewayId: "aws:ec2/internetGateway:InternetGateway::opencode-host",
        },
      ],
    });
    expect(
      stack.resource("aws:ec2/routeTableAssociation:RouteTableAssociation", "opencode-host"),
    ).toMatchObject({
      subnetId: "aws:ec2/subnet:Subnet::opencode-host",
      routeTableId: "aws:ec2/routeTable:RouteTable::opencode-host",
    });
  });
});

describe("security group", () => {
  it("has no inbound rules", () => {
    const groups = stack.resourcesOfType("aws:ec2/securityGroup:SecurityGroup");
    expect(groups).toHaveLength(1);
    // An explicit empty list. If `ingress` were left out, Pulumi would ignore a
    // rule someone added by hand instead of reporting it as drift.
    expect(groups[0].inputs.ingress).toEqual([]);
    expect(groups[0].inputs.vpcId).toBe("aws:ec2/vpc:Vpc::opencode-host");
  });

  it("has no inbound rules added by separate rule resources", () => {
    for (const type of [
      "aws:vpc/securityGroupIngressRule:SecurityGroupIngressRule",
      "aws:ec2/securityGroupRule:SecurityGroupRule",
    ]) {
      expect(stack.resourcesOfType(type), type).toEqual([]);
    }
  });

  it("allows all outbound IPv4 traffic", () => {
    expect(stack.resource("aws:ec2/securityGroup:SecurityGroup", "opencode-host").egress).toEqual([
      { protocol: "-1", fromPort: 0, toPort: 0, cidrBlocks: ["0.0.0.0/0"] },
    ]);
  });
});
