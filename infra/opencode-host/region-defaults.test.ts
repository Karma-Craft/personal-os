import { beforeAll, describe, expect, it } from "vitest";
import { type DevStack, runDev } from "./test/run-dev";

let stack: DevStack;

beforeAll(async () => {
  stack = await runDev();
});

describe("Region defaults", () => {
  it("encrypt new EBS volumes", () => {
    expect(
      stack.resource("aws:ebs/encryptionByDefault:EncryptionByDefault", "opencode-host").enabled,
    ).toBe(true);
  });

  it("block all public sharing of snapshots and new public sharing of AMIs", () => {
    // The strictest state AWS offers for each:
    // https://docs.aws.amazon.com/ebs/latest/userguide/block-public-access-snapshots.html
    // https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/sharingamis-intro.html#block-public-access-to-amis
    expect(
      stack.resource("aws:ebs/snapshotBlockPublicAccess:SnapshotBlockPublicAccess", "opencode-host")
        .state,
    ).toBe("block-all-sharing");
    expect(
      stack.resource("aws:ec2/imageBlockPublicAccess:ImageBlockPublicAccess", "opencode-host")
        .state,
    ).toBe("block-new-sharing");
  });
});
