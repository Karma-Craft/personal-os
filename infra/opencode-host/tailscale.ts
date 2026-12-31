// Signs in to Tailscale with the Owner's OAuth client. Pass `provider` to every
// Tailscale resource and lookup: without it, Pulumi would sign in with whatever
// is in the environment.
import * as Tailscale from "@pulumi/tailscale";
import { credential } from "./settings";

/** The host's tag. The tailnet policy must define it before anything uses it. */
export const hostTag = "tag:opencode-host";

const oauthClient = "opencode-host Tailscale OAuth client";

export const provider = new Tailscale.Provider("opencode-host", {
  oauthClientId: credential(oauthClient, "username"),
  oauthClientSecret: credential(oauthClient, "password"),
});
