import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { type Inputs, isProtected, outputValue, secretInput } from "./test/pulumi-mocks";
import { type DevStack, runDev } from "./test/run-dev";

let stack: DevStack;
let instance: Inputs;

beforeAll(async () => {
  stack = await runDev();
  instance = stack.resource("aws:ec2/instance:Instance", "opencode-host");
});

describe("instance", () => {
  it("is the only one, a t3.micro that can't run up CPU charges", () => {
    expect(stack.resourcesOfType("aws:ec2/instance:Instance")).toHaveLength(1);
    expect(instance.instanceType).toBe("t3.micro");
    expect(instance.creditSpecification).toEqual({ cpuCredits: "standard" });
  });

  it("starts from the pinned official NixOS image", () => {
    // us-east-2, x86_64, owner 427812963091, from
    // https://nixos.github.io/amis/images.json on 2026-12-31.
    expect(instance.ami).toBe("ami-000cda69c88d7df53");
  });

  it("has a 30 GB encrypted gp3 root disk and no other", () => {
    expect(instance.rootBlockDevice).toEqual({
      volumeSize: 30,
      volumeType: "gp3",
      encrypted: true,
    });
    expect(instance).not.toHaveProperty("ebsBlockDevices");
  });

  it("requires IMDSv2 with a hop limit of 1", () => {
    expect(instance.metadataOptions).toEqual({
      httpEndpoint: "enabled",
      httpTokens: "required",
      httpPutResponseHopLimit: 1,
    });
  });

  it("is protected from termination by AWS and from deletion by Pulumi", async () => {
    expect(instance.disableApiTermination).toBe(true);
    const host = await import("./host");
    expect(isProtected(host.instance)).toBe(true);
  });

  it("sits in the public subnet behind only the closed security group", () => {
    expect(instance.subnetId).toBe("subnet-mock");
    expect(instance.vpcSecurityGroupIds).toEqual(["sg-mock"]);
    // False here would override the subnet's public address.
    expect(instance).not.toHaveProperty("associatePublicIpAddress");
  });

  it("uses the minimal role", () => {
    expect(instance.iamInstanceProfile).toBe("instance-profile-mock");
  });

  it("has no user data", () => {
    // User data is readable by anything on the host that reaches the metadata
    // service, so no secret may ever go there.
    expect(instance).not.toHaveProperty("userData");
    expect(instance).not.toHaveProperty("userDataBase64");
    expect(instance).not.toHaveProperty("launchTemplate");
  });

  it("exports its ID and public address", async () => {
    expect(await outputValue(stack.program.instanceId)).toBe("i-mock");
    expect(await outputValue(stack.program.publicIp)).toBe("192.0.2.1");
  });
});

describe("key pair", () => {
  it("is the PC's public SSH key from 1Password, hidden in Pulumi's output", () => {
    const { publicKey } = stack.resource("aws:ec2/keyPair:KeyPair", "opencode-host");
    expect(secretInput(publicKey)).toEqual({ secret: true, value: "invented public key" });
    expect(instance.keyName).toBe("key-mock");
  });
});

describe("instanceType setting", () => {
  // index.ts registers resources only when it first loads; see runMockedStack.
  beforeEach(() => {
    vi.resetModules();
  });

  it.each(["t3.small", "t3.medium"])("resizes the host to %s", async (instanceType) => {
    const resized = await runDev({ instanceType });
    expect(resized.resource("aws:ec2/instance:Instance", "opencode-host")).toMatchObject({
      instanceType,
      creditSpecification: { cpuCredits: "standard" },
    });
  });

  it.each(["t3.large", "t3.nano", "t4g.small", "T3.MICRO", ""])(
    "refuses %j",
    async (instanceType) => {
      await expect(runDev({ instanceType })).rejects.toThrow(/instanceType.*t3\.micro/);
    },
  );
});
