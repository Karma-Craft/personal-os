// Local oxlint plugin. Oxlint has no built-in rule for namespace import names
// (tracked in https://github.com/oxc-project/tsgolint/issues/186; replace this
// plugin with the built-in rule once it lands). Imports are type-only, so
// oxlint can load this file without installing this package's dependencies.
import type { Plugin, Rule } from "@oxlint/plugins";

const scriptExtension = /\.(?:c|m)?jsx?$/;
const pascalCase = /^[A-Z][A-Za-z0-9]*$/;

// Best-effort suggestion: `node_path` -> `NodePath`. The rule drops it if it
// still fails, as for `_` or `$foo`.
function toPascalCase(name: string): string {
  return name
    .split(/[_-]/)
    .filter(Boolean)
    .map((part) => part[0].toUpperCase() + part.slice(1))
    .join("");
}

// Namespace imports and re-exports: `import * as Pulumi from "@pulumi/pulumi"`
// and `export * as Pulumi from "..."`, not `pulumi`. Names are PascalCase, or
// all-caps acronyms like `AWS`.
export const pascalCaseNamespaceImports: Rule = {
  meta: { type: "suggestion" },
  create(context) {
    function check(
      node: Parameters<typeof context.report>[0]["node"] & { name: string },
      kind: string,
    ) {
      const name = node.name;
      if (!pascalCase.test(name)) {
        const suggestion = toPascalCase(name);
        const example = pascalCase.test(suggestion) ? `, such as "${suggestion}"` : "";
        context.report({ node, message: `${kind} "${name}" must be PascalCase${example}.` });
      }
    }
    return {
      ImportNamespaceSpecifier(node) {
        check(node.local, "Namespace import");
      },
      ExportAllDeclaration(node) {
        if (node.exported?.type === "Identifier") check(node.exported, "Namespace re-export");
      },
    };
  },
};

// Code is TypeScript (docs/agents/coding-conventions.md). There is no upstream
// oxc issue for a file-extension rule, and ESLint has no equivalent core rule. A JavaScript file that must stay JavaScript opts out
// with `/* oxlint-disable naming/typescript-file-extension -- <reason> */`.
export const typescriptFileExtension: Rule = {
  meta: { type: "suggestion" },
  create(context) {
    return {
      Program(node) {
        if (scriptExtension.test(context.filename)) {
          context.report({
            node,
            message:
              "Write this file with a TypeScript extension (.ts, .tsx, .mts or .cts), or disable this rule with a reason.",
          });
        }
      },
    };
  },
};

const plugin: Plugin = {
  meta: { name: "naming" },
  rules: {
    "pascal-case-namespace-imports": pascalCaseNamespaceImports,
    "typescript-file-extension": typescriptFileExtension,
  },
};

export default plugin;
