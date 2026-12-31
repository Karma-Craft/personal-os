// Signs in to Tailscale with the Owner's OAuth client. Pass `provider` to every
// Tailscale resource and lookup: without it, Pulumi would sign in with whatever
// is in the environment.
import * as OnePassword from "@1password/pulumi-onepassword";
import * as Pulumi from "@pulumi/pulumi";
import * as Tailscale from "@pulumi/tailscale";
import { cloudServices } from "./settings";

/** The host's tag. The tailnet policy must define it before anything uses it. */
export const hostTag = "tag:opencode-host";

const title = "opencode-host Tailscale OAuth client";
const oauthClient = Pulumi.secret(OnePassword.getItemOutput({ vault: cloudServices.uuid, title }));

export const provider = new Tailscale.Provider("opencode-host", {
  oauthClientId: oauthClient.apply((item) => requireField(item, "username")),
  oauthClientSecret: oauthClient.apply((item) => requireField(item, "password")),
});

/** Throws on a blank field, which the provider would replace from the environment. */
export function requireField(
  item: { username: string; password: string },
  field: "username" | "password",
): string {
  if (!item[field]) throw new Error(`1Password item "${title}" has no "${field}".`);
  return item[field];
}
