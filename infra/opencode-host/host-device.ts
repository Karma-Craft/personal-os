// The host's entry in the tailnet. It exists only after the host has joined, so
// the `hostJoined` setting turns this on.
import * as Pulumi from "@pulumi/pulumi";
import * as Tailscale from "@pulumi/tailscale";
import { hostTag, provider } from "./tailscale";

if (new Pulumi.Config().getBoolean("hostJoined")) {
  // Found by tag, not by name: names can repeat, and this must never change one
  // of the Owner's own devices. The auth key gave the host its tag.
  const deviceId = Tailscale.getDevicesOutput(
    { filters: [{ name: "tags", values: [hostTag] }] },
    { provider },
  ).apply(({ devices }) => findHost(devices));

  // Deleting these would turn key expiry back on and take the tag away, so
  // Pulumi only forgets them.
  const options = { provider, retainOnDelete: true };
  new Tailscale.DeviceKey("opencode-host", { deviceId, keyExpiryDisabled: true }, options);
  new Tailscale.DeviceTags("opencode-host", { deviceId, tags: [hostTag] }, options);
}

/** The ID of the one device with the host's tag. */
export function findHost(devices: { nodeId: string }[] = []): string {
  if (devices.length !== 1) {
    throw new Error(
      `${devices.length} devices have ${hostTag}, expected 1. If the host hasn't joined, set ` +
        `hostJoined to false. If it was replaced, remove the old device from the tailnet.`,
    );
  }
  return devices[0].nodeId;
}
