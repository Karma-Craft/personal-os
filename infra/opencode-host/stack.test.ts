// Fails on any resource or output no concern planned. Each concern lists its
// own in `<concern>.expected.ts`, so adding one never edits a shared list.
import { readdirSync } from "node:fs";
import * as Path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { type DevStack, runDev } from "./test/run-dev";

interface Expected {
  /** Every resource the concern registers, as `type::name`. */
  resources: string[];
  /** Every stack output the concern adds to index.ts. */
  outputs: string[];
}

let stack: DevStack;
let expected: Expected[];

beforeAll(async () => {
  stack = await runDev();
  const files = readdirSync(__dirname).filter((file) => file.endsWith(".expected.ts"));
  expected = await Promise.all(files.map((file) => import(Path.join(__dirname, file))));
});

describe("stack", () => {
  it("registers exactly the resources the concerns expect", () => {
    expect(stack.keys()).toEqual(expected.flatMap(({ resources }) => resources).toSorted());
  });

  it("exports exactly the outputs the concerns expect", () => {
    expect(Object.keys(stack.program).toSorted()).toEqual(
      expected.flatMap(({ outputs }) => outputs).toSorted(),
    );
  });
});
