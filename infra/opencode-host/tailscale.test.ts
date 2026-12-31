import { beforeAll, describe, expect, it } from "vitest";
import { secretInput } from "./test/pulumi-mocks";
import { type DevStack, runDev, runDevErrors } from "./test/run-dev";

let stack: DevStack;

beforeAll(async () => {
  // With every Tailscale resource on.
  stack = await runDev({ hostJoined: "true" });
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

  it.each([
    ["username", { username: "", password: "invented" }],
    ["password", { username: "invented", password: "" }],
  ])("stops the program when the OAuth client has no %s", async (field, oauthClient) => {
    // Left blank, the provider would look in the environment instead.
    expect(await runDevErrors(undefined, { oauthClient })).toContain(
      `1Password item "opencode-host Tailscale OAuth client" has no "${field}".`,
    );
  });
});
