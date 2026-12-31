// The two secrets the host needs to start, written to the only 1Password vault
// it can read. Nothing else goes in that vault from here, and neither value is
// exported.
import * as OnePassword from "@1password/pulumi-onepassword";
import * as Random from "@pulumi/random";
import * as Tailscale from "@pulumi/tailscale";
import { hostTag, provider } from "./tailscale";

const hostVault = OnePassword.getVaultOutput({ name: "opencode-host" });

// Lets the host join the tailnet once. Unused, it expires after 90 days.
const authKey = new Tailscale.TailnetKey(
  "opencode-host",
  {
    reusable: false,
    preauthorized: true,
    ephemeral: false,
    tags: [hostTag],
    // A used or expired key stays as it is. The README explains replacing it.
    recreateIfInvalid: "never",
  },
  { provider },
);

// Changing any of these makes a new password, which signs out every device.
const serverPassword = new Random.RandomPassword("opencode-server-password", {
  length: 64,
  special: false,
});

// The host reads each value at op://opencode-host/<title>/password.
new OnePassword.Item("tailscale-auth-key", {
  vault: hostVault.uuid,
  title: "Tailscale auth key",
  category: "password",
  password: authKey.key,
});

new OnePassword.Item("opencode-server-password", {
  vault: hostVault.uuid,
  title: "OpenCode server",
  category: "password",
  password: serverPassword.result,
});
