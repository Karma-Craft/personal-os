import { beforeAll, describe, expect, it } from "vitest";
import type * as TailscaleSignIn from "./tailscale";
import { secretInput } from "./test/pulumi-mocks";
import { type DevStack, runDev } from "./test/run-dev";

let stack: DevStack;
let tailscale: typeof TailscaleSignIn;

beforeAll(async () => {
  // With every Tailscale resource on.
  stack = await runDev({ hostJoined: "true" });
  tailscale = await import("./tailscale");
});

describe("Tailscale sign-in", () => {
  it("uses the OAuth client from 1Password, hidden in Pulumi's output", () => {
    const provider = stack.resource("pulumi:providers:tailscale", "opencode-host");
    expect(secretInput(provider.oauthClientId)).toEqual({
      secret: true,
      value: "invented OAuth client ID",
    });
    expect(secretInput(provider.oauthClientSecret)).toEqual({
      secret: true,
      value: "invented OAuth client secret",
    });
  });

  it("is used by every Tailscale resource", () => {
    // A resource without it would sign in with whatever is in the environment.
    const resources = stack.resources().filter(({ type }) => type.startsWith("tailscale:"));
    expect(resources).not.toEqual([]);
    for (const { type, provider } of resources) {
      expect(provider, type).toContain("::pulumi:providers:tailscale::opencode-host::");
    }
  });

  it.each(["username", "password"] as const)("names a blank %s in the error", (field) => {
    // Left blank, the provider would look in the environment instead.
    const item = { username: "invented", password: "invented", [field]: "" };
    expect(() => tailscale.requireField(item, field)).toThrow(
      `1Password item "opencode-host Tailscale OAuth client" has no "${field}".`,
    );
  });
});
