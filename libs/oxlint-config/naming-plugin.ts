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

// `import * as Pulumi from "@pulumi/pulumi"`, not `import * as pulumi`.
// Acronyms in all caps are allowed: `AWS`, `Pulumi`, and `OnePassword` pass.
export const pascalCaseNamespaceImports: Rule = {
  meta: { type: "suggestion" },
  create(context) {
    return {
      ImportNamespaceSpecifier(node) {
        const name = node.local.name;
        if (!pascalCase.test(name)) {
          const suggestion = toPascalCase(name);
          const example = pascalCase.test(suggestion) ? `, such as "${suggestion}"` : "";
          context.report({
            node: node.local,
            message: `Namespace import "${name}" must be PascalCase${example}.`,
          });
        }
      },
    };
  },
};

// Code is TypeScript (docs/agents/coding-conventions.md). No upstream rule
// checks file extensions. A JavaScript file that must stay JavaScript opts out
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
              "Write this file in TypeScript (.ts or .tsx), or disable this rule with a reason.",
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
