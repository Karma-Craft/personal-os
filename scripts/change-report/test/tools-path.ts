// The pinned report tools, looked up once per test run.
import * as Path from "node:path";
import type { TestProject } from "vitest/node";
import { commandRunner } from "../processes.ts";
import { toolsPath } from "../tools.ts";

declare module "vitest" {
  interface ProvidedContext {
    toolsPath: string;
  }
}

export default async function setup(project: TestProject) {
  const run = commandRunner(new AbortController().signal, process.env);
  const root = Path.resolve(import.meta.dirname, "../../..");
  const find = () => toolsPath(run, root, process.env.PATH);
  project.provide(
    "toolsPath",
    // Unlike the command, the Checks may download what is pinned, so that the
    // first push from a new clone works.
    await find().catch(async () => {
      await run(["devenv", "--profile", "reports", "shell", "--", "true"], { cwd: root });
      return find();
    }),
  );
}
