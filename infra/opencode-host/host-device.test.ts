import { beforeAll, describe, expect, it } from "vitest";
import type * as HostDevice from "./host-device";
import { type DevStack, runDev, runDevErrors } from "./test/run-dev";

const deviceKey = "tailscale:index/deviceKey:DeviceKey";
const deviceTags = "tailscale:index/deviceTags:DeviceTags";

describe("before the host has joined", () => {
  it("registers nothing, by default or when hostJoined is false", async () => {
    for (const overrides of [undefined, { hostJoined: "false" }]) {
      const stack = await runDev(overrides);
      expect(stack.resourcesOfType(deviceKey)).toEqual([]);
      expect(stack.resourcesOfType(deviceTags)).toEqual([]);
    }
  });
});

describe("once hostJoined is true", () => {
  let stack: DevStack;
  let hostDevice: typeof HostDevice;

  beforeAll(async () => {
    stack = await runDev({ hostJoined: "true" });
    hostDevice = await import("./host-device");
  });

  it("turns off the host's key expiry", () => {
    expect(stack.resource(deviceKey, "opencode-host")).toEqual({
      deviceId: "node ID of the host",
      keyExpiryDisabled: true,
    });
  });

  it("gives the host its one tag", () => {
    expect(stack.resource(deviceTags, "opencode-host")).toEqual({
      deviceId: "node ID of the host",
      tags: ["tag:opencode-host"],
    });
  });

  it("leaves the device as it is when Pulumi stops managing it", () => {
    // Deleting them would turn key expiry back on and take the tag away.
    for (const type of [deviceKey, deviceTags]) {
      expect(stack.resourcesOfType(type), type).toMatchObject([{ retainOnDelete: true }]);
    }
  });

  it("stops the program when two devices have the tag", async () => {
    const devices = ["old", "new"].map((nodeId) => ({ nodeId, tags: ["tag:opencode-host"] }));
    expect(await runDevErrors({ hostJoined: "true" }, { devices })).toContain(
      "2 devices have tag:opencode-host, expected 1",
    );
  });

  it.each([
    ["no device", undefined, 0],
    ["two devices", [{ nodeId: "old" }, { nodeId: "new" }], 2],
  ])("refuses to guess when %s has the tag", (_, devices, count) => {
    expect(() => hostDevice.findHost(devices)).toThrow(
      `${count} devices have tag:opencode-host, expected 1`,
    );
  });
});
