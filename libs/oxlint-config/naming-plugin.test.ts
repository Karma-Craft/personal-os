import { RuleTester } from "oxlint/plugins-dev";
import { describe, it } from "vitest";
import { pascalCaseNamespaceImports, typescriptFileExtension } from "./naming-plugin.ts";

RuleTester.describe = describe;
RuleTester.it = it;

new RuleTester().run("pascal-case-namespace-imports", pascalCaseNamespaceImports, {
  valid: [
    'import * as Pulumi from "@pulumi/pulumi";',
    'import * as NodePath from "node:path";',
    'import * as AWS from "@pulumi/aws";',
    'import { readFile } from "node:fs/promises";',
    'import path from "node:path";',
    'export * as Foo from "x";',
    'export * from "x";',
  ],
  invalid: [
    {
      code: 'import * as pulumi from "@pulumi/pulumi";',
      errors: [{ message: 'Namespace import "pulumi" must be PascalCase, such as "Pulumi".' }],
    },
    {
      code: 'import * as node_path from "node:path";',
      errors: [{ message: 'Namespace import "node_path" must be PascalCase, such as "NodePath".' }],
    },
    {
      code: 'import * as _ from "lodash";',
      errors: [{ message: 'Namespace import "_" must be PascalCase.' }],
    },
    {
      code: 'import * as $foo from "x";',
      errors: [{ message: 'Namespace import "$foo" must be PascalCase.' }],
    },
    {
      code: 'export * as foo from "x";',
      errors: [{ message: 'Namespace re-export "foo" must be PascalCase, such as "Foo".' }],
    },
  ],
});

const fileError =
  "Write this file with a TypeScript extension (.ts, .tsx, .mts or .cts), or disable this rule with a reason.";

new RuleTester().run("typescript-file-extension", typescriptFileExtension, {
  valid: [
    { code: "export const a = 1;", filename: "rule.ts" },
    { code: "export const a = 1;", filename: "view.tsx" },
    { code: "export const a = 1;", filename: "types.mts" },
  ],
  invalid: [
    { code: "export const a = 1;", filename: "rule.js", errors: [{ message: fileError }] },
    { code: "export const a = 1;", filename: "rule.mjs", errors: [{ message: fileError }] },
    { code: "module.exports = 1;", filename: "rule.cjs", errors: [{ message: fileError }] },
    { code: "export const a = 1;", filename: "view.jsx", errors: [{ message: fileError }] },
  ],
});
