import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { secretInput } from "./test/pulumi-mocks";
import { type DevStack, runDev } from "./test/run-dev";

let stack: DevStack;

beforeAll(async () => {
  // scripts/pulumi puts the passphrase in the program's environment.
  vi.stubEnv("PULUMI_CONFIG_PASSPHRASE", "invented Pulumi passphrase");
  stack = await runDev();
});

afterAll(() => {
  vi.unstubAllEnvs();
});

describe("Tailscale auth key", () => {
  it("is single-use, pre-authorized, not ephemeral and tagged", () => {
    expect(stack.resource("tailscale:index/tailnetKey:TailnetKey", "opencode-host")).toMatchObject({
      reusable: false,
      preauthorized: true,
      ephemeral: false,
      tags: ["tag:opencode-host"],
    });
  });

  it("isn't recreated once it is used or expired", () => {
    const key = stack.resource("tailscale:index/tailnetKey:TailnetKey", "opencode-host");
    // "never" is the provider's documented value:
    // https://github.com/tailscale/terraform-provider-tailscale/blob/v0.30.0/docs/resources/tailnet_key.md
    expect(key.recreateIfInvalid).toBe("never");
  });
});

describe("OpenCode password", () => {
  it("is long and random", () => {
    const { length } = stack.resource(
      "random:index/randomPassword:RandomPassword",
      "opencode-server-password",
    );
    expect(length).toBeGreaterThanOrEqual(32);
  });
});

describe("the opencode-host vault", () => {
  it("gets exactly the two secrets, each in its item's password field", () => {
    const items = stack
      .resourcesOfType("onepassword:index/item:Item")
      .map(({ inputs }) => ({ ...inputs, password: secretInput(inputs.password) }));
    expect(items).toHaveLength(2);
    // op://opencode-host/Tailscale auth key/password
    expect(items).toContainEqual({
      vault: "uuid of opencode-host",
      title: "Tailscale auth key",
      category: "password",
      password: { secret: true, value: "invented auth key" },
    });
    // op://opencode-host/OpenCode server/password
    expect(items).toContainEqual({
      vault: "uuid of opencode-host",
      title: "OpenCode server",
      category: "password",
      password: { secret: true, value: "invented OpenCode password" },
    });
  });
});

// Every input of every resource that holds `value`, as `type::name.input`.
function inputsHolding(value: string) {
  return stack.resources().flatMap(({ type, name, inputs }) =>
    Object.entries(inputs)
      .map(([input, raw]) => ({ input: `${type}::${name}.${input}`, ...secretInput(raw) }))
      .filter((input) => JSON.stringify(input.value).includes(value))
      .map(({ input, secret }) => ({ input, secret })),
  );
}

describe("each secret", () => {
  it.each([
    ["invented auth key", ["onepassword:index/item:Item::tailscale-auth-key.password"]],
    [
      "invented OpenCode password",
      ["onepassword:index/item:Item::opencode-server-password.password"],
    ],
    ["invented OAuth client ID", ["pulumi:providers:tailscale::opencode-host.oauthClientId"]],
    [
      "invented OAuth client secret",
      ["pulumi:providers:tailscale::opencode-host.oauthClientSecret"],
    ],
    ["invented Pulumi passphrase", []],
  ])("%s goes nowhere else, and only as a Pulumi secret", (value, inputs) => {
    expect(inputsHolding(value)).toEqual(inputs.map((input) => ({ input, secret: true })));
  });
});
