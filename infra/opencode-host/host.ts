// The remote host. nix-config owns everything inside its operating system.
import * as AWS from "@pulumi/aws";
import * as Pulumi from "@pulumi/pulumi";
import { instanceProfile } from "./instance-role";
import { internetRoute, securityGroup, subnet } from "./network";
import { setting } from "./settings";
import { snapshotTag } from "./snapshots";

// nixos/26.05.16276.90465a9eff07-x86_64-linux in us-east-2, published on
// 2026-12-27 by the NixOS project (owner 427812963091). Copied from
// https://nixos.github.io/amis/images.json on 2026-12-31.
// It only boots the first deployment; nix-config replaces the system after
// that. A literal ID, because changing it replaces the instance and its disk.
const nixosAmi = "ami-000cda69c88d7df53";

// The approved sizes, smallest first. The value is in Pulumi.dev.yaml.
const instanceType = new Pulumi.Config().require("instanceType", {
  allowedValues: ["t3.micro", "t3.small", "t3.medium"],
});

// Lets the PC run the first deployment over SSH through Session Manager.
const keyPair = new AWS.ec2.KeyPair("opencode-host", { publicKey: setting("ssh public key") });

export const instance = new AWS.ec2.Instance(
  "opencode-host",
  {
    ami: nixosAmi,
    instanceType,
    // T3 defaults to `unlimited`, which bills a runaway agent instead of
    // slowing it down.
    creditSpecification: { cpuCredits: "standard" },
    rootBlockDevice: { volumeSize: 30, volumeType: "gp3", encrypted: true },
    metadataOptions: {
      httpEndpoint: "enabled",
      httpTokens: "required",
      httpPutResponseHopLimit: 1,
    },
    disableApiTermination: true,
    keyName: keyPair.keyName,
    iamInstanceProfile: instanceProfile.name,
    subnetId: subnet.id,
    vpcSecurityGroupIds: [securityGroup.id],
    tags: { Name: "opencode-host", ...snapshotTag },
  },
  { protect: true, dependsOn: [internetRoute] },
);

export const instanceId = instance.id;
export const publicIp = instance.publicIp;
