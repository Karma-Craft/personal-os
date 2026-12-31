import { beforeAll, describe, expect, it } from "vitest";
import type * as Settings from "./settings";
import { runDev } from "./test/run-dev";

let settings: typeof Settings;

beforeAll(async () => {
  // settings.ts reads 1Password when it loads, so load it with the mocks.
  await runDev();
  settings = await import("./settings");
});

describe("a missing setting", () => {
  const field = { id: "", label: "ssh public key", purpose: "", type: "STRING", value: "invented" };

  it.each([
    ["the item has no sections", undefined],
    ["the section has another name", [{ id: "", label: "other", fields: [field] }]],
    ["the section has no fields", [{ id: "", label: "settings" }]],
    ["the field is empty", [{ id: "", label: "settings", fields: [{ ...field, value: "" }] }]],
  ])("is named in the error when %s", (_, sections) => {
    expect(() => settings.findSetting(sections, "ssh public key")).toThrow(
      '1Password item "opencode-host settings" has no "ssh public key" in its "settings" section.',
    );
  });
});
