// Throwaway copies of one commit. Nothing here writes to the checkout.
import { cpSync, existsSync, mkdirSync, readdirSync, readlinkSync, symlinkSync } from "node:fs";
import * as Path from "node:path";
import { exportCommit } from "./git.ts";
import type { Run } from "./processes.ts";

export type Copies = {
  /** Makes a copy of the commit to run things in, at `path` if given. */
  make: (path?: string) => Promise<string>;
};

export async function copyCommit(
  run: Run,
  root: string,
  head: string,
  scratch: string,
): Promise<Copies> {
  // Copied from, and never used to run anything.
  const commit = Path.join(scratch, "commit");
  await exportCommit(run, root, head, commit);
  linkDependencies(root, commit);
  let made = 0;
  return {
    async make(copy = Path.join(scratch, `copy-${++made}`)) {
      const { code, output } = await run(["cp", "-R", commit, copy], { cwd: scratch });
      if (code !== 0) throw new Error(`Copying the commit failed: ${output.trim()}`);
      return copy;
    },
  };
}

/**
 * Gives every `package.json` in the copy the checkout's installed packages,
 * without installing or copying them. Links between workspaces lead to the
 * copy, so a test never loads the checkout's own code.
 */
function linkDependencies(root: string, copy: string): void {
  const manifests = readdirSync(copy, { recursive: true, encoding: "utf8" });
  for (const manifest of manifests.filter((path) => Path.basename(path) === "package.json")) {
    const packages = Path.join(Path.dirname(manifest), "node_modules");
    if (existsSync(Path.join(root, packages))) {
      linkPackages(Path.join(root, packages), Path.join(copy, packages));
    }
  }
}

function linkPackages(from: string, to: string): void {
  mkdirSync(to, { recursive: true });
  for (const entry of readdirSync(from, { withFileTypes: true })) {
    const [source, target] = [Path.join(from, entry.name), Path.join(to, entry.name)];
    // `.bun` is Bun's store. Other hidden folders are caches that tests write.
    if (entry.name.startsWith(".") && entry.name !== ".bun" && entry.name !== ".bin") continue;
    // A relative link, such as one to a workspace, then resolves inside the copy.
    if (entry.isSymbolicLink()) symlinkSync(readlinkSync(source), target);
    else if (entry.name.startsWith("@") || entry.name === ".bin") linkPackages(source, target);
    else if (entry.isDirectory()) symlinkSync(source, target);
    else cpSync(source, target);
  }
}
